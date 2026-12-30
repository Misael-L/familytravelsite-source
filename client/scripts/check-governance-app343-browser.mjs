/** Exact ordinary index/main/App. Genuine services, IndexedDB and Web Locks. */
import { expect as baseExpect } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import dc from 'node:diagnostics_channel';
import { claimManagedDriver345 } from '../../scripts/backend/governance345_browser_hooks.mjs';
import {
  artifactServers,
  hash,
  launchOwnedBrowser,
  localRows,
  login as originalLogin,
  save,
  session,
  until,
} from './helpers/compiledHistoryApp303.mjs';
import { totp } from './helpers/compiledRemovalApp.mjs';
import { externalCoverImage345 } from './helpers/coverImage345.mjs';
import { metadataContinuation345 } from './helpers/metadataContinuation345.mjs';
import { endpointArtifact345 } from './helpers/endpointArtifact345.mjs';
const managedRun = claimManagedDriver345(import.meta.url);
const managedHooks = managedRun?.hooks ?? null;
const expect = baseExpect.configure({ timeout: 30000 }),
  file = path.resolve(managedRun?.file ?? process.argv[2]);
assert(
  ((managedRun && file.startsWith('/private/tmp/family-governance345-managed-driver-')) ||
    file.startsWith('/private/tmp/family-governance-app343-site-') ||
    file.startsWith('/private/tmp/family-preview-governance345-site-') ||
    (file.startsWith('/private/tmp/family-governance345-qa-auth-edges-') &&
      ['bound-people', 'bound-sharing'].includes(path.basename(path.dirname(file))))) &&
    path.basename(file) === 'browser-input-private.json'
);
const input = JSON.parse(await readFile(file, 'utf8')),
  out = path.dirname(file);
input.control_file = file;
const endpointBound = Boolean(managedHooks) || input.endpointArtifact === 'family.preview-https345.v1';
const metadataOnly = input.scope === 'metadata_people',
  sharingOnly = input.scope === 'sharing_invitation';
const metadataContinuation = metadataContinuation345(input);
const progress345 = (stage, profile = null) => {
  if (metadataContinuation) dc.channel('family.retained345.driver.progress').publish({stage,profile});
};
progress345('driver-bound');
const runSessions = [],
  profileEndings = [],
  metadataRuns = [],
  sharingRuns = [],
  participantSessions = [],
  participantEndings = [],
  publicReplies = [],
  publicCredits = [],
  imageRequests = [];
if (metadataOnly || sharingOnly) {
  assert(endpointBound && /^[a-f0-9]{64}$/.test(input.run_context.plan_sha256));
  for (const profile of ['desktop', 'phone']) {
    const actor = input.actors[profile].owner;
    assert.equal(actor.id, input.run_context.user_id);
    assert.equal(actor.person, input.run_context.person_id);
    assert.equal(actor.family, input.run_context.family_id);
  }
}
if (!endpointBound) assert.equal(input.api, 'http://127.0.0.1:58071');
const servers = managedHooks
  ? await managedHooks.open(input)
  : endpointBound
    ? await endpointArtifact345(input)
    : await artifactServers(input);
progress345('servers-open');
const checks = [],
  errors = [],
  authDiagnostics = [],
  external = [],
  routing = [],
  blocked = [],
  calls = [],
  markers = [],
  signerMappings = [];
// Driver-only timing: the frozen App and its requests are unchanged.
const timingStart = performance.now(),
  timingProfiles = [],
  timingCheckpoints = [],
  elapsed = () => Math.round(performance.now() - timingStart),
  driverSha = hash(await readFile(new URL(import.meta.url)));
let profileStart;
let browser, owner, page, currentProfile;
const record = (profile, name) => {
  assert(!checks.some((c) => c.profile === profile && c.name === name));
  checks.push({ profile, name });
  timingCheckpoints.push({ profile, name, at_ms: elapsed() });
  console.log(JSON.stringify({ profile, passed: name }));
};
async function login(page, site, actor) {
  await page.bringToFront();
  return originalLogin(page, site, actor);
}
async function control(profile, action = 'facts', data = {}) {
  progress345('control-start', profile);
  const execute = async () => {
    if (managedHooks) return managedHooks.control(profile, action, data);
    const r = await fetch(input.control, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + input.capability, 'content-type': 'application/json' },
      body: JSON.stringify({ profile, action, ...data }),
    });
    assert.equal(r.status, 200);
    return r.json();
  };
  const result = await execute();
  progress345('control-returned', profile);
  return result;
}
async function retire(p) {
  if (managedHooks) return managedHooks.retire(p);
  const response = await fetch(input.local_api + '/auth/v1/logout?scope=global', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + (await session(p)).access_token,
      apikey: input.anon,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  assert.equal(response.status, 204);
}
async function entries(p) {
  return (await localRows(p, 'syncMeta')).flatMap((r) => r.familyBookingCreationArchive?.trip_sharing ?? []);
}
async function allEntries(p) {
  return (await localRows(p, 'syncMeta')).flatMap((r) =>
    Object.values(r.familyBookingCreationArchive ?? {}).flatMap((v) =>
      Array.isArray(v) ? v.filter((e) => e?.row?.body?.command) : []
    )
  );
}
// Read-only diagnostics during the first retained Trip-settings wait in each profile.
const tripReadinessObserved = new Set();
function startTripReadiness345(p) {
  if (!metadataContinuation || tripReadinessObserved.has(currentProfile)) return async () => {};
  assert(['desktop', 'phone'].includes(currentProfile));
  const profile = currentProfile;
  tripReadinessObserved.add(profile);
  let count = 0, stopped = false, sampling = false, pending = Promise.resolve(), failure = null;
  const sample = async () => {
    sampling = true;
    const index = ++count;
    try {
      let state;
      try {
        state = await p.locator('body').evaluate((body) => {
          const doc = body.ownerDocument, pathname = doc.defaultView.location.pathname;
          const label = (node) => (node.getAttribute('aria-label') || node.textContent || '').trim().slice(0, 64);
          const buttons = Array.from(body.querySelectorAll('button'));
          const control = (node) => ({ label: label(node), disabled: node.disabled, visible: node.getClientRects().length > 0 });
          return {
            route: pathname === '/login' ? 'login' : pathname === '/dashboard' ? 'dashboard' : pathname.startsWith('/trips/') ? 'trip' : 'other',
            ready: doc.readyState,
            language: doc.documentElement.lang.slice(0, 32),
            visible: doc.visibilityState,
            button_count: buttons.length,
            buttons: buttons.slice(0, 24).map(control),
            settings_buttons: buttons.filter((node) => label(node) === 'Trip settings').slice(0, 4).map(control),
            alerts: Array.from(body.querySelectorAll('[role="alert"]')).slice(0, 4).map((node) => (node.textContent || '').trim().slice(0, 128)),
            loaders: Math.min(128, body.querySelectorAll('[role="progressbar"], [aria-busy="true"], .animate-spin').length),
          };
        }, null, { timeout: 250, signal: AbortSignal.timeout(250) });
      } catch {
        state = { unavailable: true };
      }
      await save(out, `trip-ready-${profile}-${index}-private.json`, {
        format: 'family.retained345-trip-readiness.v1', profile, index, at_ms: elapsed(),
        driver_source_sha256: driverSha, state,
        API_responses: calls.length,
        Trip_reads: calls.filter((row) => row.profile === profile && row.path === '/rest/v1/trips').length,
        planner_reads: calls.filter((row) => row.profile === profile && row.path === '/rest/v1/rpc/get_family_complete_planner_view_v8').length,
        Trip_mutations: calls.filter((row) => row.profile === profile && row.method === 'POST' && row.path.startsWith('/rest/v1/rpc/save_family_trip_')).length,
        read_only: true, product_admission: false, execution_ready: false,
      });
    } finally {
      sampling = false;
    }
  };
  const dispatch = () => {
    if (stopped || sampling || count >= 8) return;
    pending = sample().catch((error) => { failure = error; stopped = true; clearInterval(timer); });
  };
  const timer = setInterval(dispatch, 1000);
  dispatch();
  const finish = async () => {
    stopped = true; clearInterval(timer); await pending;
    if (failure) throw failure;
  };
  finish.ready = pending;
  return finish;
}
async function openPeople(p, c, phone) {
  await p.bringToFront();
  const finishReadiness = startTripReadiness345(p);
  try {
    await finishReadiness.ready;
    await p.goto(servers.site + '/trips/' + c.trip);
    if (phone) await p.getByRole('button', { name: 'More', exact: true }).last().click();
    await p.getByRole('button', { name: 'Trip settings', exact: true }).first().click();
  } finally {
    await finishReadiness();
  }
  const editor = p.locator('[data-trip-people-editor="' + (phone ? 'phone' : 'desktop') + '"]');
  await expect(editor.getByRole('button', { name: 'Refresh people', exact: true })).toBeEnabled();
  return editor;
}
async function peopleSave(e) {
  await e.getByRole('button', { name: 'Review change', exact: true }).click();
  await e.getByRole('button', { name: 'Save change', exact: true }).click();
  await expect(e.getByText('Saved. The current trip people have been refreshed.', { exact: true })).toBeVisible();
}
async function addGuest(e) {
  await e.getByRole('button', { name: 'Add guest', exact: true }).click();
  await e.getByLabel('Guest name', { exact: true }).fill('Same combined name');
  await peopleSave(e);
}
async function openMetadata(p, c, phone) {
  await openPeople(p, c, phone);
  await p.getByRole('button', { name: 'Edit Trip', exact: true }).last().click();
  const e = p.locator('[data-trip-metadata-editor="' + (phone ? 'phone' : 'desktop') + '"]');
  await expect(e.getByRole('button', { name: 'Review trip details', exact: true })).toBeEnabled();
  return e;
}
async function dashboardMenu(p, context, c, phone, label, archived = false) {
  await p.bringToFront();
  await p.goto(servers.site + '/dashboard');
  if (archived)
    await p
      .getByRole('button', { name: 'Archived', exact: true })
      .or(p.getByRole('tab', { name: 'Archived', exact: true }))
      .click();
  if (!phone) {
    const card = p
      .locator('.trip-card, .hero-trip')
      .filter({ has: p.getByRole('heading', { name: c.title, exact: true }) })
      .first();
    await card.getByRole('button', { name: label, exact: true }).click();
    return;
  }
  const target = p.getByText(c.title, { exact: true }).first();
  await target.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
  await expect
    .poll(() =>
      target.evaluate((el) => {
        const r = el.getBoundingClientRect(),
          hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !!hit && !!el.closest('[data-long-press]')?.contains(hit);
      })
    )
    .toBe(true);
  const box = await target.boundingBox();
  assert(box);
  const touch = await context.newCDPSession(p),
    menu = p.getByRole('dialog', { name: c.title, exact: true });
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
  });
  await new Promise((r) => setTimeout(r, 650));
  await expect(menu).toBeVisible();
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await touch.detach();
  await menu.getByRole('button', { name: label, exact: true }).tap();
}
async function lifecycle(p, context, c, phone, action) {
  const labels = {
    archive: 'Archive trip',
    unarchive: 'Unarchive trip',
    trash: 'Move to Trash',
    restore: 'Restore trip',
  };
  if (action === 'restore') {
    await p.goto(servers.site + '/dashboard');
    await p.getByRole('button', { name: 'My Trips · Trash', exact: true }).click();
    const trash = p.getByRole('dialog', { name: 'My Trips · Trash', exact: true });
    await trash
      .locator('li')
      .filter({ has: p.getByText(c.title, { exact: true }) })
      .getByRole('button', { name: 'Restore', exact: true })
      .click();
  } else
    await dashboardMenu(
      p,
      context,
      c,
      phone,
      { archive: 'Archive', unarchive: 'Restore', trash: 'Delete' }[action],
      action === 'unarchive'
    );
  const d = p.getByRole('dialog', { name: labels[action], exact: true });
  await d.getByRole('button', { name: labels[action], exact: true }).click();
  await expect(d).toHaveCount(0);
  await until(async () => !(await localRows(p, 'mutationQueue')).length);
}
async function openSharing(p, c, phone) {
  await p.bringToFront();
  await p.goto(servers.site + '/trips/' + c.trip);
  if (phone) {
    await p.getByRole('button', { name: 'More', exact: true }).last().click();
  }
  await p.getByRole('button', { name: 'Trip settings', exact: true }).first().click();
  if (!phone) await p.getByRole('button', { name: 'Sharing', exact: true }).click();
  const pub = p.locator('[data-trip-sharing-purpose="public_read"]'),
    invite = p.locator('[data-trip-sharing-purpose="trip_invite"]');
  await expect(pub.getByRole('button', { name: 'Refresh sharing', exact: true })).toBeEnabled();
  await expect(invite.getByRole('button', { name: 'Refresh sharing', exact: true })).toBeEnabled();
  return { pub, invite };
}
async function reviewLink(editor, name) {
  await editor.getByRole('button', { name, exact: true }).click();
  await editor.getByRole('button', { name: 'Review change', exact: true }).click();
  await expect(editor.getByText('Check this change before saving it.', { exact: true })).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Save change', exact: true })).toBeEnabled();
}
async function saveLink(editor, name, urlName) {
  await reviewLink(editor, name);
  await editor.getByRole('button', { name: 'Save change', exact: true }).click();
  const field = editor.getByLabel(urlName, { exact: true });
  await expect(field).toBeVisible();
  await expect(editor.getByRole('button', { name: 'Refresh sharing', exact: true })).toBeEnabled();
  return field.inputValue();
}
async function recovery(p) {
  const region = p.getByRole('region', { name: 'Saved work recovery', exact: true });
  await expect(region).toBeVisible();
  const inspect = region.getByRole('button', { name: 'Inspect retained work', exact: true });
  if (await inspect.count()) await inspect.click();
  await expect(region.getByRole('button', { name: 'Check outcome', exact: true })).toBeEnabled();
  return region;
}
async function signInCurrent(p, actor) {
  await p.locator('input[type=email]').fill(actor.email);
  await p.locator('input[type=password]').fill(actor.password);
  await p.locator('button[type=submit]:visible').click();
  const otp = p.locator('input[autocomplete=one-time-code]');
  await otp.waitFor();
  await otp.fill(totp(actor.secret));
  await p.locator('button[type=submit]:visible').click();
}
async function logout(p, phone) {
  await p.goto(servers.site + '/dashboard');
  if (phone) await p.getByRole('button', { name: 'Profile', exact: true }).click();
  else await p.locator('nav button:has(>svg.lucide-chevron-down)').last().click();
  await p.getByRole('button', { name: phone ? 'Logout' : 'Log out', exact: true }).click();
  await p.waitForURL('**/login');
  await until(async () => !(await session(p))?.access_token);
}
try {
  progress345('browser-start');
  ({ browser, owner } = await launchOwnedBrowser(input, out));
  progress345('browser-open');
  for (const profile of ['desktop', 'phone']) {
    currentProfile = profile;
    profileStart = elapsed();
    const phone = profile === 'phone',
      c = metadataContinuation ? metadataContinuation.case(profile) : input.cases[profile],
      actors = input.actors[profile];
    const state = {
      fault: null,
      hold: false,
      held: false,
      release: null,
      linkSends: 0,
      acceptSends: 0,
      lose: null,
      lost: false,
      mutations: [],
    };
    const newContext = async () => {
      const ctx = await browser.newContext({
        viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        isMobile: phone,
        hasTouch: phone,
        locale: 'en-US',
        serviceWorkers: 'block',
        acceptDownloads: true,
      });
      await ctx.route('**/*', async (nativeRoute) => {
        const req = nativeRoute.request(),
          u = new URL(req.url());
        const firstParty = [servers.site, servers.other, input.api].includes(u.origin);
        let route = nativeRoute;
        try {
          route = endpointBound && firstParty ? servers.adapt(nativeRoute, ctx) : nativeRoute;
          if (u.origin === servers.site || u.origin === servers.other) return await route.continue();
          if (u.origin === input.api) {
            const name = u.pathname.split('/').pop();
            let command;
            if (req.method() === 'POST' && u.pathname.startsWith('/rest/v1/rpc/')) {
              const body = req.postDataJSON();
              command = body?.p_command;
              if (
                [
                  'save_family_trip_link_v1',
                  'accept_family_trip_invitation_v1',
                  'save_family_trip_header_v1',
                  'save_family_trip_cover_v2',
                  'save_family_trip_guest_v1',
                  'save_family_trip_membership_v1',
                  'save_family_trip_owner_v1',
                  'save_family_trip_lifecycle_v1',
                  'copy_family_trip_with_guest_identities_v3',
                ].includes(name) ||
                (name?.endsWith('_outcome_v1') &&
                  body?.p_cancel === true &&
                  command?.format?.startsWith('family.trip-'))
              ) {
                const p = ctx.pages().find((p) => p.url().startsWith(servers.site)),
                  rows = await allEntries(p),
                  entry = rows.find((e) => e.id === command.operation_id);
                assert(entry, 'durable original before actual mutation');
                assert.deepEqual(entry.row.body.command, command);
                assert(/^family\.[a-z-]+-(?:attempt|cancellation-pending)\.v[123]$/.test(entry.proof.format));
                markers.push({ profile, operation: command.operation_id, phase: entry.proof.format });
              }
            }
            if (
              command &&
              (name?.startsWith('save_family_trip_') ||
                ['copy_family_trip_with_guest_identities_v3', 'accept_family_trip_invitation_v1'].includes(name))
            ) {
              if (metadataContinuation) metadataContinuation.dispatch(profile, name, command);
              state.mutations.push({
                name,
                operation: command.operation_id,
                ...(metadataOnly || sharingOnly ? { command } : {}),
              });
              if (state.lose === name) {
                const r = await route.fetch({ maxRedirects: 0 });
                assert.equal(r.status(), 200);
                state.lose = null;
                state.lost = true;
                return route.abort();
              }
            }
            if (name === 'save_family_trip_link_v1') {
              state.linkSends++;
              if (state.fault === 'before-link') {
                state.fault = null;
                return route.abort();
              }
              if (state.fault === 'after-link') {
                const r = await route.fetch({ maxRedirects: 0 });
                assert.equal(r.status(), 200);
                state.fault = null;
                return route.abort();
              }
            }
            if (name === 'accept_family_trip_invitation_v1') {
              state.acceptSends++;
              if (state.fault === 'after-accept') {
                const r = await route.fetch({ maxRedirects: 0 });
                assert.equal(r.status(), 200);
                state.fault = null;
                return route.abort();
              }
            }
            if (
              name === 'get_family_trip_link_outcome_v1' &&
              req.method() === 'POST' &&
              req.postDataJSON()?.p_cancel === true &&
              state.fault === 'after-cancel'
            ) {
              const r = await route.fetch({ maxRedirects: 0 });
              assert.equal(r.status(), 200);
              state.fault = null;
              return route.abort();
            }
            if (name === 'get_family_trip_link_outcome_v1' && state.hold) {
              state.hold = false;
              const r = await route.fetch({ maxRedirects: 0 });
              assert.equal(r.status(), 200);
              state.held = true;
              await new Promise((resolve) => {
                state.release = resolve;
              });
              return route.fulfill({ response: r });
            }
            if (name === 'get-family-export-download') {
              const r = await route.fetch({ maxRedirects: 0 });
              if (r.status() !== 200) return route.fulfill({ response: r });
              const d = await r.json(),
                signed = new URL(d.signed_url);
              if (endpointBound) {
                assert.equal(signed.origin, input.api);
                return route.fulfill({ response: r });
              }
              assert.equal(signed.origin, 'http://proxy:9000');
              d.signed_url = input.api + signed.pathname + signed.search;
              const body = JSON.stringify(d);
              signerMappings.push(profile);
              return route.fulfill({
                response: r,
                body,
                headers: { ...r.headers(), 'content-length': String(Buffer.byteLength(body)) },
              });
            }
            if (name === 'public-trip') {
              assert(!req.headers().authorization && !req.headers().cookie);
              if (sharingOnly) {
                const response = await route.fetch({ maxRedirects: 0 }),
                  body = req.postDataJSON();
                publicReplies.push({
                  profile,
                  action: body.action,
                  kind: body.kind ?? null,
                  id: body.id ?? null,
                  status: response.status(),
                  mime: response.headers()['content-type']?.split(';')[0],
                  bytes_base64: (await response.body()).toString('base64'),
                });
                return await route.fulfill({ response });
              }
            }
            return await route.continue();
          }
          if (managedHooks && (metadataOnly || sharingOnly) && u.origin === 'https://images.unsplash.com') {
            const observed = await externalCoverImage345(nativeRoute, {
              environment: managedHooks.environment,
              site: servers.site,
              image: input.image,
            });
            imageRequests.push({ profile, ...observed });
            return;
          }
          if (
            req.url() === input.image_url ||
            ((metadataOnly || sharingOnly) && u.origin === 'https://images.unsplash.com')
          ) {
            const referer = req.headers().referer;
            assert(!req.headers().authorization && !req.headers().cookie);
            assert(!referer || ((metadataOnly || sharingOnly) && referer === new URL(servers.site).origin + '/'));
            return route.fulfill({
              status: 200,
              contentType: metadataOnly ? 'image/png' : 'image/webp',
              body: Buffer.from(input.image, 'base64'),
            });
          }
          if (['data:', 'blob:'].includes(u.protocol)) return await route.continue();
          if (
            [
              'https://api.frankfurter.dev',
              'https://api.frankfurter.app',
              'https://tiles.openfreemap.org',
              'https://tile.openstreetmap.org',
              'https://api.open-meteo.com',
              'https://archive-api.open-meteo.com',
            ].includes(u.origin)
          )
            blocked.push(u.origin + u.pathname);
          else external.push(u.origin + u.pathname);
          return route.abort();
        } catch (e) {
          let diagnostic;
          if (routing.length === 0) {
            diagnostic = {
              format: 'family.retained345-route-failure.v2',
              driver_source_sha256: driverSha,
              method: null,
              url_sha256: null,
              observed_at_ms: null,
              errors: [],
              observer_failed: false,
              automatic_retry: false,
              managed_product_acceptance: false,
              execution_ready: false,
            };
            try {
              const method = req.method(), canonical = new URL(u.href), observedAt = Math.floor(performance.now());
              if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(method) || !Number.isSafeInteger(observedAt) || observedAt < 0) throw Error('Route observation shape');
              canonical.hash = '';
              diagnostic.method = method;
              diagnostic.url_sha256 = hash(canonical.href);
              diagnostic.observed_at_ms = observedAt;
              const root = process.cwd().replace(/\/$/, '') + '/', seen = new Set();
              for (let current = e; current && diagnostic.errors.length < 4 && !seen.has(current); current = current.cause) {
                seen.add(current);
                const frames = [];
                for (const line of typeof current.stack === 'string' ? current.stack.slice(0, 32768).split('\n').slice(1, 65) : []) {
                  const match = line.match(/(?:file:\/\/)?(\/[^\n()]+\.(?:m?js|ts)):(\d{1,8}):(\d{1,8})\)?$/);
                  if (!match || !match[1].startsWith(root)) continue;
                  const relative = match[1].slice(root.length), row = { source: relative, line: Number(match[2]), column: Number(match[3]) };
                  if (!/^(?:scripts\/backend\/|client\/scripts\/)[A-Za-z0-9_./-]{1,220}$/.test(relative) || relative.split('/').some(p => !p || p === '.' || p === '..') || row.line < 1 || row.column < 1) continue;
                  frames.push(row);
                  if (frames.length === 12) break;
                }
                diagnostic.errors.push({ name: ['Error', 'TypeError', 'RangeError', 'SyntaxError', 'AssertionError', 'TimeoutError'].includes(current.name) ? current.name : 'Error', frames });
              }
            } catch {
              diagnostic.observer_failed = true;
              diagnostic.errors = [];
            }
          }
          routing.push({ profile, error: String(e), path: u.pathname, ...(diagnostic ? { diagnostic } : {}) });
          return route.abort().catch(() => {});
        }
      });
      await ctx.routeWebSocket('**/*', (ws) => {
        blocked.push('websocket:' + new URL(ws.url()).pathname);
        ws.close();
      });
      ctx.on('page', (p) => {
        p.on('pageerror', (e) => errors.push({ profile, error: e.message }));
        p.on('console', (message) => {
          if (message.type() === 'error' && message.text().startsWith('[auth] supabase loadUser failed'))
            authDiagnostics.push({ profile, error: message.text().slice(0, 2000) });
        });
        p.on('response', (r) => {
          const u = new URL(r.url());
          if (u.origin === input.api)
            calls.push({ profile, path: u.pathname, method: r.request().method(), status: r.status() });
        });
      });
      return ctx;
    };
    progress345('context-start', profile);
    const context = await newContext();
    progress345('context-open', profile);
    progress345('page-start', profile);
    page = await context.newPage();
    progress345('page-open', profile);
    progress345('signin-start', profile);
    await login(page, servers.site, actors.owner);
    progress345('signin-returned', profile);
    if (metadataOnly || sharingOnly)
      runSessions.push(await control(profile, 'session', { token: (await session(page)).access_token }));
    record(profile, 'ordinary_password_TOTP_signin_into_exact_compiled_App');
    let e, original, count, facts;
    if (metadataContinuation) {
      metadataContinuation.before(profile, await control(profile));
      const people = await openPeople(page, c, phone);
      const choice = people.getByLabel('Choose a trip owner', { exact: true });
      await expect(choice).toBeEnabled();
      await expect(choice.locator('option[value="' + actors.child.person + '"]')).toHaveCount(1);
    }
    if (!sharingOnly) {
      e = await openMetadata(page, c, phone);
      const nextTitle = c.title + ' revised';
      await e.getByLabel('Title', { exact: true }).fill(nextTitle);
      await e.getByLabel('Description', { exact: true }).fill('PRIVATE_COMBINED_BROWSER_' + profile);
      await e.getByLabel('Occasion', { exact: true }).selectOption('vacation');
      await e.getByRole('button', { name: 'Review trip details', exact: true }).click();
      state.lose = 'save_family_trip_header_v1';
      state.lost = false;
      await e.getByRole('button', { name: 'Save change', exact: true }).click();
      await until(() => state.lost);
      original = (await allEntries(page)).find((x) => x.state === 'pending');
      assert(original);
      count = state.mutations.length;
      await page.reload();
      let root = await recovery(page);
      await root.getByRole('button', { name: 'Check outcome', exact: true }).click();
      await until(async () => !(await localRows(page, 'mutationQueue')).length);
      assert.equal(state.mutations.length, count);
      assert.deepEqual((await allEntries(page)).find((x) => x.id === original.id).row, original.row);
      c.title = nextTitle;
      record(profile, 'combined_header_lost_reply_recovers_exact_original_and_keeps_undated_planner');
      e = await openPeople(page, c, phone);
      await addGuest(e);
      await e.getByRole('button', { name: 'Add guest', exact: true }).click();
      await e.getByLabel('Guest name', { exact: true }).fill('Same combined name');
      await e.getByRole('button', { name: 'Review change', exact: true }).click();
      state.lose = 'save_family_trip_guest_v1';
      state.lost = false;
      await e.getByRole('button', { name: 'Save change', exact: true }).click();
      await until(() => state.lost);
      original = (await allEntries(page)).find((x) => x.state === 'pending');
      assert(original);
      count = state.mutations.length;
      await page.reload();
      root = await recovery(page);
      await root.getByRole('button', { name: 'Check outcome', exact: true }).click();
      await until(async () => !(await localRows(page, 'mutationQueue')).length);
      assert.equal(state.mutations.length, count);
      assert.deepEqual((await allEntries(page)).find((x) => x.id === original.id).row, original.row);
      facts = await control(profile);
      if (!metadataContinuation) assert.equal(facts.guests.length, 2);
      const selected = metadataContinuation ? metadataContinuation.newGuest(profile, facts) : {
        guestID: facts.guests[0].person_id,
        rosterID: facts.roster.find((r) => r.person_id === facts.guests[0].person_id).id,
      };
      const { guestID, rosterID } = selected;
      record(profile, 'combined_same_name_guests_and_cold_people_recovery_keep_distinct_IDs');
      e = await openPeople(page, c, phone);
      await e.getByLabel('Choose a trip owner', { exact: true }).selectOption(actors.child.person);
      await peopleSave(e);
      facts = await control(profile);
      assert.equal(facts.owner, actors.child.person);
      assert(!facts.roster.some((r) => r.person_id === actors.child.person));
      record(profile, 'combined_ownership_is_independent_of_attendance_and_Family_role');
      e = await openMetadata(page, c, phone);
      await e.getByLabel('Title', { exact: true }).fill(c.title + ' stale');
      await e.getByRole('button', { name: 'Review trip details', exact: true }).click();
      const second = await context.newPage();
      const secondPeople = await openPeople(second, c, phone);
      await secondPeople
        .locator('[data-person-id="' + guestID + '"]')
        .getByRole('button', { name: 'Mark not traveling', exact: true })
        .click();
      await peopleSave(secondPeople);
      count = state.mutations.length;
      const ended = page.getByText('This trip editor has ended. Close and reopen it to continue.', { exact: true });
      if (await ended.isVisible()) await expect(ended).toBeVisible();
      else {
        await e.getByRole('button', { name: 'Save change', exact: true }).click();
        await expect(e.getByRole('alert')).toBeVisible();
      }
      assert.equal(state.mutations.length, count);
      assert.equal((await localRows(page, 'mutationQueue')).length, 0);
      await second.close();
      e = await openPeople(page, c, phone);
      await e
        .locator('[data-person-id="' + guestID + '"]')
        .getByRole('button', { name: 'Rejoin trip', exact: true })
        .click();
      await peopleSave(e);
      facts = await control(profile);
      assert.equal(facts.roster.find((r) => r.person_id === guestID).id, rosterID);
      if (metadataContinuation) metadataContinuation.finish(profile, facts);
      record(profile, 'real_cross_tab_roster_change_refuses_stale_header_review_and_rejoin_preserves_identity');
      if (metadataOnly) {
        metadataRuns.push({ profile, trip: c.trip, commands: state.mutations, archive: await allEntries(page) });
        if (profile === 'desktop') await retire(page);
        profileEndings.push(await control(profile, 'profile-finished'));
        await page.screenshot({ path: path.join(out, profile + '-metadata-completed.png'), fullPage: true });
        await context.close();
        timingProfiles.push({ profile, start_ms: profileStart, end_ms: elapsed() });
        page = null;
        continue;
      }
    }
    let { pub, invite } = await openSharing(page, c, phone);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.equal(state.linkSends, 0);
    await pub.getByRole('checkbox', { name: 'Costs', exact: true }).check();
    const publicURL = await saveLink(pub, 'Create public link', 'Public link URL');
    assert(publicURL.startsWith(servers.site + '/shared/pr1_'));
    assert.equal(state.linkSends, 1);
    assert((await entries(page)).every((e) => !JSON.stringify(e).includes(publicURL.split('/').pop())));
    record(profile, 'ordinary_desktop_phone_reviewed_visibility_issue_and_digest_only_original');
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: servers.site });
    await pub.getByRole('button', { name: 'Copy', exact: true }).click();
    await expect(pub.getByRole('button', { name: 'Copied', exact: true })).toBeVisible();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), publicURL);
    record(profile, 'real_browser_copy_rechecks_current_link_before_clipboard_delivery');
    const guest = await newContext(),
      guestPage = await guest.newPage();
    const firstPublicReply = guestPage.waitForResponse(
      (reply) =>
        reply.url() === input.api + '/functions/v1/public-trip' &&
        reply.request().method() === 'POST' &&
        reply.request().postDataJSON()?.action === 'read' &&
        reply.status() === 200
    );
    await guestPage.goto(publicURL);
    const creditReply = await firstPublicReply,
      creditBytes = await creditReply.body();
    assert(creditBytes.length > 0 && creditBytes.length <= 1048576);
    assert.equal(creditReply.headers()['content-type']?.split(';')[0], 'application/json');
    const publicPhoto = JSON.parse(creditBytes.toString('utf8')).trip.cover_external;
    assert(
      publicPhoto &&
        publicPhoto.provider === 'unsplash' &&
        typeof publicPhoto.author_name === 'string' &&
        publicPhoto.author_name.trim()
    );
    assert(/^[A-Za-z0-9_-]{1,64}$/.test(publicPhoto.author_username));
    const creditLink = guestPage.getByRole('link', { name: publicPhoto.author_name, exact: true }),
      creditHref =
        'https://unsplash.com/@' + publicPhoto.author_username + '?utm_source=familytravelsite&utm_medium=referral';
    await expect(guestPage.getByRole('heading', { level: 1 })).toHaveText(c.title);
    await expect(creditLink).toBeVisible();
    await expect(creditLink).toHaveAttribute('href', creditHref);
    const visibleCredit = {
      profile,
      author_name: publicPhoto.author_name,
      author_href: creditHref,
      public_response_sha256: hash(creditBytes),
      cleared: false,
    };
    if (sharingOnly) publicCredits.push(visibleCredit);
    await expect(guestPage.getByText('12.34 USD', { exact: true })).toBeVisible();
    await guestPage.getByRole('button', { name: 'Load shared image', exact: true }).click();
    await expect
      .poll(() => guestPage.locator('img[src^="blob:"]').evaluate((i) => i.complete && i.naturalWidth === 3))
      .toBe(true);
    assert(!(await guestPage.content()).includes('PRIVATE_HEADER_343'));
    if (sharingOnly) assert(!(await guestPage.content()).includes('PRIVATE_COMBINED_BROWSER_' + profile));
    assert(!(await guestPage.content()).includes('PRIVATE_FINANCE_343'));
    record(profile, 'ordinary_guest_page_uses_actual_public_Edge_registered_media_exact_costs_and_visible_credit');
    if (endpointBound) {
      for (let repeat = 0; repeat < 2; repeat++) {
        await guestPage.reload();
        await expect(guestPage.getByRole('heading', { level: 1 })).toHaveText(c.title);
        await guestPage.getByRole('button', { name: 'Load shared image', exact: true }).click();
        await expect
          .poll(() =>
            guestPage.locator('img[src^="blob:"]').evaluate((image) => image.complete && image.naturalWidth === 3)
          )
          .toBe(true);
      }
      record(profile, 'guest_document_and_image_repeat_on_the_same_owned_transport');
    }

    e = await openMetadata(page, c, phone);
    await e.getByRole('button', { name: 'Remove cover image', exact: true }).click();
    await e.getByRole('button', { name: 'Review cover change', exact: true }).click();
    await e.getByRole('button', { name: 'Save change', exact: true }).click();
    await expect(e.getByText('Saved. The current trip details have been refreshed.', { exact: true })).toBeVisible();
    await guestPage.reload();
    await expect(guestPage.getByRole('heading', { level: 1 })).toHaveText(c.title);
    await expect(guestPage.getByRole('link', { name: publicPhoto.author_name, exact: true })).toHaveCount(0);
    visibleCredit.cleared = true;
    record(profile, 'reviewed_cover_clear_is_reflected_by_actual_public_reader_without_changing_private_originals');
    ({ pub, invite } = await openSharing(page, c, phone));
    if (!sharingOnly) {
      // Real Web Locks serialize two tabs holding the same immutable pending original.
      await reviewLink(pub, 'Replace public link');
      state.fault = 'after-link';
      await pub.getByRole('button', { name: 'Save change', exact: true }).click();
      await expect(pub.getByRole('alert')).toBeVisible();
      await until(() => state.fault === null);
      const pending = (await entries(page)).find((e) => e.state === 'pending');
      assert(pending);
      const exact = structuredClone(pending.row),
        sends = state.linkSends;
      await page.reload();
      const recovered = await recovery(page),
        other = await context.newPage();
      await other.goto(servers.site + '/trips/' + c.trip);
      const otherRecovery = await recovery(other);
      state.hold = true;
      await recovered.getByRole('button', { name: 'Check outcome', exact: true }).click();
      await until(() => state.held);
      await otherRecovery.getByRole('button', { name: 'Check outcome', exact: true }).click();
      await expect
        .poll(() =>
          page.evaluate(async () => {
            const q = await navigator.locks.query();
            return (
              q.held.some((v) => v.name.startsWith('trek-mutation-flush:')) &&
              q.pending.some((v) => v.name.startsWith('trek-mutation-flush:'))
            );
          })
        )
        .toBe(true);
      state.release();
      await until(async () => !(await localRows(page, 'mutationQueue')).length);
      assert.deepEqual((await entries(page)).find((e) => e.id === pending.id).row, exact);
      assert.equal(state.linkSends, sends);
      await other.close();
      record(profile, 'real_IDB23_cold_recovery_and_cross_tab_Web_Locks_preserve_original_without_replay');
      await guestPage.reload();
      await expect(guestPage.getByText('This public link has expired or was disabled.', { exact: true })).toBeVisible();
      record(profile, 'replaced_public_link_is_denied_by_the_actual_HTTP_gateway');
      ({ pub, invite } = await openSharing(page, c, phone));
      await expect(pub.getByText(/URL is no longer available/)).toBeVisible();
      await reviewLink(pub, 'Replace public link');
      state.fault = 'before-link';
      await pub.getByRole('button', { name: 'Save change', exact: true }).click();
      await expect(pub.getByRole('button', { name: 'Cancel saved request', exact: true })).toBeEnabled();
      const cancelled = (await entries(page)).find((e) => e.state === 'pending');
      assert(cancelled);
      state.fault = 'after-cancel';
      await pub.getByRole('button', { name: 'Cancel saved request', exact: true }).click();
      await until(() => state.fault === null);
      assert.equal(
        (await entries(page)).find((e) => e.id === cancelled.id).proof.format,
        'family.trip-sharing-cancellation-pending.v1'
      );
      const prior = state.linkSends,
        originalSession = cancelled.row.body.command.scope.session_id;
      await logout(page, phone);
      await login(page, servers.site, actors.owner);
      const now = JSON.parse(Buffer.from((await session(page)).access_token.split('.')[1], 'base64url')).session_id;
      assert.notEqual(now, originalSession);
      await page.goto(servers.site + '/trips/' + c.trip);
      const cancelledRecovery = await recovery(page);
      await cancelledRecovery.getByRole('button', { name: 'Check outcome', exact: true }).click();
      await until(async () => !(await localRows(page, 'mutationQueue')).length);
      assert.equal((await entries(page)).find((e) => e.id === cancelled.id).state, 'cancelled');
      assert.deepEqual((await entries(page)).find((e) => e.id === cancelled.id).row, cancelled.row);
      assert.equal(state.linkSends, prior);
      record(profile, 'lost_cancellation_and_real_successor_signin_never_rearm_or_resend');
      ({ pub, invite } = await openSharing(page, c, phone));
    }
    const newPublic = await saveLink(pub, 'Replace public link', 'Public link URL');
    const invitationURL = await saveLink(invite, 'Create invitation link', 'Invitation link URL');
    assert(invitationURL.startsWith(servers.site + '/join/ti1_'));
    assert.equal(state.acceptSends, 0);
    record(profile, 'ordinary_invitation_issue_has_a_separate_purpose_and_no_public_permissions');
    const foreign = await newContext(),
      foreignPage = await foreign.newPage();
    await login(foreignPage, servers.site, actors.foreign);
    if (sharingOnly)
      participantSessions.push(
        await control(profile, 'participant-session', {
          actor: 'foreign',
          token: (await session(foreignPage)).access_token,
        })
      );
    await foreignPage.goto(invitationURL);
    await expect(foreignPage.getByRole('alert')).toBeVisible();
    await expect(foreignPage.getByRole('button', { name: 'Review joining this trip', exact: true })).toHaveCount(0);
    assert.equal(state.acceptSends, 0);
    if (sharingOnly) {
      await retire(foreignPage);
      participantEndings.push(await control(profile, 'participant-finished', { actor: 'foreign' }));
    }
    await foreign.close();
    record(profile, 'different_Family_signin_cannot_preview_or_accept_the_live_invitation');
    const child = await newContext(),
      childPage = await child.newPage();
    await childPage.goto(invitationURL);
    await childPage.waitForURL((u) => u.pathname === '/login');
    assert.equal(new URL(childPage.url()).searchParams.get('redirect'), new URL(invitationURL).pathname);
    await signInCurrent(childPage, actors.child);
    await childPage.waitForURL('**/join/*');
    if (sharingOnly)
      participantSessions.push(
        await control(profile, 'participant-session', {
          actor: 'child',
          token: (await session(childPage)).access_token,
        })
      );
    await expect(childPage.getByRole('heading', { name: c.title, exact: true })).toBeVisible();
    assert.equal(state.acceptSends, 0);
    await childPage.getByRole('button', { name: 'Review joining this trip', exact: true }).click();
    await expect(childPage.getByRole('button', { name: 'Confirm joining', exact: true })).toBeEnabled();
    assert.equal(state.acceptSends, 0);
    state.fault = 'after-accept';
    await childPage.getByRole('button', { name: 'Confirm joining', exact: true }).click();
    await expect(childPage.getByRole('button', { name: 'Check outcome', exact: true })).toBeEnabled();
    const childOriginal = (await entries(childPage)).find((e) => e.state === 'pending');
    assert(childOriginal);
    await childPage.reload();
    await childPage.getByRole('button', { name: 'Check outcome', exact: true }).click();
    await expect(
      childPage.getByText('Your saved attendance request is confirmed. Open the trip to load the current plan.', {
        exact: true,
      })
    ).toBeVisible();
    assert.equal(state.acceptSends, 1);
    assert.deepEqual((await entries(childPage)).find((e) => e.id === childOriginal.id).row, childOriginal.row);
    assert.equal(new URL(childPage.url()).pathname, new URL(invitationURL).pathname);
    record(profile, 'ordinary_protected_route_login_and_reviewed_self_acceptance_recover_one_exact_original');
    const destination = childPage.waitForResponse(
      (r) =>
        r.url().endsWith('/rest/v1/rpc/get_family_complete_planner_view_v8') &&
        r.request().postDataJSON()?.p_trip_id === c.trip &&
        r.status() === 200
    );
    await childPage.getByRole('button', { name: 'Open trip', exact: true }).click();
    await childPage.waitForURL((u) => u.pathname === '/trips/' + c.trip);
    const currentPlanner = await (await destination).json();
    assert.equal(currentPlanner.format, 'family.complete-planner-view.v8');
    for (const [key, value] of Object.entries({
      trip_id: c.trip,
      family_id: c.family,
      user_id: actors.child.id,
      person_id: actors.child.person,
    }))
      assert.equal(currentPlanner.scope[key], value);

    await expect(
      childPage
        .getByRole('button', { name: 'More', exact: true })
        .or(childPage.getByRole('button', { name: 'Trip settings', exact: true }))
        .first()
    ).toBeVisible();
    if (phone) {
      const plannedDay = childPage.getByRole('button', { name: 'Day 1', exact: true });
      await expect(plannedDay).toBeVisible();
      if ((await plannedDay.getAttribute('aria-current')) !== 'true') await plannedDay.click();
      await expect(plannedDay).toHaveAttribute('aria-current', 'true');
      // Other days are inert previews; prove the place on the live Day 1 page.
      await expect(
        childPage
          .locator('[data-day-pager] [data-page-active]')
          .getByRole('button', { name: /Shared Museum343/ })
          .first()
      ).toBeVisible();
    } else await expect(childPage.getByText(c.title, { exact: true }).first()).toBeVisible();
    assert.equal((await control(profile)).child_roster, 1);
    record(profile, 'real_current_authorized_planner_loads_after_explicit_acceptance_destination');
    const childPeople = await openPeople(childPage, c, phone);
    await expect(childPeople.getByRole('button', { name: 'Add guest', exact: true })).toBeDisabled();
    await expect(childPeople.getByLabel('Choose a trip owner', { exact: true })).toBeDisabled();
    record(profile, 'responsible_child_current_UI_has_no_Direct_people_management_authority');
    // Owner revocation keeps existing attendance and immutable original history.
    await invite.getByRole('button', { name: 'Disable invitation link', exact: true }).click();
    await invite.getByRole('button', { name: 'Review change', exact: true }).click();
    await invite.getByRole('button', { name: 'Save change', exact: true }).click();
    await expect(invite.getByText('Invitation link disabled', { exact: true })).toBeVisible();
    assert.equal((await control(profile)).child_roster, 1);
    await childPage.goto(invitationURL);
    await expect(childPage.getByRole('alert')).toBeVisible();
    record(profile, 'revocation_closes_new_invitation_preview_without_retiring_attendance');
    if (!sharingOnly) {
      // Lost Copy stays pending across ordinary lifecycle controls on this Trip.
      await dashboardMenu(page, context, c, phone, 'Duplicate');
      let copyDialog = page.getByRole('dialog', { name: 'Copy this trip?', exact: true });
      state.lose = 'copy_family_trip_with_guest_identities_v3';
      state.lost = false;
      await copyDialog.getByRole('button', { name: 'Copy trip', exact: true }).click();
      await until(() => state.lost);
      original = (await allEntries(page)).find((x) => x.state === 'pending');
      assert(original);
      count = state.mutations.length;
      await dashboardMenu(page, context, c, phone, 'Archive');
      let ld = page.getByRole('dialog', { name: 'Archive trip', exact: true });
      await ld.getByRole('button', { name: 'Archive trip', exact: true }).click();
      await expect(ld.getByRole('alert')).toBeVisible();
      assert.equal(state.mutations.length, count);
      assert.deepEqual((await allEntries(page)).find((x) => x.id === original.id).row, original.row);
      record(profile, 'pending_same_Trip_copy_prevents_lifecycle_send_and_keeps_exact_original');
      await page.reload();
      await dashboardMenu(page, context, c, phone, 'Duplicate');
      copyDialog = page.getByRole('dialog', { name: 'Copy this trip?', exact: true });
      await copyDialog.getByRole('button', { name: 'Check saved result', exact: true }).click();
      await until(async () => !(await localRows(page, 'mutationQueue')).length);
      assert.equal(state.mutations.length, count);
      assert.deepEqual((await allEntries(page)).find((x) => x.id === original.id).row, original.row);
      facts = await control(profile);
      assert.equal(facts.copies.length, 1);
      const guestMaps = facts.maps.filter((m) => m.identity_kind === 'trip_guest');
      assert.equal(guestMaps.length, 2);
      assert(guestMaps.every((m) => m.source_person_id !== m.destination_person_id));
      record(profile, 'combined_dashboard_Copy_recovers_one_destination_and_remaps_canonical_guests');
      const destinationID = facts.copies[0].destination_trip_id;
      const copiedRead = page.waitForResponse(
        (r) =>
          r.url().endsWith('/rest/v1/rpc/get_family_complete_planner_view_v8') &&
          r.request().postDataJSON()?.p_trip_id === destinationID &&
          r.status() === 200
      );
      await page.goto(servers.site + '/trips/' + destinationID);
      const destinationPlan = await (await copiedRead).json();
      assert.equal(destinationPlan.scope.trip_id, destinationID);
      assert.equal(destinationPlan.scope.user_id, actors.owner.id);
      await expect(
        page.getByRole('button', { name: phone ? 'More' : 'Trip settings', exact: true }).first()
      ).toBeVisible();
      record(profile, 'copied_destination_loads_fresh_current_authorized_complete_planner');
      ({ pub, invite } = await openSharing(page, c, phone));
      const resumedInvite = await saveLink(invite, 'Create invitation link', 'Invitation link URL');
      await childPage.goto(resumedInvite);
      await expect(childPage.getByRole('heading', { name: c.title, exact: true })).toBeVisible();
      await lifecycle(page, context, c, phone, 'archive');
      await guestPage.goto(newPublic);
      await expect(guestPage.getByText('This public link has expired or was disabled.', { exact: true })).toBeVisible();
      await childPage.reload();
      await expect(childPage.getByRole('alert')).toBeVisible();
      record(profile, 'ordinary_archive_pauses_both_public_and_authenticated_invitation_delivery');
      await lifecycle(page, context, c, phone, 'unarchive');
      await guestPage.reload();
      await expect(guestPage.getByRole('heading', { level: 1 })).toHaveText(c.title);
      record(profile, 'ordinary_unarchive_rechecks_live_unrevoked_public_eligibility');
      ({ pub, invite } = await openSharing(page, c, phone));
      await reviewLink(pub, 'Disable public link');
      await pub.getByRole('button', { name: 'Save change', exact: true }).click();
      await expect(pub.getByText('Public link disabled', { exact: true })).toBeVisible();
      await reviewLink(invite, 'Disable invitation link');
      await invite.getByRole('button', { name: 'Save change', exact: true }).click();
      await expect(invite.getByText('Invitation link disabled', { exact: true })).toBeVisible();
      await lifecycle(page, context, c, phone, 'trash');
      await lifecycle(page, context, c, phone, 'restore');
      await guestPage.reload();
      await expect(guestPage.getByText('This public link has expired or was disabled.', { exact: true })).toBeVisible();
      await childPage.reload();
      await expect(childPage.getByRole('alert')).toBeVisible();
      facts = await control(profile);
      assert.equal(facts.owner, actors.child.person);
      assert.equal(facts.guests.length, 2);
      assert.equal(facts.child_roster, 1);
      record(profile, 'ordinary_Trash_restore_preserves_people_responsibility_and_explicit_revocations');
      // Archive's real committed result is lost; recovery must inspect, never resend.
      state.lose = 'save_family_trip_lifecycle_v1';
      state.lost = false;
      await dashboardMenu(page, context, c, phone, 'Archive');
      ld = page.getByRole('dialog', { name: 'Archive trip', exact: true });
      await ld.getByRole('button', { name: 'Archive trip', exact: true }).click();
      await until(() => state.lost);
      original = (await allEntries(page)).find((x) => x.state === 'pending');
      assert(original);
      count = state.mutations.length;
      await dashboardMenu(page, context, c, phone, 'Archive');
      ld = page.getByRole('dialog', { name: 'Archive trip', exact: true });
      await ld.getByRole('button', { name: 'Check saved result', exact: true }).click();
      await expect(ld).toHaveCount(0);
      await until(async () => !(await localRows(page, 'mutationQueue')).length);
      assert.equal(state.mutations.length, count);
      assert.deepEqual((await allEntries(page)).find((x) => x.id === original.id).row, original.row);
      await lifecycle(page, context, c, phone, 'unarchive');
      record(profile, 'combined_lost_lifecycle_reply_recovers_historical_original_before_fresh_unarchive');
      await page.goto(servers.site + '/admin');
      if (phone) await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
      await page.getByRole('button', { name: /^Data export$|^Export$/ }).click();
      const requested = page.waitForResponse(
        (r) => r.url().endsWith('/rest/v1/rpc/request_family_trip_invitation_export_v1') && r.status() === 200
      );
      await page.getByRole('button', { name: 'Request export', exact: true }).click();
      await requested;
      await control(profile, 'dispatch');
      const download = page.getByRole('button', { name: 'Download', exact: true }).first();
      await expect(download).toBeVisible();
      const downloadEvent = page.waitForEvent('download');
      await download.click();
      const fileDownload = await downloadEvent,
        target = path.join(out, profile + '-export25-private.json');
      await fileDownload.saveAs(target);
      const bytes = await readFile(target),
        document = JSON.parse(bytes);
      assert.equal(document.schema_version, 25);
      assert.equal(document.family_id, c.family);
      assert.equal(document.requester_person_id, actors.owner.person);
      for (const table of [
        'trip_header_operations_v1',
        'trip_cover_operations_v2',
        'trip_guest_operations_v1',
        'trip_membership_operations_v1',
        'trip_owner_operations_v1',
        'trip_copy_identity_batches_v3',
        'trip_lifecycle_operations_v1',
        'trip_link_operations_v1',
      ])
        assert(document.tables[table].length > 0, table);
      assert(document.tables.trip_invitation_acceptance_references_v1.length > 0);
      for (const raw of [publicURL, newPublic, invitationURL, resumedInvite])
        assert(!bytes.includes(Buffer.from(raw.split('/').pop())));
      record(profile, 'ordinary_export25_request_signed_verified_download_preserves_history_without_raw_bearers');
    }
    ({ pub } = await openSharing(page, c, phone));
    if (sharingOnly) {
      await reviewLink(pub, 'Disable public link');
      await pub.getByRole('button', { name: 'Save change', exact: true }).click();
    }
    await expect(pub.getByText('Public link disabled', { exact: true })).toBeVisible();
    await guestPage.goto(newPublic);
    await expect(guestPage.getByText('This public link has expired or was disabled.', { exact: true })).toBeVisible();
    record(profile, 'public_revocation_removes_guest_access_on_the_same_compiled_candidate');
    if (sharingOnly) {
      sharingRuns.push({
        profile,
        trip: c.trip,
        commands: state.mutations,
        owner_archive: await allEntries(page),
        child_archive: await allEntries(childPage),
      });
      await retire(childPage);
      participantEndings.push(await control(profile, 'participant-finished', { actor: 'child' }));
      if (profile === 'desktop') await retire(page);
      profileEndings.push(await control(profile, 'profile-finished'));
    }
    await page.screenshot({ path: path.join(out, profile + '-combined-completed.png'), fullPage: true });
    await child.close();
    await guest.close();
    await context.close();
    timingProfiles.push({ profile, start_ms: profileStart, end_ms: elapsed() });
    page = null;
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  assert.deepEqual(routing, []);
  for (const [name, sha] of Object.entries(input.manifest))
    assert.equal(hash(await readFile(path.join(await realpath(input.artifact), name))), sha);
  await save(out, 'browser-proof.json', {
    complete: true,
    ...(metadataOnly
      ? {
          scope: input.scope,
          run_context_sha256: input.run_context.plan_sha256,
          run_sessions: runSessions,
          profile_endings: profileEndings,
          metadata_runs: metadataRuns,
          ...(metadataContinuation ? { metadata_start: metadataContinuation.evidence() } : {}),
        }
      : {}),
    ...(sharingOnly
      ? {
          scope: input.scope,
          run_context_sha256: input.run_context.plan_sha256,
          run_sessions: runSessions,
          profile_endings: profileEndings,
          participant_sessions: participantSessions,
          participant_endings: participantEndings,
          sharing_runs: sharingRuns,
          public_replies: publicReplies,
          visible_cover_credits: publicCredits,
        }
      : {}),
    timeline: {
      format: 'family.governance345-browser-timeline.v1',
      environment: managedHooks ? managedHooks.environment : 'owned-local-synthetic',
      artifact_manifest_sha256: input.manifest_sha256 ?? null,
      driver_sha256: driverSha,
      clock: 'performance.now',
      total_ms: elapsed(),
      profiles: timingProfiles,
      checkpoints: timingCheckpoints,
    },
    check_count: checks.length,
    checks,
    uncaught_errors: errors,
    auth_diagnostics: authDiagnostics,
    external_requests: external,
    routing_errors: routing,
    blocked_dependencies: blocked,
    image_requests: imageRequests,
    API_calls: calls,
    mutation_markers: markers,
    signer_origin_mappings: signerMappings,
    endpoint_bound_preview: endpointBound,
    authenticated_JWTs_and_API_responses_unchanged: endpointBound,
    owned_transport_calls: endpointBound ? servers.observed : [],
    ordinary_App: true,
    SDK_replaced: false,
    repository_replaced: false,
    Auth_replaced: false,
    IndexedDB: 'real browser',
    Web_Locks: 'real browser',
    service_workers: 'blocked',
    hosted_calls: managedHooks ? managedHooks.environment === 'managed-primary' : false,
    ...(managedHooks
      ? { managed_session_hooks: managedHooks.observation(), managed_product_acceptance: false, execution_ready: false }
      : {}),
  });
  console.log(JSON.stringify({ complete: true, checks: checks.length }));
} catch (e) {
  for (const [i, ctx] of (browser?.contexts() ?? []).entries()) {
    for (const [j, openPage] of ctx.pages().entries()) {
      await save(out, `failure-page-${i}-${j}-private.json`, {
        state: await openPage
          .evaluate(() => ({
            visibility: document.visibilityState,
            focus: document.hasFocus(),
            online: navigator.onLine,
          }))
          .catch(() => null),
        text: await openPage
          .locator('body')
          .innerText()
          .catch(() => ''),
      });
    }
  }
  if (page)
    await page
      .screenshot({ path: path.join(out, 'failure-' + currentProfile + '.png'), fullPage: true })
      .catch(() => {});
  await save(out, 'browser-failure-private.json', {
    partial_timing: { total_ms: elapsed(), profiles: timingProfiles, checkpoints: timingCheckpoints },
    error: String(e),
    stack: e.stack,
    checks,
    errors,
    auth_diagnostics: authDiagnostics,
    external,
    routing,
    calls,
    endpoint_transport_calls: endpointBound ? servers.observed : [],
  });
  throw e;
} finally {
  if (endpointBound) for (const context of browser?.contexts() ?? []) await context.unrouteAll({ behavior: 'wait' });
  await browser?.close();
  await owner?.close();
  await servers.close();
}
// A late cleanup refusal cannot turn a failed transport into acceptance.
assert.deepEqual(routing, []);

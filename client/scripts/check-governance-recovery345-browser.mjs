/** Same-restoration recovery in the exact frozen App; synthetic local transport only. */
import { expect as baseExpect } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { appendFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { claimManagedDriver345 } from '../../scripts/backend/governance345_browser_hooks.mjs';
import {
  hash,
  launchOwnedBrowser,
  localRows,
  save,
  session,
  until,
} from './helpers/compiledHistoryApp303.mjs';
import { totp } from './helpers/compiledRemovalApp.mjs';
import { externalCoverImage345 } from './helpers/coverImage345.mjs';
import { endpointArtifact345, verifyFrozenAssets345 } from './helpers/endpointArtifact345.mjs';
const managedRun = claimManagedDriver345(import.meta.url);
const managedHooks = managedRun?.hooks ?? null;
const expect = baseExpect.configure({ timeout: 30000 }),
  file = path.resolve(managedRun?.file ?? process.argv[2]);
assert(
  ((managedRun && file.startsWith('/private/tmp/family-governance345-managed-driver-')) ||
    (file.startsWith('/private/tmp/family-governance345-qa-auth-edges-') &&
      path.basename(path.dirname(file)) === 'bound-recovery')) &&
    path.basename(file) === 'browser-input-private.json'
);
const input = JSON.parse(await readFile(file, 'utf8')),
  out = path.dirname(file),
  endpointBound = true;
assert(
  input.scope === 'uncertain_recovery' &&
    (managedHooks || input.endpointArtifact === 'family.preview-https345.v1') &&
    /^[a-f0-9]{64}$/.test(input.run_context.plan_sha256)
);
for (const actor of Object.values(input.actors).map((a) => a.owner))
  for (const [k, v] of Object.entries({
    id: input.run_context.user_id,
    person: input.run_context.person_id,
    family: input.run_context.family_id,
  }))
    assert.equal(actor[k], v);
input.control_file = file;
const progressPath = path.join(out, 'browser-assertion-progress.jsonl');
writeFileSync(progressPath, '', { flag: 'wx', mode: 0o600 });
const servers = managedHooks ? await managedHooks.open(input) : await endpointArtifact345(input),
  checks = [],
  errors = [],
  authDiagnostics = [],
  external = [],
  routing = [],
  blocked = [],
  calls = [],
  markers = [],
  signerMappings = [],
  runSessions = [],
  profileEndings = [],
  runs = [],
  publicReplies = [],
  imageRequests = [];
const timingStart = performance.now(),
  timingProfiles = [],
  timingCheckpoints = [],
  elapsed = () => Math.round(performance.now() - timingStart),
  driverSha = hash(await readFile(new URL(import.meta.url)));
let profileStart, browser, owner, page, currentProfile;
const record = (profile, name) => {
  assert(!checks.some((c) => c.profile === profile && c.name === name));
  checks.push({ profile, name });
  timingCheckpoints.push({ profile, name, at_ms: elapsed() });
  appendFileSync(progressPath, JSON.stringify({ ...timingCheckpoints.at(-1), run_context_sha256: input.run_context.plan_sha256, driver_sha256: driverSha }) + '\n');
  console.log(JSON.stringify({ profile, passed: name }));
};
// Wait for a new document, then let each ordinary UI/API assertion establish
// readiness. Unrelated images must not hold cold recovery behind window.load.
async function loadRecoveryDocument345(page, url) {
  const options = { waitUntil: 'domcontentloaded' };
  return url === undefined ? page.reload(options) : page.goto(url, options);
}

async function login(page, site, actor) {
  await page.bringToFront();
  if (managedHooks?.phoneCancellationCheckpointEnabled === true)
    await managedHooks.beforeRecoverySignin();
  await loadRecoveryDocument345(page, site + '/login');
  await page.locator('input[type=email]').fill(actor.email);
  await page.locator('input[type=password]').fill(actor.password);
  await page.locator('button[type=submit]:visible').click();
  const otp = page.locator('input[autocomplete=one-time-code]');
  await otp.waitFor();
  await otp.fill(totp(actor.secret));
  await page.locator('button[type=submit]:visible').click();
  await page.waitForURL('**/dashboard', { waitUntil: 'domcontentloaded' });
  assert((await session(page))?.access_token);
}

async function control(profile, action = 'facts', data = {}) {
  if (managedHooks) return managedHooks.control(profile, action, data);
  const r = await fetch(input.control, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + input.capability, 'content-type': 'application/json' },
    body: JSON.stringify({ profile, action, ...data }),
  });
  assert.equal(r.status, 200);
  return r.json();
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

// Menu preparation uses the ordinary visible controls on an already ready
// route. Open dialogs and unready/other routes still require a new document.
// Explicit cold-recovery calls use loadRecoveryDocument345 directly.
async function openRecoveryDashboard345(page, site) {
  const url = site + '/dashboard';
  const planned = page.locator('.sec-tools .seg > button:first-child, .m-hscroll [role="tablist"] > button:first-of-type').first();
  const selected = page.locator('.sec-tools .seg > button:first-child.on, .m-hscroll [role="tablist"] > button:first-of-type[aria-selected="true"]').first();
  if (page.url() === url && (await page.getByRole('dialog').count()) === 0 && (await planned.isVisible())) {
    if (!(await selected.isVisible())) await planned.click();
    await expect(selected).toBeVisible();
    return;
  }
  await loadRecoveryDocument345(page, url);
}

async function openRecoveryTrip345(page, site, trip, phone) {
  const url = site + '/trips/' + trip;
  const controls = page.getByRole('button', { name: phone ? 'More' : 'Trip settings', exact: true });
  const ready = phone ? controls.last() : controls.first();
  // Queue retirement can precede the recovery handler's guarded reread and
  // React render. Let that actual UI finish; reloading here discards the
  // in-flight readiness work. A missing control refuses within the existing
  // assertion/child limits rather than issuing another document request.
  if (page.url() === url && (await page.getByRole('dialog').count()) === 0) {
    const retained = page.getByRole('region', { name: 'Saved work recovery', exact: true });
    if (await retained.isVisible()) {
      // This is the read barrier's canonical reread, not a saved-command retry.
      // Cross-tab visibility can retire its automatic recovery continuation.
      const barrier = page.getByRole('alert').filter({ has: retained });
      await barrier.getByRole('button', { name: 'Try again', exact: true }).click();
    }
    await expect(ready).toBeVisible();
    return;
  }
  await loadRecoveryDocument345(page, url);
}

async function dashboardMenu(p, context, c, phone, label, archived = false) {
  await p.bringToFront();
  await openRecoveryDashboard345(p, servers.site);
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
    await openRecoveryDashboard345(p, servers.site);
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
  await openRecoveryTrip345(p, servers.site, c.trip, phone);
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

async function logout(p, phone) {
  if (managedHooks) await managedHooks.beforeLogout(p);
  await loadRecoveryDocument345(p, servers.site + '/dashboard');
  if (phone) await p.getByRole('button', { name: 'Profile', exact: true }).click();
  else await p.locator('nav button:has(>svg.lucide-chevron-down)').last().click();
  await p.getByRole('button', { name: phone ? 'Logout' : 'Log out', exact: true }).click();
  await p.waitForURL('**/login', { waitUntil: 'domcontentloaded' });
  await until(async () => !(await session(p))?.access_token);
}
function browserProof(complete) {
  return {
    complete,
    scope: input.scope,
    run_context_sha256: input.run_context.plan_sha256,
    run_sessions: runSessions,
    profile_endings: profileEndings,
    recovery_runs: runs,
    public_replies: publicReplies,
    image_requests: imageRequests,
    timeline: {
      format: 'family.governance345-recovery-browser-timeline.v1',
      environment: managedHooks ? managedHooks.environment : 'owned-local-synthetic',
      artifact_manifest_sha256: input.manifest_sha256,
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
    API_calls: calls,
    mutation_markers: markers,
    owned_transport_calls: servers.observed,
    ordinary_App: true,
    endpoint_bound_preview: true,
    authenticated_JWTs_and_API_responses_unchanged: true,
    SDK_replaced: false,
    repository_replaced: false,
    Auth_replaced: false,
    IndexedDB: 'real browser',
    Web_Locks: 'real browser',
    service_workers: 'blocked',
    signer_origin_mappings: signerMappings,
    hosted_calls: managedHooks ? managedHooks.environment === 'managed-primary' : false,
    ...(managedHooks
      ? { managed_session_hooks: managedHooks.observation(), managed_product_acceptance: false, execution_ready: false }
      : {}),
  };
}

try {
  ({ browser, owner } = await launchOwnedBrowser(input, out));
  for (const profile of ['desktop', 'phone']) {
    currentProfile = profile;
    profileStart = elapsed();
    const phone = profile === 'phone',
      c = input.cases[profile],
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
      receipts: [],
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
        const original = nativeRoute.request(),
          u = new URL(original.url()),
          firstParty = [servers.site, servers.other, input.api].includes(u.origin),
          route = endpointBound && firstParty ? servers.adapt(nativeRoute, ctx) : nativeRoute,
          req = route.request();
        try {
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
              state.mutations.push({
                name,
                operation: command.operation_id,
                command,
              });
              if (state.lose === name) {
                const r = await route.fetch({ maxRedirects: 0 });
                assert.equal(r.status(), 200);
                state.receipts.push({
                  name,
                  operation: command?.operation_id ?? req.postDataJSON()?.p_command?.operation_id,
                  body: await r.json(),
                  request_body: req.postDataJSON(),
                  bytes_base64: (await r.body()).toString('base64'),
                });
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
                state.receipts.push({
                  name,
                  operation: command?.operation_id ?? req.postDataJSON()?.p_command?.operation_id,
                  body: await r.json(),
                  request_body: req.postDataJSON(),
                  bytes_base64: (await r.body()).toString('base64'),
                });
                state.fault = null;
                return route.abort();
              }
            }
            if (name === 'accept_family_trip_invitation_v1') {
              state.acceptSends++;
              if (state.fault === 'after-accept') {
                const r = await route.fetch({ maxRedirects: 0 });
                assert.equal(r.status(), 200);
                state.receipts.push({
                  name,
                  operation: command?.operation_id ?? req.postDataJSON()?.p_command?.operation_id,
                  body: await r.json(),
                  request_body: req.postDataJSON(),
                  bytes_base64: (await r.body()).toString('base64'),
                });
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
              state.receipts.push({
                name,
                operation: command?.operation_id ?? req.postDataJSON()?.p_command?.operation_id,
                body: await r.json(),
                request_body: req.postDataJSON(),
                bytes_base64: (await r.body()).toString('base64'),
              });
              state.fault = null;
              return route.abort();
            }
            if (name === 'get_family_trip_link_outcome_v1' && state.hold) {
              state.hold = false;
              const r = await route.fetch({ maxRedirects: 0 });
              assert.equal(r.status(), 200);
              state.receipts.push({
                name,
                operation: command?.operation_id ?? req.postDataJSON()?.p_command?.operation_id,
                body: await r.json(),
                request_body: req.postDataJSON(),
                bytes_base64: (await r.body()).toString('base64'),
              });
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
              {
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
            if (
              command &&
              req.method() === 'POST' &&
              (name?.startsWith('save_family_trip_') ||
                name === 'copy_family_trip_with_guest_identities_v3' ||
                name === 'get_family_trip_link_outcome_v1' ||
                name === 'get_family_trip_lifecycle_outcome_v1' ||
                name === 'get_family_trip_copy_outcome_v3')
            ) {
              const response = await route.fetch({ maxRedirects: 0 });
              assert.equal(response.status(), 200);
              state.receipts.push({
                name,
                operation: command.operation_id,
                body: await response.json(),
                request_body: req.postDataJSON(),
                bytes_base64: (await response.body()).toString('base64'),
              });
              return route.fulfill({ response });
            }
            return await route.continue();
          }
          if (managedHooks && u.origin === 'https://images.unsplash.com') {
            const observed = await externalCoverImage345(nativeRoute, {
              environment: managedHooks.environment,
              site: servers.site,
              image: input.image,
            });
            imageRequests.push({ profile, ...observed });
            return;
          }
          if (u.origin === 'https://images.unsplash.com') {
            const referer = req.headers().referer;
            assert(!req.headers().authorization && !req.headers().cookie);
            assert(!referer || referer === new URL(servers.site).origin + '/');
            return route.fulfill({
              status: 200,
              contentType: 'image/webp',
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
          routing.push({ profile, error: String(e), path: u.pathname });
          return route.abort();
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

    const context = await newContext();
    page = await context.newPage();
    await login(page, servers.site, actors.owner);
    runSessions.push(
      await control(profile, 'session', { phase: 'initial', token: (await session(page)).access_token })
    );
    record(profile, 'ordinary_password_TOTP_signin_into_exact_compiled_App');
    if (phone && managedHooks?.phoneInitialCheckpointEnabled === true) {
      for (const a of [errors, authDiagnostics, external, routing]) assert.deepEqual(a, []);
      await verifyFrozenAssets345(input.artifact, input.manifest);
      const desktopPath = path.join(out, 'browser-desktop-prefix.json');
      const partialPhone = { profile: 'phone', start_ms: profileStart, through_ms: elapsed() };
      const prefix = { ...browserProof(false), desktop_profile_complete: true, phone_profile_started: true, phone_initial_complete: true, phone_profile_complete: false, partial_phone_profile: partialPhone, desktop_prefix: { path: desktopPath, sha256: hash(await readFile(desktopPath)) } };
      await save(out, 'browser-phone-initial-prefix.json', prefix);
      await managedHooks.afterRecoveryPhoneInitial(prefix);
    }
    let { pub } = await openSharing(page, c, phone);
    const publicURL = await saveLink(pub, 'Create public link', 'Public link URL');
    const guest = await newContext(),
      guestPage = await guest.newPage();
    await loadRecoveryDocument345(guestPage, publicURL);
    await expect(guestPage.getByRole('heading', { level: 1 })).toHaveText(c.title);
    assert(!(await guestPage.content()).includes('PRIVATE_COMBINED_BROWSER_' + profile));
    record(profile, 'ordinary_public_reader_is_live_before_recovery_faults');
    await reviewLink(pub, 'Replace public link');
    state.fault = 'after-link';
    await pub.getByRole('button', { name: 'Save change', exact: true }).click();
    await expect(pub.getByRole('alert')).toBeVisible();
    await until(() => state.fault === null);
    const pending = (await entries(page)).find((e) => e.state === 'pending');
    assert(pending);
    const exact = structuredClone(pending.row),
      sends = state.linkSends;
    await loadRecoveryDocument345(page);
    const recovered = await recovery(page),
      other = await context.newPage();
    await loadRecoveryDocument345(other, servers.site + '/trips/' + c.trip);
    const otherRecovery = await recovery(other);
    state.hold = true;
    await recovered.getByRole('button', { name: 'Check outcome', exact: true }).click();
    await until(() => state.held);
    await otherRecovery.getByRole('button', { name: 'Check outcome', exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const q = await navigator.locks.query();
          return q.held.some(
            (h) => h.name.startsWith('trek-mutation-flush:') && q.pending.some((p) => p.name === h.name)
          );
        })
      )
      .toBe(true);
    const lock = await page.evaluate(async () => {
      const q = await navigator.locks.query();
      return { held: q.held.map((v) => v.name), pending: q.pending.map((v) => v.name) };
    });
    state.release();
    await until(async () => !(await localRows(page, 'mutationQueue')).length);
    const linkAfter = (await entries(page)).find((e) => e.id === pending.id);
    assert.deepEqual(linkAfter.row, exact);
    assert.equal(state.linkSends, sends);
    await other.close();
    await loadRecoveryDocument345(guestPage);
    await expect(guestPage.getByText('This public link has expired or was disabled.', { exact: true })).toBeVisible();
    record(profile, 'real_IDB23_cold_recovery_and_cross_tab_Web_Locks_preserve_original_without_replay');
    ({ pub } = await openSharing(page, c, phone));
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
    await expect
      .poll(async () => (await entries(page)).find((e) => e.id === cancelled.id)?.proof?.format)
      .toBe('family.trip-sharing-cancellation-pending.v1');
    const beforeCancelSends = state.linkSends;
    await logout(page, phone);
    await login(page, servers.site, actors.owner);
    runSessions.push(
      await control(profile, 'session', { phase: 'successor', token: (await session(page)).access_token })
    );
    if (phone && managedHooks?.phoneSuccessorCheckpointEnabled === true) {
      for (const a of [errors, authDiagnostics, external, routing]) assert.deepEqual(a, []);
      await verifyFrozenAssets345(input.artifact, input.manifest);
      const pendingCancellation = (await entries(page)).find((e) => e.id === cancelled.id);
      assert(pendingCancellation && pendingCancellation.state === 'pending');
      assert.deepEqual(pendingCancellation.row, cancelled.row);
      assert.equal(pendingCancellation.proof?.format, 'family.trip-sharing-cancellation-pending.v1');
      assert.equal(state.linkSends, beforeCancelSends);
      const phoneCancellation = { original: cancelled, pending: pendingCancellation, sends_before_successor: beforeCancelSends, sends_at_checkpoint: state.linkSends, result_checked: false };
      const desktopPath = path.join(out, 'browser-desktop-prefix.json'), initialPath = path.join(out, 'browser-phone-initial-prefix.json');
      const partialPhone = { profile: 'phone', start_ms: profileStart, through_ms: elapsed() };
      const prefix = { ...browserProof(false), desktop_profile_complete: true, phone_profile_started: true, phone_initial_complete: true, phone_successor_adopted: true, phone_cancellation: phoneCancellation, phone_profile_complete: false, partial_phone_profile: partialPhone, desktop_prefix: { path: desktopPath, sha256: hash(await readFile(desktopPath)) }, phone_initial_prefix: { path: initialPath, sha256: hash(await readFile(initialPath)) } };
      await save(out, 'browser-phone-successor-prefix.json', prefix);
      await managedHooks.afterRecoveryPhoneSuccessor(prefix);
    }
    await loadRecoveryDocument345(page, servers.site + '/trips/' + c.trip);
    const cancelledRecovery = await recovery(page);
    await cancelledRecovery.getByRole('button', { name: 'Check outcome', exact: true }).click();
    await until(async () => !(await localRows(page, 'mutationQueue')).length);
    const cancelAfter = (await entries(page)).find((e) => e.id === cancelled.id);
    assert.equal(cancelAfter.state, 'cancelled');
    assert.deepEqual(cancelAfter.row, cancelled.row);
    assert.equal(state.linkSends, beforeCancelSends);
    const afterCancelSends = state.linkSends;
    record(profile, 'lost_cancellation_and_real_successor_signin_never_rearm_or_resend');
    if (phone && managedHooks?.phoneCancellationCheckpointEnabled === true) {
      for (const a of [errors, authDiagnostics, external, routing]) assert.deepEqual(a, []);
      await verifyFrozenAssets345(input.artifact, input.manifest);
      assert.equal(cancelAfter.proof?.format, 'family.trip-sharing-proof.v1');
      assert.equal(cancelAfter.proof.outcome.status, 'cancelled');
      assert.equal(cancelAfter.proof.outcome.operation_id, cancelled.id);
      assert.equal(cancelAfter.proof.outcome.current_scope.session_id, runSessions.at(-1).identity.session_id);
      const successorPath = path.join(out, 'browser-phone-successor-prefix.json');
      const successor = JSON.parse(await readFile(successorPath, 'utf8'));
      const resolution = { original: cancelled, resolved: cancelAfter, sends_before_check: beforeCancelSends, sends_after_check: afterCancelSends, queue_rows: await localRows(page, 'mutationQueue'), result_checked: true };
      const partialPhone = { profile: 'phone', start_ms: profileStart, through_ms: elapsed() };
      const prefix = { ...browserProof(false), desktop_profile_complete: true, phone_profile_started: true, phone_initial_complete: true, phone_successor_adopted: true, phone_cancellation: successor.phone_cancellation, phone_cancellation_resolved: true, phone_cancellation_resolution: resolution, phone_profile_complete: false, partial_phone_profile: partialPhone, desktop_prefix: successor.desktop_prefix, phone_initial_prefix: successor.phone_initial_prefix, phone_successor_prefix: { path: successorPath, sha256: hash(await readFile(successorPath)) } };
      await save(out, 'browser-phone-cancellation-prefix.json', prefix);
      await managedHooks.afterRecoveryPhoneCancellation(prefix);
    }

    ({ pub } = await openSharing(page, c, phone));
    const newPublic = await saveLink(pub, 'Replace public link', 'Public link URL');
    await dashboardMenu(page, context, c, phone, 'Duplicate');
    let d = page.getByRole('dialog', { name: 'Copy this trip?', exact: true });
    state.lose = 'copy_family_trip_with_guest_identities_v3';
    state.lost = false;
    await d.getByRole('button', { name: 'Copy trip', exact: true }).click();
    await until(() => state.lost);
    const copied = (await allEntries(page)).find((e) => e.state === 'pending');
    assert(copied);
    const beforeLifecycle = state.mutations.length;
    await dashboardMenu(page, context, c, phone, 'Archive');
    let ld = page.getByRole('dialog', { name: 'Archive trip', exact: true });
    await ld.getByRole('button', { name: 'Archive trip', exact: true }).click();
    await expect(ld.getByRole('alert')).toBeVisible();
    assert.equal(state.mutations.length, beforeLifecycle);
    assert.deepEqual((await allEntries(page)).find((e) => e.id === copied.id).row, copied.row);
    record(profile, 'pending_same_Trip_copy_prevents_lifecycle_send_and_keeps_exact_original');
    await loadRecoveryDocument345(page);
    await dashboardMenu(page, context, c, phone, 'Duplicate');
    d = page.getByRole('dialog', { name: 'Copy this trip?', exact: true });
    await d.getByRole('button', { name: 'Check saved result', exact: true }).click();
    await until(async () => !(await localRows(page, 'mutationQueue')).length);
    assert.equal(state.mutations.length, beforeLifecycle);
    const copyAfter = (await allEntries(page)).find((e) => e.id === copied.id);
    assert.deepEqual(copyAfter.row, copied.row);
    const facts = await control(profile);
    assert.equal(facts.copies.length, 1);
    const guestMaps = facts.maps.filter((m) => m.identity_kind === 'trip_guest');
    assert.equal(guestMaps.length, 2);
    assert(guestMaps.every((m) => m.source_person_id !== m.destination_person_id));
    record(profile, 'combined_dashboard_Copy_recovers_one_destination_and_remaps_canonical_guests');
    const destination = facts.copies[0].destination_trip_id,
      reading = page.waitForResponse(
        (r) =>
          r.url().endsWith('/rest/v1/rpc/get_family_complete_planner_view_v8') &&
          r.request().postDataJSON()?.p_trip_id === destination &&
          r.status() === 200
      );
    await loadRecoveryDocument345(page, servers.site + '/trips/' + destination);
    const plan = await (await reading).json();
    assert.equal(plan.scope.trip_id, destination);
    assert.equal(plan.scope.user_id, actors.owner.id);
    await expect(
      page.getByRole('button', { name: phone ? 'More' : 'Trip settings', exact: true }).first()
    ).toBeVisible();
    record(profile, 'copied_destination_loads_fresh_current_authorized_complete_planner');
    await lifecycle(page, context, c, phone, 'archive');
    await loadRecoveryDocument345(guestPage, newPublic);
    await expect(guestPage.getByText('This public link has expired or was disabled.', { exact: true })).toBeVisible();
    await lifecycle(page, context, c, phone, 'unarchive');
    await loadRecoveryDocument345(guestPage);
    await expect(guestPage.getByRole('heading', { level: 1 })).toHaveText(c.title);
    record(profile, 'ordinary_archive_pauses_public_delivery_and_unarchive_rechecks_eligibility');
    ({ pub } = await openSharing(page, c, phone));
    await reviewLink(pub, 'Disable public link');
    await pub.getByRole('button', { name: 'Save change', exact: true }).click();
    await expect(pub.getByText('Public link disabled', { exact: true })).toBeVisible();
    await lifecycle(page, context, c, phone, 'trash');
    await lifecycle(page, context, c, phone, 'restore');
    await loadRecoveryDocument345(guestPage);
    await expect(guestPage.getByText('This public link has expired or was disabled.', { exact: true })).toBeVisible();
    const afterRestore = await control(profile);
    assert.equal(afterRestore.owner, c.child_person);
    assert.equal(afterRestore.guests.length, 2);
    assert.equal(afterRestore.child_roster, 1);
    record(profile, 'ordinary_Trash_restore_preserves_people_responsibility_and_explicit_revocations');
    state.lose = 'save_family_trip_lifecycle_v1';
    state.lost = false;
    await dashboardMenu(page, context, c, phone, 'Archive');
    ld = page.getByRole('dialog', { name: 'Archive trip', exact: true });
    await ld.getByRole('button', { name: 'Archive trip', exact: true }).click();
    await until(() => state.lost);
    const lostLifecycle = (await allEntries(page)).find((e) => e.state === 'pending');
    assert(lostLifecycle);
    const lifeCount = state.mutations.length;
    await dashboardMenu(page, context, c, phone, 'Archive');
    ld = page.getByRole('dialog', { name: 'Archive trip', exact: true });
    await ld.getByRole('button', { name: 'Check saved result', exact: true }).click();
    await expect(ld).toHaveCount(0);
    await until(async () => !(await localRows(page, 'mutationQueue')).length);
    assert.equal(state.mutations.length, lifeCount);
    const lifecycleAfter = (await allEntries(page)).find((e) => e.id === lostLifecycle.id);
    assert.deepEqual(lifecycleAfter.row, lostLifecycle.row);
    await lifecycle(page, context, c, phone, 'unarchive');
    record(profile, 'combined_lost_lifecycle_reply_recovers_historical_original_before_fresh_unarchive');
    const archive = await allEntries(page);
    await loadRecoveryDocument345(page, servers.site + '/trips/' + c.trip);
    await expect(
      page.getByRole('button', { name: phone ? 'More' : 'Trip settings', exact: true }).first()
    ).toBeVisible();
    assert.deepEqual(await allEntries(page), archive);
    record(profile, 'all_recovered_originals_stay_durable_after_cold_reload');
    runs.push({
      profile,
      trip: c.trip,
      commands: state.mutations,
      archive,
      receipts: state.receipts,
      lock,
      before_cancel_sends: beforeCancelSends,
      after_cancel_sends: afterCancelSends,
      destination,
      snapshots: {
        link: { before: pending, after: linkAfter },
        cancellation: { before: cancelled, after: cancelAfter },
        copy: { before: copied, after: copyAfter },
        lifecycle: { before: lostLifecycle, after: lifecycleAfter },
      },
    });
    if (profile === 'desktop') await retire(page);
    profileEndings.push(await control(profile, 'profile-finished'));
    if (phone && managedHooks?.phoneFinishedCheckpointEnabled === true) {
      assert(!page.isClosed() && context.pages().includes(page) && browser.contexts().includes(context) && browser.contexts().includes(guest));
      timingProfiles.push({ profile, start_ms: profileStart, end_ms: elapsed() });
      for (const a of [errors, authDiagnostics, external, routing]) assert.deepEqual(a, []);
      await verifyFrozenAssets345(input.artifact, input.manifest);
      const cancellationPath = path.join(out, 'browser-phone-cancellation-prefix.json');
      const cancellation = JSON.parse(await readFile(cancellationPath, 'utf8'));
      const prefix = { ...browserProof(false), desktop_profile_complete: true, phone_profile_started: true, phone_initial_complete: true, phone_successor_adopted: true, phone_cancellation_resolved: true, phone_profile_complete: true, phone_contexts_open_at_checkpoint: true, phone_cancellation: cancellation.phone_cancellation, phone_cancellation_resolution: cancellation.phone_cancellation_resolution, desktop_prefix: cancellation.desktop_prefix, phone_initial_prefix: cancellation.phone_initial_prefix, phone_successor_prefix: cancellation.phone_successor_prefix, phone_cancellation_prefix: { path: cancellationPath, sha256: hash(await readFile(cancellationPath)) } };
      await save(out, 'browser-phone-finished-prefix.json', prefix);
      await managedHooks.afterRecoveryPhoneFinished(prefix);
    }
    await page.screenshot({ path: path.join(out, profile + '-recovery-completed.png'), fullPage: true });
    await guest.close();
    await context.close();
    if (!phone || managedHooks?.phoneFinishedCheckpointEnabled !== true)
      timingProfiles.push({ profile, start_ms: profileStart, end_ms: elapsed() });
    page = null;
    if (profile === 'desktop' && managedHooks?.desktopCheckpointEnabled === true) {
      for (const a of [errors, authDiagnostics, external, routing]) assert.deepEqual(a, []);
      await verifyFrozenAssets345(input.artifact, input.manifest);
      const prefix = { ...browserProof(false), desktop_profile_complete: true, phone_profile_started: false };
      await save(out, 'browser-desktop-prefix.json', prefix);
      await managedHooks.afterRecoveryDesktop(prefix);
    }
  }
  for (const a of [errors, authDiagnostics, external, routing]) assert.deepEqual(a, []);
  await verifyFrozenAssets345(input.artifact, input.manifest);
  await save(out, 'browser-proof.json', browserProof(true));
  console.log(JSON.stringify({ complete: true, checks: checks.length }));
} catch (error) {
  for (const [i, ctx] of (browser?.contexts() ?? []).entries())
    for (const [j, p] of ctx.pages().entries())
      await save(out, `failure-page-${i}-${j}-private.json`, {
        text: await p
          .locator('body')
          .innerText()
          .catch(() => ''),
        buttons: await p
          .getByRole('button')
          .allTextContents()
          .catch(() => []),
      });
  await page
    ?.screenshot({ path: path.join(out, 'failure-' + currentProfile + '.png'), fullPage: true })
    .catch(() => {});
  await save(out, 'browser-failure-private.json', {
    error: String(error),
    stack: error.stack,
    checks,
    errors,
    authDiagnostics,
    routing,
    calls,
    transport: servers.observed,
  });
  throw error;
} finally {
  for (const ctx of browser?.contexts() ?? []) await ctx.unrouteAll({ behavior: 'wait' });
  await browser?.close();
  await owner?.close();
  await servers.close();
}

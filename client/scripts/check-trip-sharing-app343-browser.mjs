/** Exact ordinary index/main/App. Genuine services, IndexedDB and Web Locks. */
import { expect as baseExpect } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import {
  artifactServers,
  hash,
  launchOwnedBrowser,
  localRows,
  login,
  save,
  session,
  until,
} from './helpers/compiledHistoryApp303.mjs';
import { totp } from './helpers/compiledRemovalApp.mjs';
const expect = baseExpect.configure({ timeout: 30000 }),
  file = path.resolve(process.argv[2]);
assert(
  file.startsWith('/private/tmp/family-trip-sharing-app343-site-') &&
    path.basename(file) === 'browser-input-private.json'
);
const input = JSON.parse(await readFile(file, 'utf8')),
  out = path.dirname(file);
assert.equal(input.api, 'http://127.0.0.1:58071');
const servers = await artifactServers(input),
  checks = [],
  errors = [],
  external = [],
  routing = [],
  blocked = [],
  calls = [],
  markers = [],
  signerMappings = [];
let browser, owner, page, currentProfile;
const record = (profile, name) => {
  assert(!checks.some((c) => c.profile === profile && c.name === name));
  checks.push({ profile, name });
  console.log(JSON.stringify({ profile, passed: name }));
};
async function control(profile, action = 'facts') {
  const r = await fetch(input.control, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + input.capability, 'content-type': 'application/json' },
    body: JSON.stringify({ profile, action }),
  });
  assert.equal(r.status, 200);
  return r.json();
}
async function entries(p) {
  return (await localRows(p, 'syncMeta')).flatMap((r) => r.familyBookingCreationArchive?.trip_sharing ?? []);
}
async function openSharing(p, c, phone) {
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
  ({ browser, owner } = await launchOwnedBrowser(input, out));
  for (const profile of ['desktop', 'phone']) {
    currentProfile = profile;
    const phone = profile === 'phone',
      c = input.cases[profile],
      actors = input.actors[profile];
    const state = { fault: null, hold: false, held: false, release: null, linkSends: 0, acceptSends: 0 };
    const newContext = async () => {
      const ctx = await browser.newContext({
        viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        isMobile: phone,
        hasTouch: phone,
        locale: 'en-US',
        serviceWorkers: 'block',
        acceptDownloads: true,
      });
      await ctx.route('**/*', async (route) => {
        const req = route.request(),
          u = new URL(req.url());
        try {
          if (u.origin === servers.site || u.origin === servers.other) return route.continue();
          if (u.origin === input.api) {
            const name = u.pathname.split('/').pop();
            let command;
            if (req.method() === 'POST' && u.pathname.startsWith('/rest/v1/rpc/')) {
              const body = req.postDataJSON();
              command = body?.p_command;
              if (
                ['save_family_trip_link_v1', 'accept_family_trip_invitation_v1'].includes(name) ||
                (name?.endsWith('_outcome_v1') &&
                  body?.p_cancel === true &&
                  command?.format?.startsWith('family.trip-'))
              ) {
                const p = ctx.pages().find((p) => p.url().startsWith(servers.site)),
                  rows = await entries(p),
                  entry = rows.find((e) => e.id === command.operation_id);
                assert(entry, 'durable original before actual mutation');
                assert.deepEqual(entry.row.body.command, command);
                assert(
                  ['family.trip-sharing-attempt.v1', 'family.trip-sharing-cancellation-pending.v1'].includes(
                    entry.proof.format
                  )
                );
                markers.push({ profile, operation: command.operation_id, phase: entry.proof.format });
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
            if (name === 'public-trip') assert(!req.headers().authorization && !req.headers().cookie);
            return route.continue();
          }
          if (req.url() === input.image_url) {
            assert(!req.headers().referer && !req.headers().authorization && !req.headers().cookie);
            return route.fulfill({ status: 200, contentType: 'image/webp', body: Buffer.from(input.image, 'base64') });
          }
          if (['data:', 'blob:'].includes(u.protocol)) return route.continue();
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
    record(profile, 'ordinary_password_TOTP_signin_into_exact_compiled_App');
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
    await guestPage.goto(publicURL);
    await expect(guestPage.getByRole('heading', { level: 1 })).toHaveText(c.title);
    await expect(guestPage.getByRole('link', { name: 'Synthetic Créatrice 東京', exact: true })).toBeVisible();
    await expect(guestPage.getByText('12.34 USD', { exact: true })).toBeVisible();
    await guestPage.getByRole('button', { name: 'Load shared image', exact: true }).click();
    await expect
      .poll(() => guestPage.locator('img[src^="blob:"]').evaluate((i) => i.complete && i.naturalWidth === 3))
      .toBe(true);
    assert(!(await guestPage.content()).includes('PRIVATE_HEADER_343'));
    assert(!(await guestPage.content()).includes('PRIVATE_FINANCE_343'));
    record(profile, 'ordinary_guest_page_uses_actual_public_Edge_registered_media_exact_costs_and_visible_credit');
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
    const newPublic = await saveLink(pub, 'Replace public link', 'Public link URL');
    const invitationURL = await saveLink(invite, 'Create invitation link', 'Invitation link URL');
    assert(invitationURL.startsWith(servers.site + '/join/ti1_'));
    assert.equal(state.acceptSends, 0);
    record(profile, 'ordinary_invitation_issue_has_a_separate_purpose_and_no_public_permissions');
    const foreign = await newContext(),
      foreignPage = await foreign.newPage();
    await login(foreignPage, servers.site, actors.foreign);
    await foreignPage.goto(invitationURL);
    await expect(foreignPage.getByRole('alert')).toBeVisible();
    await expect(foreignPage.getByRole('button', { name: 'Review joining this trip', exact: true })).toHaveCount(0);
    assert.equal(state.acceptSends, 0);
    await foreign.close();
    record(profile, 'different_Family_signin_cannot_preview_or_accept_the_live_invitation');
    const child = await newContext(),
      childPage = await child.newPage();
    await childPage.goto(invitationURL);
    await childPage.waitForURL((u) => u.pathname === '/login');
    assert.equal(new URL(childPage.url()).searchParams.get('redirect'), new URL(invitationURL).pathname);
    await signInCurrent(childPage, actors.child);
    await childPage.waitForURL('**/join/*');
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
      await expect(childPage.getByRole('button', { name: 'Shared Museum343', exact: true })).toBeVisible();
      await expect(childPage.getByRole('button', { name: 'Day 3', exact: true })).toBeVisible();
    } else await expect(childPage.getByText(c.title, { exact: true }).first()).toBeVisible();
    assert.equal((await control(profile)).child_roster, 1);
    record(profile, 'real_current_authorized_planner_loads_after_explicit_acceptance_destination');
    // Owner revocation keeps existing attendance and immutable original history.
    await invite.getByRole('button', { name: 'Disable invitation link', exact: true }).click();
    await invite.getByRole('button', { name: 'Review change', exact: true }).click();
    await invite.getByRole('button', { name: 'Save change', exact: true }).click();
    await expect(invite.getByText('Invitation link disabled', { exact: true })).toBeVisible();
    assert.equal((await control(profile)).child_roster, 1);
    await childPage.goto(invitationURL);
    await expect(childPage.getByRole('alert')).toBeVisible();
    record(profile, 'revocation_closes_new_invitation_preview_without_retiring_attendance');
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
    for (const raw of [publicURL, newPublic, invitationURL]) assert(!bytes.includes(Buffer.from(raw.split('/').pop())));
    record(profile, 'ordinary_export25_request_signed_verified_download_preserves_history_without_raw_bearers');
    ({ pub } = await openSharing(page, c, phone));
    await reviewLink(pub, 'Disable public link');
    await pub.getByRole('button', { name: 'Save change', exact: true }).click();
    await expect(pub.getByText('Public link disabled', { exact: true })).toBeVisible();
    await guestPage.goto(newPublic);
    await expect(guestPage.getByText('This public link has expired or was disabled.', { exact: true })).toBeVisible();
    record(profile, 'public_revocation_removes_guest_access_on_the_same_compiled_candidate');
    await page.screenshot({ path: path.join(out, profile + '-sharing-completed.png'), fullPage: true });
    await child.close();
    await guest.close();
    await context.close();
    page = null;
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  assert.deepEqual(routing, []);
  for (const [name, sha] of Object.entries(input.manifest))
    assert.equal(hash(await readFile(path.join(await realpath(input.artifact), name))), sha);
  await save(out, 'browser-proof.json', {
    complete: true,
    check_count: checks.length,
    checks,
    uncaught_errors: errors,
    external_requests: external,
    routing_errors: routing,
    blocked_dependencies: blocked,
    API_calls: calls,
    mutation_markers: markers,
    signer_origin_mappings: signerMappings,
    ordinary_App: true,
    SDK_replaced: false,
    repository_replaced: false,
    Auth_replaced: false,
    IndexedDB: 'real browser',
    Web_Locks: 'real browser',
    service_workers: 'blocked',
    hosted_calls: false,
  });
  console.log(JSON.stringify({ complete: true, checks: checks.length }));
} catch (e) {
  for (const [i, ctx] of (browser?.contexts() ?? []).entries()) {
    for (const [j, openPage] of ctx.pages().entries()) {
      await save(out, `failure-page-${i}-${j}-private.json`, {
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
    error: String(e),
    stack: e.stack,
    checks,
    errors,
    external,
    routing,
    calls,
  });
  throw e;
} finally {
  await browser?.close();
  await owner?.close();
  await servers.close();
}

/** Frozen ordinary index/main/App; no SDK, component, repository or Auth replacement. */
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
  until,
} from './helpers/compiledHistoryApp303.mjs';
const expect = baseExpect.configure({ timeout: 30000 });
const file = path.resolve(process.argv[2]);
assert(
  file.startsWith('/private/tmp/family-trip-people-app322-site-') &&
    path.basename(file) === 'browser-input-private.json'
);
const input = JSON.parse(await readFile(file, 'utf8')),
  output = path.dirname(file);
assert.equal(input.api, 'http://127.0.0.1:58071');
const servers = await artifactServers(input),
  checks = [],
  errors = [],
  external = [],
  blocked = [],
  routing = [],
  calls = [],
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
async function openPeople(p, c, phone) {
  await p.goto(servers.site + '/trips/' + c.trip);
  let direct = p.getByRole('button', { name: 'Trip settings', exact: true });
  if (phone) {
    await p.getByRole('button', { name: 'More', exact: true }).last().click();
    direct = p.getByRole('button', { name: 'Trip settings', exact: true });
  }
  await direct.first().click();
  const editor = p.locator('[data-trip-people-editor="' + (phone ? 'phone' : 'desktop') + '"]');
  await expect(editor.getByRole('button', { name: 'Refresh people', exact: true })).toBeEnabled();
  return editor;
}
async function submitPeople(editor) {
  await editor.getByRole('button', { name: 'Review change', exact: true }).click();
  await editor.getByRole('button', { name: 'Save change', exact: true }).click();
  await expect(editor.getByText('Saved. The current trip people have been refreshed.', { exact: true })).toBeVisible();
}
async function createGuest(editor) {
  await editor.getByRole('button', { name: 'Add guest', exact: true }).click();
  await editor.getByLabel('Guest name', { exact: true }).fill('Same name');
  await submitPeople(editor);
}
async function openDashboardCopy(page, context, c, phone) {
  if (!phone) {
    const sourceCard = page.locator('.trip-card').filter({ has: page.getByText(c.title, { exact: true }) });
    await sourceCard.getByRole('button', { name: 'Duplicate', exact: true }).click();
    return;
  }
  const target = page.getByText(c.title, { exact: true }).first();
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  assert(box);
  const touch = await context.newCDPSession(page);
  const menu = page.getByRole('dialog', { name: c.title, exact: true });
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }],
  });
  await new Promise((resolve) => setTimeout(resolve, 650));
  await expect(menu).toBeVisible();
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await touch.detach();
  await expect(menu).toBeVisible();
  await menu.getByRole('button', { name: 'Duplicate', exact: true }).tap();
}
try {
  ({ browser, owner } = await launchOwnedBrowser(input, output));
  for (const profile of ['desktop', 'phone']) {
    currentProfile = profile;
    const phone = profile === 'phone',
      c = input.cases[profile],
      actor = input.actors[profile];
    let loseGuest = false,
      loseCopy = false,
      guestLost = false,
      copyLost = false,
      guestSends = 0,
      copySends = 0,
      offlineAssets = false;
    const context = await browser.newContext({
      viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      isMobile: phone,
      hasTouch: phone,
      locale: 'en-US',
      serviceWorkers: 'block',
      acceptDownloads: true,
    });
    await context.route('**/*', async (route) => {
      const req = route.request(),
        u = new URL(req.url());
      try {
        if (u.origin === servers.site || u.origin === servers.other) {
          if (!offlineAssets) return route.continue();
          // The same immutable App bytes stay available during the cold data
          // read check. This does not qualify service-worker asset availability.
          const response = await fetch(req.url(), { redirect: 'error' });
          return route.fulfill({
            status: response.status,
            headers: Object.fromEntries(response.headers),
            body: Buffer.from(await response.arrayBuffer()),
          });
        }
        if (u.origin === input.api) {
          if (u.pathname.endsWith('/save_family_trip_guest_v1')) {
            guestSends++;
            if (loseGuest) {
              const r = await route.fetch({ maxRedirects: 0 });
              assert.equal(r.status(), 200);
              loseGuest = false;
              guestLost = true;
              return route.abort();
            }
          }
          if (u.pathname.endsWith('/copy_family_trip_with_guest_identities_v3')) {
            copySends++;
            if (loseCopy) {
              const r = await route.fetch({ maxRedirects: 0 });
              assert.equal(r.status(), 200);
              loseCopy = false;
              copyLost = true;
              return route.abort();
            }
          }
          if (u.pathname === '/functions/v1/get-family-export-download') {
            const response = await route.fetch({ maxRedirects: 0 }),
              status = response.status();
            if (status === 200) {
              const d = await response.json(),
                signed = new URL(d.signed_url);
              assert.equal(signed.origin, 'http://proxy:9000');
              d.signed_url = input.api + signed.pathname + signed.search;
              signerMappings.push(profile);
              const body = JSON.stringify(d);
              return route.fulfill({
                response,
                body,
                headers: { ...response.headers(), 'content-length': String(Buffer.byteLength(body)) },
              });
            }
            return route.fulfill({ response });
          }
          return route.continue();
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
        routing.push(String(e));
        return route.abort();
      }
    });
    await context.routeWebSocket('**/*', (ws) => {
      blocked.push('websocket:' + new URL(ws.url()).pathname);
      ws.close();
    });
    page = await context.newPage();
    page.on('pageerror', (e) => errors.push({ profile, message: e.message }));
    page.on('response', (r) => {
      const u = new URL(r.url());
      if (u.origin === input.api)
        calls.push({ profile, path: u.pathname, method: r.request().method(), status: r.status() });
    });
    await login(page, servers.site, actor);
    await expect(page.getByText(c.title, { exact: true }).first()).toBeVisible();
    record(profile, 'ordinary_App_password_TOTP_and_enriched_dashboard');
    let editor = await openPeople(page, c, phone);
    await expect(editor.locator('[data-person-id="' + c.child + '"]')).toBeVisible();
    record(profile, 'ordinary_Trip_header_and_complete_people_editor');
    await createGuest(editor);
    loseGuest = true;
    await editor.getByRole('button', { name: 'Add guest', exact: true }).click();
    await editor.getByLabel('Guest name', { exact: true }).fill('Same name');
    await editor.getByRole('button', { name: 'Review change', exact: true }).click();
    await editor.getByRole('button', { name: 'Save change', exact: true }).click();
    await until(() => guestLost);
    await page.reload();
    // Recovery is reachable while the complete planner is deliberately held.
    await page.getByRole('button', { name: 'Check outcome', exact: true }).click();
    await until(async () => !(await localRows(page, 'mutationQueue')).length);
    editor = await openPeople(page, c, phone);
    assert.equal(guestSends, 2);
    record(profile, 'lost_guest_reply_cold_recovery_inspects_original_without_resending');
    const guests = (await control(profile)).guests;
    assert.equal(guests.length, 2);
    assert(!guests.some((g) => g.person_id === c.child));
    record(profile, 'same_name_unlinked_Family_child_and_two_explicit_guests_remain_distinct');
    const guest = guests[0].person_id,
      row = () => editor.locator('[data-person-id="' + guest + '"]');
    await row().getByRole('button', { name: 'Mark not traveling', exact: true }).click();
    await submitPeople(editor);
    await expect(row().getByRole('button', { name: 'Rejoin trip', exact: true })).toBeVisible();
    record(profile, 'guest_retirement_retains_identity_and_roster');
    await row().getByRole('button', { name: 'Rejoin trip', exact: true }).click();
    await submitPeople(editor);
    await expect(row().getByRole('button', { name: 'Mark not traveling', exact: true })).toBeVisible();
    record(profile, 'rejoin_preserves_original_guest_and_roster');
    await editor.getByLabel('Choose a trip owner', { exact: true }).selectOption(c.target);
    await submitPeople(editor);
    const facts = await control(profile);
    assert.equal(facts.owner, c.target);
    assert(!facts.roster.some((r) => r.person_id === c.target));
    assert(facts.booking_links.some((r) => r.person_id === c.child));
    record(profile, 'responsibility_does_not_add_attendance_or_rewrite_booking_history');
    await page.reload();
    editor = await openPeople(page, c, phone);
    await expect(row()).toBeVisible();
    assert.equal((await control(profile)).guests.length, 2);
    record(profile, 'cold_App_read_keeps_saved_roster_identity');
    const saved = await page.evaluate(async () => {
      if (!(await indexedDB.databases()).some((d) => d.name === 'family-planner-cache-v1')) return [];
      const db = await new Promise((resolve, reject) => {
        const q = indexedDB.open('family-planner-cache-v1');
        q.onsuccess = () => resolve(q.result);
        q.onerror = () => reject(q.error);
      });
      try {
        return await new Promise((resolve, reject) => {
          const q = db.transaction('completeSnapshots').objectStore('completeSnapshots').getAll();
          q.onsuccess = () => resolve(q.result);
          q.onerror = () => reject(q.error);
        });
      } finally {
        db.close();
      }
    });
    // This full native planner intentionally has no saved-generation producer.
    // V6's earlier coherent core cannot preserve this reader's complete facts;
    // never recast a full native view as an apparently complete older snapshot.
    assert(!saved.some((r) => r.value.scope.trip_id === c.trip));
    record(profile, 'full_native_planner_does_not_publish_a_lossy_earlier_saved_generation');
    offlineAssets = true;
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText('You appear to be offline', { exact: true })).toBeVisible();
    await expect(
      page.getByText('Reconnect and try again. Your trips stay in the family account.', { exact: true })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Trip settings', exact: true })).toHaveCount(0);
    await expect(page.locator('[data-trip-people-editor]')).toHaveCount(0);
    record(profile, 'cold_offline_full_native_App_refuses_without_legacy_fallback_or_write_controls');
    await context.setOffline(false);
    offlineAssets = false;
    await page.reload();

    await page.goto(servers.site + '/dashboard');
    await openDashboardCopy(page, context, c, phone);
    const copy = page.getByRole('dialog', { name: 'Copy this trip?', exact: true });
    assert.equal(copySends, 0);
    if (phone) record(profile, 'released_long_press_keeps_its_action_sheet_and_opens_Copy_without_sending');
    loseCopy = true;
    await copy.getByRole('button', { name: 'Copy trip', exact: true }).click();
    await until(() => copyLost);
    await until(async () => (await control(profile)).copies.length === 1);
    await page.reload();
    await openDashboardCopy(page, context, c, phone);
    await page.getByRole('button', { name: 'Check saved result', exact: true }).click();
    await until(async () => !(await localRows(page, 'mutationQueue')).length);
    assert.equal(copySends, 1);
    record(profile, 'lost_Copy_reply_cold_recovery_keeps_one_destination_and_never_replays');
    const copied = await control(profile);
    assert.equal(copied.people_maps.filter((m) => m.identity_kind === 'trip_guest').length, 2);
    assert(
      copied.people_maps
        .filter((m) => m.identity_kind === 'trip_guest')
        .every((m) => m.source_person_id !== m.destination_person_id)
    );
    record(profile, 'dashboard_V3_Copy_creates_fresh_guests_and_publishes_fresh_destination');
    await page.goto(servers.site + '/admin');
    if (phone) await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
    await page.getByRole('button', { name: /^Data export$|^Export$/ }).click();
    const queued = page.waitForResponse(
      (r) => r.url().endsWith('/rest/v1/rpc/request_family_trip_identity_export_v1') && r.status() === 200
    );
    await page.getByRole('button', { name: 'Request export', exact: true }).click();
    await queued;
    await control(profile, 'dispatch');
    const download = page.getByRole('button', { name: 'Download', exact: true });
    await expect(download.first()).toBeVisible();
    const pending = page.waitForEvent('download');
    await download.first().click();
    const fileDownload = await pending,
      downloadPath = path.join(output, profile + '-export19-private.json');
    await fileDownload.saveAs(downloadPath);
    const bytes = await readFile(downloadPath),
      document = JSON.parse(bytes);
    assert.equal(document.schema_version, 19);
    assert.equal(document.family_id, c.family);
    assert.equal(document.requester_person_id, actor.person);
    assert.equal(document.tables.trip_copy_identity_batches_v3.length, 1);
    assert.equal(document.tables.trip_guests.filter((g) => g.trip_id === c.trip).length, 2);
    record(profile, 'ordinary_admin_request19_and_verified_original_file_download');
    await page.screenshot({ path: path.join(output, profile + '-completed.png'), fullPage: true });
    await context.close();
    page = null;
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  assert.deepEqual(routing, []);
  for (const [name, sha] of Object.entries(input.manifest))
    assert.equal(hash(await readFile(path.join(await realpath(input.artifact), name))), sha);
  await save(output, 'browser-proof.json', {
    complete: true,
    check_count: checks.length,
    checks,
    uncaught_errors: errors,
    external_requests: external,
    routing_errors: routing,
    blocked_dependencies: blocked,
    API_calls: calls,
    signer_origin_mappings: signerMappings,
    ordinary_App: true,
    SDK_replaced: false,
    repository_replaced: false,
    artifact_manifest_revalidated: true,
    hosted_calls: false,
    service_workers_qualified: false,
    full_native_saved_generation_qualified: false,
    coherent_V6_capture_qualified_in_this_run: false,
    full_native_cold_offline_status: 'closed',
  });
} catch (e) {
  if (page) {
    await page
      .screenshot({ path: path.join(output, 'failure-' + currentProfile + '.png'), fullPage: true })
      .catch(() => {});
    await save(output, 'failure-page-private.json', {
      profile: currentProfile,
      url: page.url(),
      body: (await page.locator('body').innerText()).slice(0, 18000),
    }).catch(() => {});
  }
  await save(output, 'browser-failure-private.json', {
    error: String(e),
    stack: e.stack,
    checks,
    errors,
    external,
    blocked,
    routing,
    calls,
  });
  throw e;
} finally {
  if (browser) await browser.close();
  if (owner) await owner.close();
  await servers.close();
}

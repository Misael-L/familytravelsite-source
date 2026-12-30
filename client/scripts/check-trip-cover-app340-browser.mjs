/** Ordinary frozen App and genuine owned services; no product module overrides. */
import { expect as baseExpect } from '@playwright/test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { claimManagedDriver345 } from '../../scripts/backend/governance345_browser_hooks.mjs';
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
import { externalCoverImage345 } from './helpers/coverImage345.mjs';
import { endpointArtifact345 } from './helpers/endpointArtifact345.mjs';
const managedRun = claimManagedDriver345(import.meta.url),
  managedHooks = managedRun?.hooks ?? null;
const expect = baseExpect.configure({ timeout: 30000 }),
  file = path.resolve(managedRun?.file ?? process.argv[2]);
assert(
  ((managedRun && file.startsWith('/private/tmp/family-governance345-managed-driver-')) ||
    file.startsWith('/private/tmp/family-trip-cover-app340-site-') ||
    file.startsWith('/private/tmp/family-preview-cover345-site-') ||
    (file.startsWith('/private/tmp/family-governance345-qa-auth-edges-') &&
      file.endsWith('/bound-browser/browser-input-private.json'))) &&
    path.basename(file) === 'browser-input-private.json'
);
const input = JSON.parse(await readFile(file, 'utf8')),
  out = path.dirname(file);
input.control_file = file;
const endpointBound = Boolean(managedHooks) || input.endpointArtifact === 'family.preview-https345.v1';
if (!endpointBound) assert.equal(input.api, 'http://127.0.0.1:58071');
const servers = managedHooks
  ? await managedHooks.open(input)
  : endpointBound
    ? await endpointArtifact345(input)
    : await artifactServers(input);
const timingStart = performance.now(),
  profiles = [],
  checkpoints = [],
  elapsed = () => Math.round(performance.now() - timingStart);
let profileStart;
const checks = [],
  errors = [],
  routing = [],
  blocked = [],
  calls = [],
  originals = [],
  downloads = [],
  signerMappings = [],
  imageRequests = [],
  runSessions = [],
  profileEndings = [],
  verifiedSelections = [],
  selectedPhotos = new Map();
if (input.run_context) {
  assert(endpointBound);
  assert(/^[a-f0-9]{64}$/.test(input.run_context.plan_sha256));
  for (const profile of ['desktop', 'phone']) {
    assert.equal(input.actors[profile].id, input.run_context.user_id);
    assert.equal(input.actors[profile].family, input.run_context.family_id);
    assert.equal(input.actors[profile].person, input.run_context.person_id);
  }
}
let browser, owner, page, profile;
const record = (name) => {
  assert(!checks.some((c) => c.profile === profile && c.name === name));
  checks.push({ profile, name });
  checkpoints.push({ profile, name, at_ms: elapsed() });
  console.log(JSON.stringify({ profile, passed: name }));
};
async function control(action = 'facts', data = {}) {
  if (managedHooks) return managedHooks.control(profile, action, data);
  const r = await fetch(input.control, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + input.capability, 'Content-Type': 'application/json' },
    body: JSON.stringify({ profile, action, ...data }),
  });
  assert.equal(r.status, 200);
  return r.json();
}
async function observeSession(phase) {
  if (input.run_context)
    runSessions.push(await control('session', { phase, token: (await session(page)).access_token }));
}
async function retireCurrent() {
  if (managedHooks) return managedHooks.retire(page);
  const old = (await session(page)).access_token;
  const revoked = await fetch((endpointBound ? input.local_api : input.api) + '/auth/v1/logout?scope=global', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + old,
      apikey: endpointBound ? input.anon : input.publicKey,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  assert.equal(revoked.status, 204);
}
async function openNew(recovery = false) {
  await page.goto(servers.site + '/dashboard');
  const b = page.getByRole('button', { name: /New Trip/i });
  await until(async () => (await b.count()) > 0);
  let chosen;
  for (const item of await b.all())
    if (await item.isVisible()) {
      chosen = item;
      break;
    }
  assert(chosen, 'Visible ordinary New Trip control');
  await chosen.click();
  if (recovery) await expect(page.getByRole('button', { name: 'Check outcome', exact: true })).toBeEnabled();
  else await expect(page.getByLabel(/^Title/)).toBeEnabled();
}
async function chooseProviderPhoto(scope, field, mode) {
  await field.fill('Japan');
  const searchReply = page.waitForResponse(
    (r) => r.url() === input.api + '/functions/v1/search-unsplash' && r.request().method() === 'POST'
  );
  await scope.getByRole('button', { name: 'Search Unsplash', exact: true }).click();
  const search = await searchReply;
  assert.equal(search.status(), 200);
  assert.equal((search.headers()['content-type'] ?? '').split(';')[0].trim().toLowerCase(), 'application/json');
  const rawSearch = await search.body();
  assert(rawSearch.length > 0 && rawSearch.length <= 524288);
  const photos = JSON.parse(rawSearch.toString('utf8')).photos;
  assert(Array.isArray(photos) && photos.length > 0 && photos.length <= 9);
  const chosen = mode === 'new' ? photos[0] : photos.find((p) => p.id === selectedPhotos.get(profile));
  assert(
    chosen &&
      /^[A-Za-z0-9_-]{1,64}$/.test(chosen.id) &&
      typeof chosen.photographer === 'string' &&
      chosen.photographer.trim().length > 0
  );
  const buttons = scope.getByRole('button', { name: /^Use/ });
  await expect(buttons).toHaveCount(photos.length);
  const button = buttons.nth(photos.indexOf(chosen));
  assert((await button.getAttribute('aria-label')).includes(chosen.photographer));
  const endpoint = mode === 'new' ? 'verify-new-trip-cover-photo' : 'verify-trip-cover-photo';
  const verificationReply = page.waitForResponse(
    (r) => r.url() === input.api + '/functions/v1/' + endpoint && r.request().method() === 'POST'
  );
  await button.click();
  const verification = await verificationReply;
  assert.equal(verification.status(), 200);
  assert.equal((verification.headers()['content-type'] ?? '').split(';')[0].trim().toLowerCase(), 'application/json');
  const rawVerification = await verification.body();
  assert(rawVerification.length > 0 && rawVerification.length <= 65536);
  const selected = JSON.parse(rawVerification.toString('utf8'));
  assert.equal(selected.photo_id, chosen.id);
  assert(typeof selected.author?.name === 'string' && selected.author.name.trim().length > 0);
  await expect(scope.getByText(selected.author.name, { exact: true }).first()).toBeVisible();
  if (mode === 'new') selectedPhotos.set(profile, chosen.id);
  verifiedSelections.push({
    profile,
    mode,
    visible_author: selected.author.name,
    search: {
      request: search.request().postDataJSON(),
      request_bytes_base64: search.request().postDataBuffer().toString('base64'),
      bytes_base64: rawSearch.toString('base64'),
    },
    verification: {
      endpoint,
      request: verification.request().postDataJSON(),
      request_bytes_base64: verification.request().postDataBuffer().toString('base64'),
      bytes_base64: rawVerification.toString('base64'),
    },
  });
}
async function fill(title, mode) {
  await page.getByLabel(/^Title/).fill(title);
  await page.getByLabel('Description', { exact: true }).fill('Exact genuine browser description');
  await page.getByLabel('Number of days', { exact: false }).fill('9');
  await page.getByLabel('Currency', { exact: true }).click();
  await page
    .getByRole('group', { name: 'Currency', exact: true })
    .getByRole('button', { name: 'JPY', exact: true })
    .click();
  if (mode === 'photo') {
    await chooseProviderPhoto(page, page.getByLabel('Search destination photos', { exact: true }), 'new');
  } else
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'owned.png', mimeType: 'image/png', buffer: Buffer.from(input.image, 'base64') });
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toBeEnabled();
}
async function review() {
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Japan', exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Tokyo', exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Notes', exact: true })).toHaveValue(
    'Exact genuine browser description'
  );
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Propose trip', exact: true })).toBeEnabled();
}
async function close() {
  await page.getByRole('button', { name: 'Close', exact: true }).first().click();
  await expect(page.locator('[data-new-trip-dialog]')).toHaveCount(0);
}
async function complete() {
  const r = page.getByRole('button', { name: 'Return to trips', exact: true });
  await until(async () => (await r.isVisible()) || (await page.locator('[data-new-trip-dialog]').count()) === 0);
  if (await r.isVisible()) await r.click();
  await expect(page.locator('[data-new-trip-dialog]')).toHaveCount(0);
}

async function saved(editor) {
  await expect(editor.getByText('Saved. The current trip details have been refreshed.', { exact: true })).toBeVisible();
  await expect(editor).toHaveAttribute('aria-busy', 'false');
  await expect(editor.locator('input[type=file]')).toBeEnabled();
}
async function editor() {
  await page.goto(servers.site + '/trips/' + input.cases[profile].trip);
  const more = page.getByRole('button', { name: 'More', exact: true });
  if (profile === 'phone') await more.last().click();
  await page.getByRole('button', { name: 'Trip settings', exact: true }).first().click();
  await page.getByRole('button', { name: 'Edit Trip', exact: true }).last().click();
  const e = page.locator('[data-trip-metadata-editor="' + profile + '"]');
  await expect(e.getByRole('button', { name: 'Review cover change', exact: true })).toBeVisible();
  return e;
}
try {
  ({ browser, owner } = await launchOwnedBrowser(input, out));
  for (profile of ['desktop', 'phone']) {
    profileStart = elapsed();
    const phone = profile === 'phone',
      actor = input.actors[profile],
      context = await browser.newContext({
        viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        isMobile: phone,
        hasTouch: phone,
        locale: 'en-US',
        serviceWorkers: 'block',
        acceptDownloads: true,
      });
    let fault = false,
      createCount = 0;
    await context.route('**/*', async (nativeRoute) => {
      const req = nativeRoute.request(),
        u = new URL(req.url());
      const firstParty = [servers.site, servers.other, input.api].includes(u.origin);
      const route = endpointBound && firstParty ? servers.adapt(nativeRoute, context) : nativeRoute;
      try {
        if (u.origin === servers.site || u.origin === servers.other) return await route.continue();
        if (u.origin === input.api) {
          calls.push({ profile, path: u.pathname, method: req.method() });
          if (u.pathname.endsWith('/create_family_new_trip_v1')) {
            const command = JSON.parse(req.postData()).p_command,
              retained = (await localRows(page, 'familyNewTripSubmissions')).find((x) => x.id === command.operation_id);
            assert(retained);
            assert.deepEqual(retained.command, command);
            assert((await localRows(page, 'familyNewTripSubmissionEvents')).some((e) => e.payload?.kind === 'action'));
            createCount++;
            const response = await route.fetch({ maxRedirects: 0 });
            assert.equal(response.status(), 200);
            originals.push({ profile, command, acknowledgement: await response.json() });
            if (fault) {
              fault = false;
              return route.abort();
            }
            return route.fulfill({ response });
          }
          if (u.pathname === '/functions/v1/get-family-export-download' && req.method() === 'POST') {
            const response = await route.fetch({ maxRedirects: 0 });
            if (response.status() !== 200) return route.fulfill({ response });
            const descriptor = await response.json(),
              signed = new URL(descriptor.signed_url);
            if (endpointBound) {
              assert.equal(signed.origin, input.api);
              return route.fulfill({ response });
            }
            assert.equal(signed.origin, 'http://proxy:9000');
            descriptor.signed_url = input.api + signed.pathname + signed.search;
            signerMappings.push({ profile, path: signed.pathname });
            const body = JSON.stringify(descriptor);
            return route.fulfill({
              response,
              body,
              headers: { ...response.headers(), 'content-length': String(Buffer.byteLength(body)) },
            });
          }
          return await route.continue();
        }
        if (u.hostname === 'images.unsplash.com') {
          const observed = await externalCoverImage345(route, {
            environment: managedHooks?.environment ?? 'owned-local-synthetic',
            site: servers.site,
            image: input.image,
          });
          imageRequests.push({ profile, ...observed });
          return;
        }
        blocked.push({ profile, origin: u.origin, path: u.pathname });
        return route.abort();
      } catch (e) {
        routing.push(String(e));
        return route.abort();
      }
    });
    page = await context.newPage();
    page.on('pageerror', (e) => errors.push({ profile, message: String(e) }));
    await login(page, servers.site, actor);
    await observeSession('initial');
    record('ordinary_password_and_TOTP_login');
    await openNew();
    for (const heading of [/^Cover image$/i, /^Name and description$/i, /^Trip dates$/i])
      assert(
        (await page
          .getByRole('heading', { name: heading, exact: true })
          .locator('..')
          .locator('..')
          .locator('svg')
          .count()) > 0
      );
    await expect(
      page.getByText('Shown on the trip’s card and at the top of the planner.', { exact: true })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Add cover image/ })).toBeVisible();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    if (!phone)
      assert(
        await page
          .getByText('Occasion', { exact: true })
          .evaluate((e) => e.closest('section').getBoundingClientRect().x > innerWidth / 2)
      );
    await page.screenshot({ path: path.join(out, profile + '-basics.png'), animations: 'disabled' });
    record('compact_layout_icons_helpers_drop_area_and_right_Occasion');
    const prefix = input.cases[profile].prefix ?? '';
    const title = prefix + 'Private image ' + profile;
    await fill(title, 'upload');
    await close();
    await page.reload();
    await openNew();
    await expect(page.getByLabel(/^Title/)).toHaveValue(title);
    await expect(page.locator('img[src^="blob:"]')).toBeVisible();
    assert.equal(createCount, 0);
    record('cold_text_currency_duration_and_private_image_restore_without_send');
    await review();
    await page.getByRole('button', { name: 'Propose trip', exact: true }).click();
    await complete();
    assert.equal(createCount, 1);
    let facts = await control();
    assert.equal(facts.originals.length, 1);
    assert.equal(facts.uses, 0);
    record('single_private_image_creation_with_genuine_inspected_upload');
    await openNew();
    await fill(prefix + 'Verified photo ' + profile, 'photo');
    facts = await control();
    assert.equal(facts.uses, 0);
    record('search_and_verified_credit_do_not_emit_tracking_before_creation');
    await review();
    fault = true;
    await page.getByRole('button', { name: 'Propose trip', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Check outcome', exact: true })).toBeEnabled();
    assert.equal(createCount, 2);
    await close();
    await page.reload();
    await openNew(true);
    assert.equal(createCount, 2);
    await page.getByRole('button', { name: 'Check outcome', exact: true }).click();
    await complete();
    facts = await control();
    assert.equal(facts.originals.length, 2);
    assert.equal(facts.uses, 1);
    record('lost_creation_reply_cold_outcome_recovery_without_duplicate_Trip_or_tracking');
    // A second real sign-in can inspect/cancel an old image original, never rebind it.
    await openNew();
    await fill(prefix + 'Earlier sign-in ' + profile, 'upload');
    await review();
    fault = true;
    await page.getByRole('button', { name: 'Propose trip', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Check outcome', exact: true })).toBeEnabled();
    await retireCurrent();
    await page.evaluate(() => {
      for (const k of Object.keys(localStorage))
        if (k.startsWith('sb-') && k.endsWith('-auth-token')) localStorage.removeItem(k);
    });
    await login(page, servers.site, actor);
    await observeSession('successor');
    await openNew(true);
    await expect(page.getByText(/belongs to an earlier sign-in/)).toBeVisible();
    assert.equal(createCount, 3);
    await page.getByRole('button', { name: 'Check outcome', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Upload saved cover', exact: true })).toBeDisabled();
    await page.getByRole('button', { name: 'Stop cover upload', exact: true }).click();
    await complete();
    record('genuine_successor_sign_in_preserves_original_session_and_stops_pending_image');
    const e = await editor();
    await chooseProviderPhoto(e, e.getByPlaceholder('Search destination photos', { exact: true }), 'existing');
    await e.getByRole('button', { name: 'Review cover change', exact: true }).click();
    await e.getByRole('button', { name: 'Save change', exact: true }).click();
    await saved(e);
    record('reviewed_existing_Trip_uses_verified_provider_fact');
    // Private replacement then clear keeps the registered bytes while removing selection.
    await e
      .locator('input[type=file]')
      .setInputFiles({ name: 'reviewed.png', mimeType: 'image/png', buffer: Buffer.from(input.image, 'base64') });
    await e.getByRole('button', { name: 'Review cover change', exact: true }).click();
    await e.getByRole('button', { name: 'Save change', exact: true }).click();
    await saved(e);
    await e.getByRole('button', { name: /Remove cover|Clear cover/i }).click();
    await e.getByRole('button', { name: 'Review cover change', exact: true }).click();
    await e.getByRole('button', { name: 'Save change', exact: true }).click();
    await saved(e);
    facts = await control('track');
    assert.equal(facts.uses, 2);
    assert.equal(facts.delivered, 2);
    assert.equal(facts.files, 2);
    record('private_replacement_clear_retains_files_and_tracking_dispatches_once');
    // The frozen345 candidate uses export25; its existing governance driver
    // qualifies that path. Keep the legacy340 export23/24 checks in their cohort.
    if (!endpointBound) {
      await page.goto(servers.site + '/admin?tab=export');
      const exportTab = page.getByRole('button', { name: 'Export', exact: true });
      if (await exportTab.isVisible()) await exportTab.click();
      await expect(page.getByRole('heading', { name: 'Family data export', exact: true })).toBeVisible();
      const queued = page.waitForResponse(
        (r) => r.url().endsWith('/rest/v1/rpc/request_family_photo_tracking_export_v1') && r.status() === 200
      );
      await page.getByRole('button', { name: 'Request export', exact: true }).click();
      await queued;
      const queuedFacts = await control();
      assert.equal(queuedFacts.jobs.length, 2);
      await control('dispatch');
      await page.reload();
      if (await exportTab.isVisible()) await exportTab.click();
      await expect(page.getByRole('button', { name: 'Download', exact: true }).first()).toBeEnabled();
      for (const position of ['first', 'last']) {
        const pending = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Download', exact: true })[position]().click();
        const d = await pending,
          p = path.join(out, profile + '-' + position + '.json');
        await d.saveAs(p);
        const raw = await readFile(p),
          doc = JSON.parse(raw);
        assert.equal(doc.schema_version, position === 'first' ? 24 : 23);
        assert.equal(doc.family_id, input.cases[profile].family);
        if (doc.schema_version === 24) {
          assert.equal(doc.tables.new_trip_operations_v1.length, 3);
          assert.equal(doc.tables.photo_download_uses_v1.length, 2);
        }
        downloads.push({ profile, schema: doc.schema_version, sha256: hash(raw), path: p });
      }
      record('ordinary_export_screen_requests24_and_validates24_and_retained23_downloads');
      await page.screenshot({ path: path.join(out, profile + '-exports.png'), fullPage: true });
    }
    if (input.run_context) {
      if (profile === 'desktop') await retireCurrent();
      profileEndings.push(await control('profile-finished'));
    }
    profiles.push({ profile, start_ms: profileStart, end_ms: elapsed() });
    await context.close();
    page = null;
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(routing, []);
  for (const [n, h] of Object.entries(input.manifest))
    assert.equal(hash(await readFile(path.join(input.artifact, n))), h);
  await save(out, 'browser-proof.json', {
    complete: true,
    check_count: checks.length,
    checks,
    uncaught_errors: errors,
    routing_errors: routing,
    blocked_dependencies: blocked,
    API_calls: calls,
    originals,
    downloads,
    signerMappings,
    image_requests: imageRequests,
    verified_selections: verifiedSelections,
    run_context_sha256: input.run_context?.plan_sha256 ?? null,
    run_sessions: runSessions,
    profile_endings: profileEndings,
    signed_address_translation_only: !endpointBound,
    endpoint_bound_preview: endpointBound,
    authenticated_JWTs_and_API_responses_unchanged: endpointBound,
    endpoint_observations: endpointBound ? servers.observed : [],
    timeline: {
      format: 'family.governance345-cover-browser-timeline.v1',
      environment: managedHooks ? managedHooks.environment : 'owned-local-synthetic',
      artifact_manifest_sha256: input.manifest_sha256 ?? null,
      driver_sha256: hash(await readFile(new URL(import.meta.url))),
      clock: 'performance.now',
      total_ms: elapsed(),
      profiles,
      checkpoints,
    },
    ordinary_App: true,
    SDK_replaced: false,
    repository_replaced: false,
    actual_browser_IndexedDB: true,
    artifact_manifest_revalidated: true,
    hosted_calls: managedHooks ? managedHooks.environment === 'managed-primary' : false,
    ...(managedHooks
      ? { managed_session_hooks: managedHooks.observation(), managed_product_acceptance: false, execution_ready: false }
      : {}),
    service_workers_qualified: false,
    successor_session_qualified: true,
  });
} catch (e) {
  if (page) {
    await page.screenshot({ path: path.join(out, 'failure-' + profile + '.png'), fullPage: true }).catch(() => {});
    await save(out, 'failure-page-private.json', {
      profile,
      url: page.url(),
      body: (await page.locator('body').innerText()).slice(0, 18000),
    }).catch(() => {});
  }
  await save(out, 'browser-failure-private.json', {
    error: String(e),
    stack: e.stack,
    checks,
    errors,
    routing,
    blocked,
    calls,
    endpoint_observations: endpointBound ? servers.observed : [],
  });
  throw e;
} finally {
  if (browser) await browser.close();
  if (owner) await owner.close();
  await servers.close();
}

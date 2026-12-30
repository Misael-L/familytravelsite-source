/** Genuine compiled recovery consumer. Site bytes come from the immutable
 * artifact; API traffic goes only to the owned fixture. No source/env rewrite,
 * authenticated JWT replacement, business response stub or hosted request. */
import { expect as baseExpect } from '@playwright/test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { launchOwnedBrowser, localRows, login, session, until } from './helpers/compiledHistoryApp303.mjs';
import { totp } from './helpers/compiledRemovalApp.mjs';
const expect = baseExpect.configure({ timeout: 30000 });
const file = path.resolve(process.argv[2]),
  out = path.dirname(file),
  input = JSON.parse(await readFile(file, 'utf8'));
assert(
  file.startsWith('/private/tmp/family-recovery-browser345-') && path.basename(file) === 'browser-input-private.json'
);
const hash = (b) => createHash('sha256').update(b).digest('hex'),
  checks = [],
  calls = [],
  errors = [],
  blocked = [],
  routing = [];
let owner,
  browser,
  page,
  profile,
  mode = 'writer';
const record = (name) => {
  checks.push({ profile, name });
  console.log(JSON.stringify({ profile, passed: name }));
};
const write = (name, value) => writeFile(path.join(out, name), JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
async function control(action) {
  const r = await fetch(input.control, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + input.capability, 'content-type': 'application/json' },
    body: JSON.stringify({ profile, action }),
  });
  assert.equal(r.status, 200);
  return r.json();
}
const allEntries = async (p) =>
  (await localRows(p, 'syncMeta')).flatMap((r) =>
    Object.values(r.familyBookingCreationArchive ?? {}).flatMap((v) =>
      Array.isArray(v) ? v.filter((e) => e?.row?.body?.command) : []
    )
  );
const retained = async (p) => ({
  entries: await allEntries(p),
  queue: await localRows(p, 'mutationQueue'),
  drafts: await localRows(p, 'familyNewTripDrafts'),
  revisions: await localRows(p, 'familyNewTripDraftRevisions'),
  images: await p.evaluate(async () => {
    const found = [];
    for (const { name } of await indexedDB.databases()) {
      if (!name?.startsWith('trek-offline-f1-')) continue;
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      try {
        if (db.objectStoreNames.contains('familyNewTripDraftImages')) {
          const rows = await new Promise((resolve, reject) => {
            const r = db.transaction('familyNewTripDraftImages').objectStore('familyNewTripDraftImages').getAll();
            r.onsuccess = () => resolve(r.result);
            r.onerror = () => reject(r.error);
          });
          for (const row of rows) {
            const copy = { ...row };
            for (const [k, v] of Object.entries(copy))
              if (v instanceof Blob) {
                copy[k] = {
                  size: v.size,
                  type: v.type,
                  sha256: [...new Uint8Array(await crypto.subtle.digest('SHA-256', await v.arrayBuffer()))]
                    .map((n) => n.toString(16).padStart(2, '0'))
                    .join(''),
                };
              }
            for (const [k, v] of Object.entries(copy))
              if (v instanceof ArrayBuffer) {
                copy[k] = {
                  size: v.byteLength,
                  sha256: [...new Uint8Array(await crypto.subtle.digest('SHA-256', v))]
                    .map((n) => n.toString(16).padStart(2, '0'))
                    .join(''),
                };
              }
            found.push(copy);
          }
        }
      } finally {
        db.close();
      }
    }
    return found;
  }),
});
const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};
try {
  for (const [label, build] of Object.entries(input.builds)) {
    assert.equal(
      hash(
        Buffer.from(
          '{' +
            Object.keys(build.manifest)
              .sort()
              .map((k) => JSON.stringify(k) + ': ' + JSON.stringify(build.manifest[k]))
              .join(', ') +
            '}'
        )
      ),
      build.manifest_sha256
    );
    for (const [name, h] of Object.entries(build.manifest)) {
      assert(!name.includes('..'));
      assert.equal(hash(await readFile(path.join(build.artifact, name))), h);
    }
    checks.push({ profile: 'artifact', name: label + '_all_exact_manifest_bytes_verified' });
  }
  ({ owner, browser } = await launchOwnedBrowser(input, out));
  for (profile of ['desktop', 'phone']) {
    const phone = profile === 'phone',
      c = input.cases[profile],
      actor = input.actors[profile].owner;
    mode = 'writer';
    let lost = false,
      lose = false;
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
        if (u.origin === input.site) {
          assert(['GET', 'HEAD'].includes(req.method()));
          const build = input.builds[mode],
            candidate = decodeURIComponent(u.pathname).replace(/^\//, '');
          assert(!candidate.includes('..'));
          const name = Object.hasOwn(build.manifest, candidate) ? candidate : 'index.html';
          const bytes = await readFile(path.join(build.artifact, name));
          assert.equal(hash(bytes), build.manifest[name]);
          return route.fulfill({
            status: 200,
            contentType: mime[path.extname(name)] ?? 'application/octet-stream',
            headers: { 'cache-control': 'no-store' },
            body: req.method() === 'HEAD' ? undefined : bytes,
          });
        }
        if (u.origin === input.api) {
          const headers = { ...req.headers() };
          for (const k of [
            'host',
            'connection',
            'content-length',
            'origin',
            'referer',
            'sec-fetch-site',
            'sec-fetch-mode',
            'sec-fetch-dest',
          ])
            delete headers[k];
          if (headers.apikey) {
            assert.equal(headers.apikey, input.public_key);
            headers.apikey = input.anon;
          }
          if (headers.authorization === 'Bearer ' + input.public_key) headers.authorization = 'Bearer ' + input.anon;
          const rpc = u.pathname.startsWith('/rest/v1/rpc/') ? u.pathname.split('/').pop() : null;
          const event = { profile, mode, path: u.pathname, method: req.method() };
          if (rpc && req.method() === 'POST') {
            const b = req.postDataJSON();
            event.cancel = b?.p_cancel ?? null;
            if (mode === 'recovery') {
              assert(
                !(
                  rpc.startsWith('save_') ||
                  rpc.startsWith('request_') ||
                  rpc.startsWith('copy_') ||
                  rpc.startsWith('accept_')
                )
              );
              assert.notEqual(b?.p_cancel, true);
            }
          }
          const response = await context.request.fetch(
            u.pathname === '/functions/v1/get-family-export-download'
              ? input.edge_relay + 'get-family-export-download'
              : input.local_api + u.pathname + u.search,
            { method: req.method(), headers, data: req.postDataBuffer() ?? undefined, maxRedirects: 0, timeout: 45000 }
          );
          event.status = response.status();
          calls.push(event);
          if (mode === 'writer' && lose && rpc === 'save_family_trip_header_v1') {
            assert.equal(response.status(), 200);
            lose = false;
            lost = true;
            return route.abort();
          }
          const bytes = await response.body(),
            outHeaders = { ...response.headers(), 'access-control-allow-origin': '*' };
          for (const k of ['content-encoding', 'transfer-encoding', 'content-length', 'connection'])
            delete outHeaders[k];
          return route.fulfill({ status: response.status(), headers: outHeaders, body: bytes });
        }
        blocked.push({ profile, mode, origin: u.origin, path: u.pathname });
        return route.abort();
      } catch (e) {
        routing.push({ profile, mode, message: String(e) });
        return route.abort();
      }
    });
    page = await context.newPage();
    page.on('pageerror', (e) => errors.push({ profile, mode, message: String(e) }));
    await login(page, input.site, actor);
    record('genuine_writer_password_TOTP_login');
    // Retain a genuine binary draft through the ordinary New Trip UI first.
    const newButtons = page.getByRole('button', { name: /New Trip/i });
    await until(async () => (await newButtons.count()) > 0);
    let button;
    for (const b of await newButtons.all())
      if (await b.isVisible()) {
        button = b;
        break;
      }
    assert(button);
    await button.click();
    await page.getByLabel(/^Title/).fill('Retained image draft ' + profile);
    await page
      .locator('[data-new-trip-dialog] input[type=file]')
      .setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from(input.image, 'base64') });
    await until(async () => (await localRows(page, 'familyNewTripDraftImages')).length > 0);
    await page.getByRole('button', { name: 'Close', exact: true }).first().click();
    await expect(page.locator('[data-new-trip-dialog]')).toHaveCount(0);
    record('ordinary_NewTrip_UI_retains_binary_original_draft');
    await page.goto(input.site + '/trips/' + c.trip);
    if (phone) await page.getByRole('button', { name: 'More', exact: true }).last().click();
    await page.getByRole('button', { name: 'Trip settings', exact: true }).first().click();
    await page.getByRole('button', { name: 'Edit Trip', exact: true }).last().click();
    const editor = page.locator('[data-trip-metadata-editor="' + profile + '"]');
    await expect(editor.getByRole('button', { name: 'Review trip details', exact: true })).toBeEnabled();
    await editor.getByLabel('Title', { exact: true }).fill(c.title + ' saved');
    await editor.getByRole('button', { name: 'Review trip details', exact: true }).click();
    lose = true;
    await editor.getByRole('button', { name: 'Save change', exact: true }).click();
    await until(() => lost);
    const original = (await allEntries(page)).find((e) => e.state === 'pending');
    assert(original);
    const before = await retained(page);
    assert(before.images.length > 0 && before.drafts.length > 0);
    await write(profile + '-retained-before-private.json', before);
    record('genuine_header_commit_lost_reply_has_exact_pending_original');
    const facts = await control('facts');
    assert.equal(facts.name, c.title + ' saved');
    // Same site, same durable browser, exact recovery bytes. No state injection.
    mode = 'recovery';
    await page.goto(input.site + '/dashboard');
    await expect(page.getByRole('heading', { name: 'Recovery mode', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download original work', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Check result', exact: true })).toHaveCount(1);
    assert.deepEqual(await retained(page), before);
    await expect(page.getByText(/^Syncing/)).toHaveCount(0);
    record('exact_recovery_cold_start_keeps_all_rows_and_original_image');
    assert.equal(
      calls.filter((x) => x.profile === profile && x.mode === 'recovery' && x.path.includes('_outcome_')).length,
      0
    );
    await page.getByRole('button', { name: 'Check result', exact: true }).click();
    await expect(
      page.getByText('Result confirmed. Your original request is still retained.', { exact: true })
    ).toBeVisible();
    assert.deepEqual(await retained(page), before);
    record('explicit_successor_result_read_confirms_real_commit_without_settlement_or_replay');
    const downloadEvent = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download original work', exact: true }).click();
    const download = await downloadEvent;
    const target = path.join(out, profile + '-original-work-private.json');
    await download.saveAs(target);
    const bytes = await readFile(target);
    assert(bytes.includes(Buffer.from(original.id)));
    assert(bytes.includes(Buffer.from('Retained image draft ' + profile)));
    const archive = JSON.parse(bytes);
    assert.equal(hash(Buffer.from(archive.payload)), archive.sha256);
    const originalGraph = JSON.parse(archive.payload).graph;
    for (const node of originalGraph.nodes.filter((n) => n.kind === 'array-buffer')) {
      const decoded = Buffer.from(node.bytes, 'base64');
      assert.equal(decoded.length, node.size);
      assert.equal(hash(decoded), node.sha256);
    }
    assert(
      originalGraph.nodes.some(
        (n) => n.kind === 'array-buffer' && n.sha256 === hash(Buffer.from(input.image, 'base64'))
      )
    );
    assert.deepEqual(await retained(page), before);
    record('original_work_download_preserves_original_command_and_binary_draft');
    await context.setOffline(true);
    await expect(
      page.getByText('You are offline. Reconnect to check server results or download a saved Family export.', {
        exact: true,
      })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Check result', exact: true })).toBeDisabled();
    const offlineDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download original work', exact: true }).click();
    const offlineFile = await offlineDownload;
    await offlineFile.saveAs(path.join(out, profile + '-offline-original-private.json'));
    const offlineArchive = JSON.parse(
      await readFile(path.join(out, profile + '-offline-original-private.json'), 'utf8')
    );
    assert.equal(hash(Buffer.from(offlineArchive.payload)), offlineArchive.sha256);
    assert(offlineArchive.payload.includes(original.id));
    assert.deepEqual(await retained(page), before);
    record('actual_browser_offline_keeps_local_archive_and_disables_remote_checks');
    await context.setOffline(false);
    await expect(page.getByRole('button', { name: 'Check result', exact: true })).toBeEnabled();
    await control('return343');
    await page.getByRole('button', { name: 'Refresh recovery', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Check result', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Check result', exact: true }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    assert.deepEqual(await retained(page), before);
    record('permission_return343_denies_result_and_keeps_exact_originals');
    await control('admit345');
    await page.getByRole('button', { name: 'Refresh recovery', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Check result', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Check result', exact: true }).click();
    await expect(
      page.getByText('Result confirmed. Your original request is still retained.', { exact: true })
    ).toBeVisible();
    assert.deepEqual(await retained(page), before);
    record('exact_readmission_restores_only_explicit_read');
    await control('export');
    await page.getByRole('button', { name: 'Refresh recovery', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Download saved export', exact: true })).toBeEnabled();
    const exported = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download saved export', exact: true }).click();
    const exportFile = await exported;
    const exportTarget = path.join(out, profile + '-export25-private.json');
    await exportFile.saveAs(exportTarget);
    const doc = JSON.parse(await readFile(exportTarget, 'utf8'));
    assert.equal(doc.schema_version, 25);
    assert.equal(doc.family_id, c.family);
    assert.equal(doc.requester_person_id, actor.person);
    assert(doc.tables.trip_header_operations_v1.length > 0);
    assert.deepEqual(await retained(page), before);
    record('actual_Edge_signed_Storage_export25_download_passes_strict_reader');
    const signerCalls = calls.filter(
      (call) => call.profile === profile && call.path === '/functions/v1/get-family-export-download'
    ).length;
    await control('demote');
    await page.getByRole('button', { name: 'Download saved export', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Recovery access changed');
    await expect(page.getByRole('button', { name: 'Download original work', exact: true })).toBeEnabled();
    assert.equal(
      calls.filter((call) => call.profile === profile && call.path === '/functions/v1/get-family-export-download')
        .length,
      signerCalls
    );
    assert.deepEqual(await retained(page), before);
    record('stale_visible_export_button_reauthorizes_and_refuses_before_signer');
    await page.getByRole('button', { name: 'Refresh recovery', exact: true }).click();
    await expect(page.getByText('Your current access does not allow Family exports.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download saved export', exact: true })).toHaveCount(0);
    assert.deepEqual(await retained(page), before);
    record('lost_real_manager_role_removes_saved_exports_without_losing_originals');
    await control('restore');
    await page.getByRole('button', { name: 'Refresh recovery', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Download saved export', exact: true })).toBeEnabled();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.screenshot({ path: path.join(out, profile + '-recovery.png'), animations: 'disabled' });
    record('responsive_layout_without_horizontal_overflow');
    assert.equal((await control('facts')).header_operations, facts.header_operations);
    record('recovery_added_no_header_effect_or_new_export_request');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await until(async () => !(await session(page))?.access_token);
    await expect(page.getByRole('heading', { name: 'Recovery mode', exact: true })).toHaveCount(0);
    record('real_signout_clears_private_view_and_session');
    await page.goto(input.site + '/login');
    await page.locator('input[type=email]').fill(actor.email);
    await page.locator('input[type=password]').fill(actor.password);
    await page.locator('button[type=submit]:visible').click();
    await page.locator('input[autocomplete=one-time-code]').waitFor();
    await expect(page.getByRole('heading', { name: 'Recovery mode', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Download original work', exact: true })).toHaveCount(0);
    record('AAL1_password_step_never_mounts_private_recovery');
    await page.locator('input[autocomplete=one-time-code]').fill(totp(actor.secret));
    await page.locator('button[type=submit]:visible').click();
    await page.waitForURL('**/dashboard');
    await expect(page.getByRole('heading', { name: 'Recovery mode', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Check result', exact: true })).toBeEnabled();
    assert.deepEqual(await retained(page), before);
    await page.getByRole('button', { name: 'Check result', exact: true }).click();
    await expect(
      page.getByText('Result confirmed. Your original request is still retained.', { exact: true })
    ).toBeVisible();
    record('cold_recovery_password_TOTP_and_successor_session_reopen_same_originals');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await until(async () => !(await session(page))?.access_token);
    await login(page, input.site, input.actors[profile].foreign);
    await expect(page.getByRole('heading', { name: 'Recovery mode', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download original work', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Check result', exact: true })).toHaveCount(0);
    await expect(page.getByText('Retained image draft ' + profile, { exact: true })).toHaveCount(0);
    record('different_Family_account_never_discovers_previous_owners_originals');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await until(async () => !(await session(page))?.access_token);
    await login(page, input.site, input.actors[profile].child);
    await expect(page.getByRole('heading', { name: 'Recovery mode', exact: true })).toBeVisible();
    await expect(page.getByText('Your current access does not allow Family exports.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Download saved export', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Check result', exact: true })).toHaveCount(0);
    record('actual_child_role_cannot_discover_owner_work_or_download_manager_export');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await until(async () => !(await session(page))?.access_token);
    await context.close();
  }
  assert.deepEqual(routing, []);
  assert.deepEqual(errors, []);
  await write('browser-proof.json', {
    complete: true,
    checks,
    calls,
    blocked,
    errors,
    routing,
    execution_ready: false,
    hosted_calls: false,
    artifact_bindings: Object.fromEntries(
      Object.entries(input.builds).map(([k, v]) => [
        k,
        { source_commit: v.source_commit, manifest_sha256: v.manifest_sha256 },
      ])
    ),
  });
} catch (e) {
  await write('browser-failure-private.json', {
    message: String(e),
    stack: e.stack,
    profile,
    mode,
    checks,
    calls,
    blocked,
    errors,
    routing,
  });
  if (page) await page.screenshot({ path: path.join(out, 'failure.png'), animations: 'disabled' }).catch(() => {});
  throw e;
} finally {
  if (browser) await browser.close();
  if (owner) await owner.close();
}

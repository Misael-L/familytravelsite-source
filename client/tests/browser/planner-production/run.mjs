import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { precompress } from '../../../scripts/lib/precompress.mjs';
import { frozenProduction } from '../planner-compatibility/frozenProduction.mjs';
import { expectedLogoutRead } from '../planner-compatibility/logoutReadAudit.mjs';
import { primaryProxy } from '../planner-worker/primaryProxy.mjs';
const root = fileURLToPath(new URL('../../../..', import.meta.url)),
  input = process.argv[2];
assert.match(input ?? '', /^\/private\/tmp\/family-planner-worker-production-browser-[^/]+\/browser-fixture-private\.json$/);
assert.equal(await realpath(input), input);
const owned = await stat(input);
assert.equal(owned.uid, process.getuid());
assert.equal(owned.mode & 0o077, 0);
const f = JSON.parse(await readFile(input, 'utf8')),
  output = path.dirname(input);
assert.equal(f.format, 'family-planner-production-browser-fixture.v1');
assert.equal(f.schema, 210);
assert.match(f.nonce, /^[a-f0-9]{32}$/);
const hash = (v) => createHash('sha256').update(v).digest('hex');
const prior = await frozenProduction(f.prior_root, f.logical_api);
const qualifiedRoot = path.dirname(f.candidate_root),
  qualified = JSON.parse(await readFile(path.join(qualifiedRoot, 'browser-proof.json'), 'utf8'));
const accepted = JSON.parse(
  await readFile(path.join(root, 'docs/family-integration/evidence/trek-521/b02d3c-planner-worker.json'), 'utf8')
);
assert.equal(hash(await readFile(path.join(qualifiedRoot, 'browser-proof.json'))), accepted.browser_proof_sha256);
assert.equal(qualified.passed, 22);
assert.equal(qualified.failed, 0);
assert.equal(qualified.hosted_mutations, 0);
const referenceCandidate = await realpath(f.candidate_root);
assert.equal(referenceCandidate, f.candidate_root);
const referenceReceipt = JSON.parse(await readFile(path.join(referenceCandidate, 'family-public-config.json'), 'utf8'));
assert.equal(referenceReceipt.sourceCommit, qualified.source_commit);
assert.equal(referenceReceipt.writerProfile, 'primary-complete-planner-candidate-v1');
for (const [name, sha] of Object.entries(qualified.compiled_artifacts_sha256))
  assert.equal(hash(await readFile(path.join(referenceCandidate, name))), sha, name);
const changedRuntime = [
  'client/corePrimaryProfiles.json',
  'client/src/integrations/family/corePrimaryProfile.ts',
  'client/src/integrations/family/completePlannerProfile.ts',
  'client/publicClientConfig.mjs',
];
const sources = { ...qualified.source_sha256 };
for (const file of [
  ...changedRuntime,
  'client/src/integrations/family/completePlannerProduction.test.ts',
  'client/scripts/lib/precompress.mjs',
  'client/tests/browser/planner-production/run.mjs',
  'supabase/tests/planner_production_browser.py',
])
  sources[file] = hash(await readFile(path.join(root, file)));
for (const [name, sha] of Object.entries(sources)) assert.equal(hash(await readFile(path.join(root, name))), sha, name);
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
const client = path.join(root, 'client'),
  buildRequire = createRequire(path.join(client, 'package.json'));
const { build } = await import(buildRequire.resolve('vite'));
await writeFile(
  path.join(output, '.env.production'),
  'VITE_DATA_PLANE=supabase\nVITE_SUPABASE_URL=' +
    f.logical_api +
    '\nVITE_SUPABASE_ANON_KEY=' +
    prior.publicKey +
    '\nVITE_FAMILY_CORE_WRITER_PROFILE=primary-complete-planner-production-v1\n',
  { mode: 0o600 }
);
for (const key of Object.keys(process.env)) if (key.startsWith('VITE_')) delete process.env[key];
Object.assign(process.env, {
  FAMILY_SOURCE_COMMIT: sourceCommit,
  FAMILY_RELEASE_BUILD: '1',
  FAMILY_MAP_DISTRIBUTION: 'maplibre-only-v1',
  APP_VERSION: 'family-2026.11.30.1-rc.1',
});
const candidate = path.join(output, 'candidate-dist');
process.chdir(client);
await build({
  configFile: path.join(client, 'vite.config.js'),
  root: client,
  envDir: output,
  mode: 'production',
  build: { outDir: candidate, emptyOutDir: false },
});
const compressed = precompress(path.join(candidate, 'assets'));
assert.ok(compressed.files > 0);
const receipt = JSON.parse(await readFile(path.join(candidate, 'family-public-config.json'), 'utf8'));
assert.equal(receipt.sourceCommit, sourceCommit);
assert.equal(receipt.writerProfile, 'primary-complete-planner-production-v1');
const compiled = {};
for (const name of await readdir(candidate, { recursive: true }))
  if (name.endsWith('.js')) compiled[name] = hash(await readFile(path.join(candidate, name)));
const styles = await Promise.all(
  (await readdir(candidate, { recursive: true }))
    .filter((name) => name.endsWith('.css'))
    .map((name) => readFile(path.join(candidate, name), 'utf8'))
);
assert.ok(
  styles.some((css) => css.includes('.md\\:hidden')),
  'The normal client build must include responsive utilities'
);

const descriptor = async (dir) => JSON.parse(await readFile(path.join(dir, 'family-build.json'), 'utf8'));
const oldBuild = await descriptor(prior.dist),
  newBuild = await descriptor(candidate);
assert.notEqual(oldBuild.version, newBuild.version);
assert.notEqual(oldBuild.entry.path, newBuild.entry.path);
const inventory = async (dir) => {
  const result = {};
  for (const name of (await readdir(dir, { recursive: true })).sort()) {
    const file = path.join(dir, name);
    assert.equal(await realpath(file), file);
    if ((await stat(file)).isFile()) result[name] = hash(await readFile(file));
  }
  return result;
};
const artifacts = { prior: await inventory(prior.dist), candidate: await inventory(candidate) };
const require = createRequire(path.join(root, 'client/package.json')),
  { chromium, expect } = require('@playwright/test');
const otp = (secret) => {
  let bits = '';
  for (const c of secret.toUpperCase().replace(/=+$/, ''))
    bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((v) => parseInt(v, 2))),
    counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const v = createHmac('sha1', key).update(counter).digest(),
    o = v.at(-1) & 15;
  return String((v.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0');
};
const cases = [],
  errors = [],
  requests = [];
let proxy, browser;
const record = (profile, label) => {
  cases.push({ profile, label, passed: true });
  process.stdout.write(profile + ': ' + label + '\n');
};
const work = (page) =>
  page.evaluate(async () => {
    const result = [];
    for (const { name } of await globalThis.indexedDB.databases()) {
      if (!name?.startsWith('trek-offline-f1-')) continue;
      const db = await new Promise((resolve, reject) => {
        const q = globalThis.indexedDB.open(name);
        q.onsuccess = () => resolve(q.result);
        q.onerror = () => reject(q.error);
      });
      try {
        const read = (table, key) =>
          new Promise((resolve, reject) => {
            const q =
              key === undefined
                ? db.transaction(table, 'readonly').objectStore(table).getAll()
                : db.transaction(table, 'readonly').objectStore(table).get(key);
            q.onsuccess = () => resolve(q.result);
            q.onerror = () => reject(q.error);
          });
        result.push({ name, rows: await read('mutationQueue'), journal: await read('syncMeta', -4) });
      } finally {
        db.close();
      }
    }
    return result;
  });
const rows = async (page) => (await work(page)).flatMap((x) => x.rows);
const cacheAudit = (page) =>
  page.evaluate(async () => {
    const values = [];
    for (const name of await globalThis.caches.keys()) {
      const c = await globalThis.caches.open(name);
      for (const r of await c.keys()) {
        const u = new URL(r.url);
        values.push({
          cache: name,
          origin: u.origin,
          path: u.pathname,
          authorized: r.headers.has('authorization'),
          ...(u.pathname === '/index.html' ? { html: await (await c.match(r)).text() } : {}),
        });
      }
    }
    return values;
  });
try {
  proxy = await primaryProxy({
    site: f.logical_site,
    api: f.logical_api,
    localApi: f.api,
    publicKey: prior.publicKey,
    gatewayKey: f.anonymous_gateway_jwt,
    directory: prior.dist,
    directories: [prior.dist, candidate],
    stage: output,
  });
  browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    proxy: { server: proxy.url, bypass: '<-loopback>' },
    args: ['--ignore-certificate-errors'],
  });
  for (const profile of ['desktop', 'phone']) {
    proxy.setPhase(profile, 'initial');
    proxy.switchDirectory(prior.dist);
    proxy.failPrecache(null);
    const context = await browser.newContext({
      serviceWorkers: 'allow',
      viewport: profile === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      isMobile: profile === 'phone',
      hasTouch: profile === 'phone',
      locale: 'en-US',
    });
    context.setDefaultTimeout(30000);
    context.setDefaultNavigationTimeout(45000);
    context.on('request', (r) =>
      requests.push({
        profile,
        worker: !!r.serviceWorker(),
        origin: new URL(r.url()).origin,
        path: new URL(r.url()).pathname,
        method: r.method(),
      })
    );
    const page = await context.newPage(),
      actor = f.actors[profile];
    page.on('pageerror', (e) => errors.push({ profile, message: e.message }));
    const trip = () => page.goto(f.logical_site + '/trips/' + actor.config.trip_id);
    const currentShell = async (build) => {
      await expect
        .poll(
          () =>
            page
              .evaluate(async (expected) => {
                const reg = await globalThis.navigator.serviceWorker.getRegistration(),
                  controller = globalThis.navigator.serviceWorker.controller;
                const scripts = [...globalThis.document.querySelectorAll('script[type=module][src]')].map(
                  (x) => new URL(x.src).pathname
                );
                if (
                  !controller ||
                  reg?.active !== controller ||
                  reg.active.state !== 'activated' ||
                  reg.installing ||
                  reg.waiting ||
                  !scripts.includes(expected)
                )
                  return false;
                for (const name of await globalThis.caches.keys()) {
                  const cache = await globalThis.caches.open(name);
                  for (const request of await cache.keys()) {
                    if (new URL(request.url).pathname !== '/index.html') continue;
                    const cached = await cache.match(request);
                    if (cached && (await cached.text()).includes(expected)) return true;
                  }
                }
                return false;
              }, build.entry.path)
              .catch((error) => {
                if (/Execution context was destroyed|Cannot find context with specified id/.test(error.message))
                  return false;
                throw error;
              }),
          { timeout: 120000 }
        )
        .toBe(true);
    };
    const canonical = async () => {
      const token = proxy.tokenFor(profile);
      assert.ok(token, 'No successful actual AAL2 private request was observed');
      const body = Buffer.from(JSON.stringify({ p_trip_id: actor.config.trip_id }));
      const selected = new URL('/rest/v1/rpc/get_family_complete_planner_view_v1', f.api);
      assert.equal(selected.hostname, '127.0.0.1');
      assert.equal(selected.origin, f.api);
      const response = await new Promise((resolve, reject) => {
        const request = http.request(
          selected,
          {
            method: 'POST',
            headers: {
              apikey: f.anonymous_gateway_jwt,
              authorization: 'Bearer ' + token,
              'content-type': 'application/json',
              'content-length': body.length,
            },
          },
          (res) => {
            const chunks = [];
            let length = 0;
            res.on('data', (chunk) => {
              length += chunk.length;
              if (length > 1024 * 1024) {
                res.destroy();
                reject(Error('Owned canonical response too large'));
              } else chunks.push(chunk);
            });
            res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }));
            res.on('error', reject);
          }
        );
        request.on('error', reject);
        request.end(body);
      });
      if (response.status !== 200)
        await writeFile(path.join(output, profile + '-canonical-refusal-private.json'), JSON.stringify(response), {
          mode: 0o600,
        });
      assert.equal(response.status, 200, 'Owned read-only canonical verification failed');
      return JSON.parse(response.body);
    };
    const writeCount = () =>
      proxy.events.filter(
        (x) =>
          x.origin === f.logical_api &&
          x.method === 'POST' &&
          /^\/(?:rest\/v1\/rpc)\/(?:save|change|create|review|convert)_family_/.test(x.path)
      ).length;
    const openTransport = async () => {
      await page.getByRole('button', { name: 'Transports', exact: true }).click();
      await page.getByText('Normalized native flight', { exact: true }).first().click();
      await page
        .getByRole('dialog', { name: 'Normalized native flight', exact: true })
        .getByRole('button', { name: 'Edit', exact: true })
        .click();
    };
    const openStay = async () => {
      await page.getByRole('button', { name: 'Lodgings · Trash · Family review', exact: true }).click();
      await page
        .getByRole('region', { name: 'Active lodgings', exact: true })
        .getByRole('article')
        .filter({ hasText: 'Day 1 – Day 3' })
        .getByRole('button', { name: 'Edit Synthetic lodging', exact: true })
        .click();
    };
    const observeRelease = () =>
      page.evaluate(() => {
        globalThis.dispatchEvent(new globalThis.Event('focus'));
        globalThis.document.dispatchEvent(new globalThis.Event('visibilitychange'));
      });
    const offerReload = async () => {
      await observeRelease();
      await expect(page.getByRole('button', { name: 'Reload page', exact: true })).toBeVisible({ timeout: 45000 });
    };
    try {
      await page.goto(f.logical_site + '/login');
      await currentShell(oldBuild);
      await page.locator('input[type=email]').fill(actor.email);
      await page.locator('input[type=password]').fill(actor.password);
      await page.getByRole('button', { name: 'Sign In', exact: true }).click();
      const factor = page.locator('input[autocomplete=one-time-code]');
      await expect(factor).toBeVisible();
      await factor.fill(otp(actor.secret));
      await page.locator('button[type=submit]').click();
      await expect(factor).toHaveCount(0, { timeout: 30000 });
      await trip();
      await expect(page.getByRole('button', { name: 'Plan', exact: true }).first()).toBeVisible({ timeout: 45000 });
      record(
        profile,
        'real production worker controls password/MFA and the ordinary Trip at the exact reviewed HTTPS origin'
      );
      proxy.setPhase(profile, 'initial-upgrade');
      proxy.switchDirectory(candidate);
      await offerReload();
      await page.getByRole('button', { name: 'Reload page', exact: true }).click();
      await currentShell(newBuild);
      await expect(page.getByRole('button', { name: 'Lodgings · Trash · Family review', exact: true })).toBeVisible({
        timeout: 45000,
      });
      record(profile, 'actual release notice and generated-worker takeover load the complete candidate App');
      await openTransport();
      await page.getByLabel('Booking notes', { exact: true }).fill('Worker retained transport note');
      proxy.apiFault('/rest/v1/rpc/save_family_transport_document_v1', 'blocked-before-dispatch');
      await page.getByRole('button', { name: 'Save transport', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Retry original transport save', exact: true })).toBeEnabled();
      const retained = await work(page),
        sent = writeCount();
      assert.equal((await rows(page)).length, 1);
      assert.equal((await rows(page))[0].schemaVersion, 4);
      await page
        .getByRole('dialog')
        .filter({ has: page.getByLabel('Booking notes', { exact: true }) })
        .getByRole('button', { name: 'Cancel', exact: true })
        .click();
      await expect(page.getByLabel('Booking notes', { exact: true })).toHaveCount(0);
      assert.deepEqual(await work(page), retained);
      await page.reload();
      await currentShell(newBuild);
      await expect(page.getByRole('button', { name: 'Retry original booking save', exact: true })).toBeVisible({
        timeout: 45000,
      });
      assert.deepEqual(await work(page), retained);
      record(
        profile,
        'actual worker-controlled native form retains the unchanged original after an unreceived transport save'
      );
      proxy.setPhase(profile, 'failed-rollback');
      proxy.switchDirectory(prior.dist);
      proxy.failPrecache(oldBuild.entry.path);
      await offerReload();
      const faults = proxy.faults.length;
      await page.getByRole('button', { name: 'Reload page', exact: true }).click();
      await expect.poll(() => proxy.faults.length, { timeout: 30000 }).toBeGreaterThan(faults);
      await expect(page.getByRole('button', { name: 'Retry original booking save', exact: true })).toBeVisible({
        timeout: 45000,
      });
      await currentShell(newBuild);
      assert.deepEqual(await work(page), retained);
      assert.equal(writeCount(), sent);
      record(
        profile,
        'a genuine failed precache leaves the candidate shell usable and the exact transport original protected'
      );
      proxy.setPhase(profile, 'rollback');
      proxy.failPrecache(null);
      await page.reload();
      await currentShell(oldBuild);
      await expect(page.getByRole('button', { name: 'Export retained work', exact: true })).toBeVisible({
        timeout: 45000,
      });
      assert.deepEqual(await work(page), retained);
      assert.equal(writeCount(), sent);
      record(
        profile,
        'a subsequent launch completes real rollback to frozen production without interpreting or replaying newer work'
      );
      proxy.setPhase(profile, 'offline');
      proxy.setOffline(true);
      await context.setOffline(true);
      await page.reload();
      await expect.poll(() => page.evaluate(() => globalThis.document.readyState), { timeout: 30000 }).toBe('complete');
      assert.deepEqual(await work(page), retained);
      record(
        profile,
        'offline deep-link boot uses the installed shell and preserves complete pending work without claiming complete offline planning'
      );
      proxy.setPhase(profile, 'returning-candidate');
      proxy.switchDirectory(candidate);
      proxy.setOffline(false);
      await context.setOffline(false);
      await page.reload();
      await currentShell(newBuild);
      await expect(page.getByRole('button', { name: 'Retry original booking save', exact: true })).toBeEnabled({
        timeout: 45000,
      });
      await page.getByRole('button', { name: 'Retry original booking save', exact: true }).click();
      await expect.poll(async () => (await rows(page)).length, { timeout: 30000 }).toBe(0);
      let packet = await canonical();
      await expect(page.getByRole('button', { name: 'Transports', exact: true })).toBeVisible({ timeout: 45000 });
      assert.equal(
        packet.transport.booking_view.bookings.find((x) => x.record.id === actor.config.normalized_id).record.notes,
        'Worker retained transport note'
      );
      assert.equal(writeCount(), sent + 1);
      record(
        profile,
        'restored network and candidate worker resume the same original exactly once and publish canonical transport'
      );
      await expect(page.getByRole('button', { name: 'Lodgings · Trash · Family review', exact: true })).toBeVisible();
      await openStay();
      await page.getByLabel('Stay notes', { exact: true }).fill('Worker retained lodging note');
      proxy.apiFault('/rest/v1/rpc/change_family_stay_v1', 'blocked-before-dispatch');
      await page.getByRole('button', { name: 'Save lodging', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Retry original lodging save', exact: true })).toBeEnabled();
      const lodging = await work(page),
        beforeStay = writeCount();
      assert.equal((await rows(page))[0].schemaVersion, 6);
      await page
        .getByRole('dialog', { name: 'Lodgings', exact: true })
        .getByRole('button', { name: 'Close', exact: true })
        .click();
      await expect(page.getByLabel('Stay notes', { exact: true })).toHaveCount(0);
      assert.deepEqual(await work(page), lodging);
      proxy.setPhase(profile, 'lodging-rollback');
      proxy.switchDirectory(prior.dist);
      await offerReload();
      await page.getByRole('button', { name: 'Reload page', exact: true }).click();
      await currentShell(oldBuild);
      await expect(page.getByRole('button', { name: 'Export retained work', exact: true })).toBeVisible({
        timeout: 45000,
      });
      assert.deepEqual(await work(page), lodging);
      assert.equal(writeCount(), beforeStay);
      record(
        profile,
        'real production-worker rollback preserves the complete lodging original and newer terminal journals'
      );
      proxy.setPhase(profile, 'lodging-upgrade');
      proxy.switchDirectory(candidate);
      await page.reload();
      await currentShell(newBuild);
      await page.getByRole('button', { name: 'Retry original stay save', exact: true }).click();
      await expect.poll(async () => (await rows(page)).length, { timeout: 30000 }).toBe(0);
      packet = await canonical();
      await expect(page.getByRole('button', { name: 'Transports', exact: true })).toBeVisible({ timeout: 45000 });
      assert.equal(
        packet.lodgings.stays.find((x) => x.calendar.stay_id === actor.config.stay_id).fields.notes,
        'Worker retained lodging note'
      );
      assert.equal(writeCount(), beforeStay + 1);
      record(profile, 'candidate-worker upgrade settles lodging once and keeps the same canonical stay');
      const cached = await cacheAudit(page);
      assert.ok(cached.length > 0);
      assert.ok(
        cached.every(
          (x) => !x.authorized && !/^\/(api|auth|rest|storage)\//.test(x.path) && x.origin === f.logical_site
        )
      );
      record(
        profile,
        'actual shared Cache Storage holds public same-origin shell assets and no authenticated API/storage responses'
      );
      proxy.setPhase(profile, 'signout');
      await page.evaluate(async () => {
        const r = await globalThis.fetch('/api/auth/logout', { method: 'POST' });
        if (!r.ok) throw Error('Actual global logout failed');
      });
      await expect(page.locator('input[type=email]')).toBeVisible({ timeout: 30000 });
      await page.reload();
      await expect(page.locator('input[type=email]')).toBeVisible({ timeout: 30000 });
      await expect(page.getByText('Worker retained lodging note', { exact: true })).toHaveCount(0);
      record(profile, 'actual sign-out and worker-controlled cold reload cannot resurrect private Trip publication');
    } catch (e) {
      await writeFile(
        path.join(output, profile + '-failure-private.json'),
        JSON.stringify({
          body: await page
            .locator('body')
            .innerText()
            .catch(() => null),
          work: await work(page).catch(() => null),
          events: proxy.events.filter((x) => x.profile === profile).slice(-35),
          faults: proxy.faults,
          errors,
        }),
        { mode: 0o600 }
      );
      await page.screenshot({ path: path.join(output, profile + '-failure.png'), fullPage: true }).catch(() => {});
      throw e;
    } finally {
      proxy.setOffline(false);
      await context.close();
    }
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(proxy.errors, []);
  const failures = proxy.events.filter((x) => x.origin === f.logical_api && x.status >= 400);
  assert.deepEqual(
    failures.filter((x) => !expectedLogoutRead(x, proxy.logoutEvents)),
    []
  );
  assert.ok(requests.some((x) => x.worker));
  assert.ok(
    proxy.events
      .filter((x) => x.kind === 'connect' && !x.denied)
      .every((x) => [new URL(f.logical_site).host + ':443', new URL(f.logical_api).host + ':443'].includes(x.authority))
  );
  for (const [name, sha] of Object.entries(sources))
    assert.equal(hash(await readFile(path.join(root, name))), sha, name);
  assert.deepEqual(await inventory(prior.dist), artifacts.prior);
  assert.deepEqual(await inventory(candidate), artifacts.candidate);
  assert.deepEqual((await frozenProduction(f.prior_root, f.logical_api)).proof, prior.proof);
  await writeFile(
    path.join(output, 'browser-proof.json'),
    JSON.stringify(
      {
        format: 'family-planner-production-browser-proof.v1',
        passed: cases.length,
        failed: 0,
        skipped: 0,
        cases,
        source_commit: sourceCommit,
        qualified_candidate_source_commit: receipt.sourceCommit,
        baseline_candidate_source_commit: referenceReceipt.sourceCommit,
        changed_runtime_inputs: changedRuntime,
        frozen_prior_notice_layer_limit: true,
        real_Auth_PostgREST: true,
        real_IndexedDB: true,
        real_Web_Locks: true,
        full_main_App: true,
        real_service_workers: true,
        default_App_qualified: false,
        production_profile_qualified: true,
        production_writer_profile: receipt.writerProfile,
        family_release_build: true,
        precompressed_files: compressed.files,
        hosted_acceptance: false,
        source_sha256: sources,
        application_inputs_sha256: hash(JSON.stringify(sources)),
        compiled_artifacts_sha256: compiled,
        artifact_manifests: artifacts,
        frozen_production: prior.proof,
        public_config_receipt: receipt,
        worker_requests: requests.filter((x) => x.worker).length,
        actual_API_write_requests: proxy.events.filter(
          (x) =>
            x.origin === f.logical_api &&
            x.method === 'POST' &&
            /^\/(?:rest\/v1\/rpc)\/(?:save|change|create|review|convert)_family_/.test(x.path)
        ),
        faults: proxy.faults,
        expected_API_refusals: failures,
        uncaught_errors: errors,
        unexpected_origins: proxy.errors,
        hosted_mutations: 0,
      },
      null,
      2
    ) + '\n'
  );
  process.stdout.write(JSON.stringify({ passed: cases.length, failed: 0, skipped: 0, hosted_mutations: 0 }) + '\n');
} finally {
  if (browser) await browser.close();
  if (proxy) await proxy.close();
}

// Actual Workbox workers over the existing nonce-owned HTTPS proxy; no page-response interception.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { production210 } from '../booking-compatibility/production210.mjs';
import { lifecycleJournal, lifecycleRow } from '../booking-lifecycle-compatibility/seed.mjs';
import { primaryProxy } from '../planner-worker/primaryProxy.mjs';
const root = fileURLToPath(new URL('../../../..', import.meta.url)),
  input = process.argv[2];
assert.match(
  input ?? '',
  /^\/private\/tmp\/family-planner-worker-booking-lifecycle-[^/]+\/browser-fixture-private\.json$/
);
assert.equal(await realpath(input), input);
assert.equal((await stat(input)).mode & 0o077, 0);
const f = JSON.parse(await readFile(input, 'utf8')),
  output = path.dirname(input);
assert.equal(f.format, 'family-planner-worker-booking-lifecycle-input.v1');
assert.equal(f.schema, 233);
assert.match(f.api, /^http:\/\/127\.0\.0\.1:59[89][0-9][0-9]$/);
assert.match(f.control, /^http:\/\/127\.0\.0\.1:[0-9]+$/);
const hash = (v) => createHash('sha256').update(v).digest('hex');
const prior = await production210(f.prior_artifact, f.logical_api),
  candidate = await realpath(f.candidate_root);
assert.equal(candidate, f.candidate_root);
const previous = JSON.parse(
  await readFile('/private/tmp/family-booking-lifecycle-compatibility-20261203-e/browser-proof.json', 'utf8')
);
assert.equal(previous.passed, 96);
assert.equal(previous.failed, 0);
assert.equal(previous.application_inputs_sha256, '730963cac543ff9fe434fd13ae278295a963c6f524edb8d2e52b666957ed180d');
const files = execFileSync(
  'git',
  [
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '-z',
    'client/src',
    'client/public',
    ':(glob)client/*.js',
    ':(glob)client/*.mjs',
    ':(glob)client/*.json',
    'client/index.html',
    'family-backend/src',
    'family-backend/package.json',
    'shared/src',
    'shared/package.json',
    'family-shared/src',
    'family-shared/package.json',
    'package.json',
    'package-lock.json',
  ],
  { cwd: root }
)
  .toString()
  .split('\0')
  .filter(Boolean);
const inputHash = async () => {
  const d = createHash('sha256');
  for (const name of [...new Set(files)].sort()) {
    d.update(name + '\0');
    d.update(await readFile(path.join(root, name)));
  }
  return d.digest('hex');
};
assert.equal(await inputHash(), previous.application_inputs_sha256);
async function inventory(folder) {
  const result = {};
  let bytes = 0;
  for (const name of (await readdir(folder, { recursive: true })).sort()) {
    const file = path.join(folder, name);
    assert.equal(await realpath(file), file);
    if (!(await stat(file)).isFile()) continue;
    const body = await readFile(file);
    bytes += body.length;
    assert.ok(body.length <= 32 * 1024 ** 2 && bytes <= 512 * 1024 ** 2);
    result[name] = hash(body);
    assert.ok(Object.keys(result).length < 10000);
  }
  return result;
}
const artifacts = { prior: await inventory(prior.directory), candidate: await inventory(candidate) };
assert.equal(Object.keys(artifacts.candidate).length, 3484);
assert.equal(
  hash(JSON.stringify(artifacts.candidate) + '\n'),
  '841b780fd987a207b2df6ce2299c6d02105e6a44b206c7d537b935904d228214'
);
const builds = {
  prior: JSON.parse(await readFile(path.join(prior.directory, 'family-build.json'), 'utf8')),
  candidate: JSON.parse(await readFile(path.join(candidate, 'family-build.json'), 'utf8')),
};
assert.equal(builds.candidate.entry.sha256, '211bd7ff2712002b8176968be7679d2c775a919f8a9a78ced19d2422c6e0c733');
assert.notEqual(builds.prior.version, builds.candidate.version);
const require = createRequire(path.join(root, 'client/package.json')),
  { chromium, expect } = require('@playwright/test');
const cases = [],
  errors = [],
  network = [],
  readerRefusals = [];
const record = (profile, label) => {
  assert.ok(!cases.some((x) => x.profile === profile && x.label === label));
  cases.push({ profile, label, passed: true });
  process.stdout.write(profile + ': ' + label + '\n');
};
const otp = (secret) => {
  let bits = '';
  for (const c of secret.toUpperCase().replace(/=+$/, ''))
    bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((v) => parseInt(v, 2))),
    t = Buffer.alloc(8);
  t.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', key).update(t).digest(),
    o = h.at(-1) & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0');
};
const nativeTrip = (user, trip) => {
  let h = 14695981039346656037n;
  for (const c of `${user}:trip:${trip}`) h = BigInt.asUintN(64, (h ^ BigInt(c.charCodeAt(0))) * 1099511628211n);
  return Number(h & ((1n << 53n) - 1n)) || 1;
};
async function work(page) {
  return page.evaluate(async () => {
    const result = [];
    for (const { name } of await indexedDB.databases()) {
      if (!name?.startsWith('trek-offline-f1-')) continue;
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      try {
        const get = (table, key) =>
          new Promise((res, rej) => {
            const r =
              key === undefined
                ? db.transaction(table).objectStore(table).getAll()
                : db.transaction(table).objectStore(table).get(key);
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
          });
        result.push({
          name,
          rows: await get('mutationQueue'),
          journal: await get('syncMeta', -4),
          owner: await get('syncMeta', 0),
        });
      } finally {
        db.close();
      }
    }
    return result.sort((a, b) => a.name.localeCompare(b.name));
  });
}
async function seed(page, row, journal, queued) {
  await page.evaluate(
    async ({ row, journal, queued, actor, source }) => {
      const name = localStorage.getItem('family-native-current.v1');
      if (!name?.startsWith('trek-offline-f1-')) throw Error('Actual App must select its source-owned database first');
      await navigator.locks.request('trek-mutation-flush:' + name, async () => {
        const db = await new Promise((res, rej) => {
          const r = indexedDB.open(name);
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
        try {
          await new Promise((res, rej) => {
            const tx = db.transaction(['mutationQueue', 'syncMeta'], 'readwrite'),
              table = tx.objectStore('syncMeta'),
              r = table.get(0);
            tx.oncomplete = res;
            tx.onerror = () => rej(tx.error);
            tx.onabort = () => rej(tx.error ?? Error('Owner or pre-existing work mismatch'));
            r.onsuccess = () => {
              const o = r.result?.sourceOwner;
              if (
                !o ||
                o.source !== source ||
                o.user_id !== actor.id ||
                o.family_id !== actor.family ||
                o.person_id !== actor.person
              ) {
                tx.abort();
                return;
              }
              const count = tx.objectStore('mutationQueue').count();
              count.onsuccess = () => {
                if (count.result) {
                  tx.abort();
                  return;
                }
                table.put(journal);
                if (queued) tx.objectStore('mutationQueue').put(row);
              };
            };
          });
        } finally {
          db.close();
        }
      });
    },
    { row, journal, queued, actor: f.actors.owner, source: f.logical_api }
  );
}
const shell = async (page, build) => {
  await expect
    .poll(
      () =>
        page
          .evaluate(async (expected) => {
            const r = await navigator.serviceWorker.getRegistration(),
              c = navigator.serviceWorker.controller;
            if (!c || r?.active !== c || c.state !== 'activated' || r.installing || r.waiting) return false;
            if (
              ![...document.querySelectorAll('script[type=module][src]')].some(
                (x) => new URL(x.src).pathname === expected
              )
            )
              return false;
            for (const name of await caches.keys()) {
              const cache = await caches.open(name);
              for (const key of await cache.keys())
                if (
                  new URL(key.url).pathname === '/index.html' &&
                  (await (await cache.match(key)).text()).includes(expected)
                )
                  return true;
            }
            return false;
          }, build.entry.path)
          .catch((e) => {
            if (/Execution context was destroyed|Cannot find context/.test(e.message)) return false;
            throw e;
          }),
      { timeout: 120000 }
    )
    .toBe(true);
};
const cacheAudit = (page) =>
  page.evaluate(async () => {
    const result = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const r of await cache.keys()) {
        const u = new URL(r.url);
        result.push({ cache: name, origin: u.origin, path: u.pathname, authorized: r.headers.has('authorization') });
      }
    }
    return result;
  });
let proxy, browser;
async function localRpc(name, body, token) {
  assert.match(name, /^[a-z0-9_]+$/);
  assert.ok(token);
  const response = await fetch(f.api + '/rest/v1/rpc/' + name, {
    method: 'POST',
    redirect: 'error',
    headers: { apikey: f.anon_key, Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  return { status: response.status, data };
}
async function graph(profile, kind) {
  const r = await fetch(f.control + '/graph', {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + f.control_token, 'content-type': 'application/json' },
    body: JSON.stringify({ profile, kind }),
  });
  assert.equal(r.status, 200);
  return (await r.json()).sha256;
}
async function context(profile, kind, which) {
  proxy.setPhase(profile, kind);
  proxy.switchDirectory(which === 'prior' ? prior.directory : candidate);
  proxy.failPrecache(null);
  const c = await browser.newContext({
    serviceWorkers: 'allow',
    viewport: profile === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    isMobile: profile === 'phone',
    hasTouch: profile === 'phone',
    locale: 'en-US',
  });
  c.setDefaultNavigationTimeout(45000);
  c.setDefaultTimeout(30000);
  c.on('request', (r) =>
    network.push({
      profile,
      kind,
      worker: !!r.serviceWorker(),
      origin: new URL(r.url()).origin,
      path: new URL(r.url()).pathname,
      method: r.method(),
    })
  );
  const p = await c.newPage();
  p.on('pageerror', (e) => errors.push({ profile, kind, message: e.message }));
  return { c, p };
}
async function login(page) {
  const a = f.actors.owner;
  await page.goto(f.logical_site + '/login');
  await page.locator('input[type=email]').fill(a.email);
  await page.locator('input[type=password]').fill(a.password);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  const factor = page.locator('input[autocomplete=one-time-code]');
  await expect(factor).toBeVisible();
  await factor.fill(otp(a.secret));
  await page.locator('button[type=submit]').click();
  await expect(factor).toHaveCount(0);
}
const writes = () =>
  proxy.events.filter(
    (e) =>
      e.origin === f.logical_api &&
      e.method === 'POST' &&
      /^\/rest\/v1\/rpc\/(save|change|create|review|convert)_family_/.test(e.path)
  ).length;
const observe = (page) =>
  page.evaluate(() => {
    globalThis.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
async function reloadNotice(page) {
  await observe(page);
  await expect(page.getByRole('button', { name: 'Reload page', exact: true })).toBeVisible({ timeout: 45000 });
  await page.getByRole('button', { name: 'Reload page', exact: true }).click();
}
async function currentContext(cfg, token) {
  const r = await localRpc(
    'get_family_booking_lifecycle_context_v1',
    { p_trip_id: cfg.trip_id, p_reservation_id: cfg.booking_id },
    token
  );
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.admission, { dispatch: false, native_controls: false });
  return r.data;
}
const command = (cfg, ctx, action) => ({
  format: 'family.booking-lifecycle.v1',
  operation_id: crypto.randomUUID(),
  reservation_id: cfg.booking_id,
  scope: ctx.scope,
  observation: ctx.observation,
  action,
  publication: 'direct',
});
try {
  proxy = await primaryProxy({
    site: f.logical_site,
    api: f.logical_api,
    localApi: f.api,
    publicKey: prior.publicKey,
    gatewayKey: f.anon_key,
    directory: prior.directory,
    directories: [prior.directory, candidate],
    stage: output,
  });
  browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    proxy: { server: proxy.url, bypass: '<-loopback>' },
    args: ['--ignore-certificate-errors'],
  });
  for (const profile of ['desktop', 'phone']) {
    let { c, p } = await context(profile, 'worker', 'prior');
    const cfg = f.configs[profile].worker;
    await p.goto(f.logical_site + '/login');
    await shell(p, builds.prior);
    record(profile, 'old generated worker controls real HTTPS shell and precached index');
    await login(p);
    await p.goto(f.logical_site + '/trips/' + cfg.trip_id);
    await expect(p.getByRole('button', { name: 'Plan', exact: true }).first()).toBeVisible();
    record(profile, 'worker-controlled ordinary App completes real password TOTP and Trip bootstrap');
    proxy.setPhase(profile, 'initial-upgrade');
    proxy.switchDirectory(candidate);
    await reloadNotice(p);
    await shell(p, builds.candidate);
    await expect(p.getByRole('button', { name: 'Plan', exact: true }).first()).toBeVisible();
    record(profile, 'actual release notice reload completes new generated-worker takeover');
    const ctx = await currentContext(cfg, proxy.tokenFor(profile)),
      original = lifecycleRow(command(cfg, ctx, 'trash'), f.logical_api, nativeTrip(f.actors.owner.id, cfg.trip_id)),
      journal = lifecycleJournal(original, 'pending', null);
    journal.familyBookingCreationArchive.booking_lifecycle = [];
    await seed(p, original, journal, true);
    const saved = await work(p),
      sent = writes(),
      beforeGraph = await graph(profile, 'worker');
    await p.reload();
    await shell(p, builds.candidate);
    await expect(p.getByRole('button', { name: 'Export retained work', exact: true }).first()).toBeVisible();
    assert.deepEqual(await work(p), saved);
    assert.equal(writes(), sent);
    record(profile, 'current worker cold boot holds exact schema19 original and v10 journal without replay');
    proxy.setPhase(profile, 'failed-rollback');
    proxy.switchDirectory(prior.directory);
    proxy.failPrecache(builds.prior.entry.path);
    const faults = proxy.faults.length;
    await reloadNotice(p);
    await expect.poll(() => proxy.faults.length, { timeout: 45000 }).toBeGreaterThan(faults);
    await shell(p, builds.candidate);
    assert.deepEqual(await work(p), saved);
    assert.equal(writes(), sent);
    record(profile, 'real failed rollback precache preserves usable current shell and original work');
    proxy.setPhase(profile, 'rollback');
    proxy.failPrecache(null);
    await p.reload();
    await shell(p, builds.prior);
    await expect(p.getByRole('button', { name: 'Export retained work', exact: true }).first()).toBeVisible();
    assert.deepEqual(await work(p), saved);
    assert.equal(writes(), sent);
    record(profile, 'next launch completes real old-worker rollback while retaining opaque lifecycle work');
    proxy.setPhase(profile, 'offline');
    proxy.setOffline(true);
    await c.setOffline(true);
    const response = await p.reload();
    assert.equal(response.fromServiceWorker(), true);
    assert.deepEqual(await work(p), saved);
    record(profile, 'offline deep link is served by the installed worker and preserves original work');
    proxy.setPhase(profile, 'return-current');
    proxy.switchDirectory(candidate);
    proxy.setOffline(false);
    await c.setOffline(false);
    await p.reload();
    await shell(p, builds.candidate);
    await expect(p.getByRole('button', { name: 'Export retained work', exact: true }).first()).toBeVisible();
    assert.deepEqual(await work(p), saved);
    assert.equal(writes(), sent);
    record(profile, 'current worker upgrade after offline rollback preserves exact opaque work without dispatch');
    const audit = await cacheAudit(p);
    assert.ok(audit.length > 0);
    assert.ok(
      audit.every((x) => x.origin === f.logical_site && !x.authorized && !/^\/(api|auth|rest|storage)\//.test(x.path))
    );
    record(profile, 'actual shared Cache Storage contains no authenticated API or private Storage responses');
    await p.evaluate(async () => {
      for (const name of ['api-data', 'user-uploads'])
        await (await caches.open(name)).put('/fixture-private-canary', new Response('Synthetic former private data'));
      await (await caches.open('map-tiles')).put('/fixture-public-canary', new Response('Synthetic public tile'));
    });
    assert.ok((await p.evaluate(() => caches.keys())).includes('api-data'));
    const token = proxy.tokenFor(profile);
    assert.equal(
      (await localRpc('get_family_complete_planner_view_v6', { p_trip_id: cfg.trip_id }, token)).status,
      200
    );
    proxy.setPhase(profile, 'signout');
    await p.evaluate(async () => {
      const r = await fetch('/api/auth/logout', { method: 'POST' });
      if (!r.ok) throw Error('Actual sign-out failed');
    });
    await expect
      .poll(() =>
        p.evaluate(async () => {
          const n = await caches.keys();
          return n.includes('api-data') || n.includes('user-uploads');
        })
      )
      .toBe(false);
    assert.ok(await p.evaluate(async () => !!(await (await caches.open('map-tiles')).match('/fixture-public-canary'))));
    assert.deepEqual(await work(p), saved);
    assert.equal(
      (await localRpc('get_family_complete_planner_view_v6', { p_trip_id: cfg.trip_id }, token)).status,
      403
    );
    assert.equal(await graph(profile, 'worker'), beforeGraph);
    record(
      profile,
      'real global sign-out clears legacy private caches keeps public cache and exact originals and revokes token'
    );
    await p.reload();
    await shell(p, builds.candidate);
    await expect(p.locator('input[type=email]')).toBeVisible();
    await expect(p.getByText('Preserved lifecycle booking', { exact: true })).toHaveCount(0);
    assert.deepEqual(await work(p), saved);
    record(profile, 'worker-controlled signed-out cold boot cannot resurrect private Trip publication');
    await c.close();

    ({ c, p } = await context(profile, 'stale', 'candidate'));
    const stale = f.configs[profile].stale;
    await login(p);
    await p.goto(f.logical_site + '/trips/' + stale.trip_id);
    await shell(p, builds.candidate);
    await expect(p.getByRole('button', { name: 'Plan', exact: true }).first()).toBeVisible();
    record(profile, 'stale-reader case starts from a real current-worker live Trip');
    const liveToken = proxy.tokenFor(profile),
      staleContext = await currentContext(stale, liveToken),
      trash = command(stale, staleContext, 'trash');
    const savedTrash = await localRpc('save_family_booking_lifecycle_v1', { p_command: trash }, liveToken);
    assert.equal(savedTrash.status, 200);
    assert.equal(savedTrash.data.status, 'committed');
    const v7 = await localRpc('get_family_complete_planner_view_v7', { p_trip_id: stale.trip_id }, liveToken);
    assert.equal(v7.status, 200);
    assert.ok(v7.data.lifecycle.find((r) => r.reservation_id === stale.booking_id).trashed_at);
    record(profile, 'actual scoped lifecycle commit puts the same booking in Trash without admitting old App writers');
    for (const version of [1, 6]) {
      const r = await localRpc('get_family_complete_planner_view_v' + version, { p_trip_id: stale.trip_id }, liveToken);
      assert.equal(r.status, 400);
      assert.equal(r.data.code, '0A000');
      readerRefusals.push({ profile, version, code: r.data.code });
    }
    record(profile, 'actual old complete-reader versions refuse instead of relabelling retained booking active');
    const afterTrash = await graph(profile, 'stale'),
      writeBefore = writes();
    await p.reload();
    await shell(p, builds.candidate);
    await expect(p.getByRole('button', { name: /^(Retry|Try again)$/, exact: true }).first()).toBeVisible({
      timeout: 30000,
    });
    await expect(p.getByText('Preserved lifecycle booking', { exact: true })).toHaveCount(0);
    assert.equal(writes(), writeBefore);
    record(profile, 'current worker cold read refusal hides stale booking rather than publishing cached active data');
    await p
      .getByRole('button', { name: /^(Retry|Try again)$/, exact: true })
      .first()
      .click();
    await expect(p.getByRole('button', { name: /^(Retry|Try again)$/, exact: true }).first()).toBeEnabled();
    await expect(p.getByText('Preserved lifecycle booking', { exact: true })).toHaveCount(0);
    assert.equal(await graph(profile, 'stale'), afterTrash);
    record(profile, 'explicit old-reader retry neither resurrects nor mutates the retained booking');
    proxy.setPhase(profile, 'stale-offline');
    proxy.setOffline(true);
    await c.setOffline(true);
    const offlineRefusal = await p.reload();
    assert.ok(offlineRefusal.fromServiceWorker());
    await expect(p.getByText('You appear to be offline', { exact: true })).toBeVisible({ timeout: 30000 });
    await expect(p.getByText('Preserved lifecycle booking', { exact: true })).toHaveCount(0);
    assert.equal(writes(), writeBefore);
    record(profile, 'offline worker boot after observed reader refusal cannot resurrect the cached active booking');
    proxy.setOffline(false);
    await c.setOffline(false);
    await p.reload();
    await shell(p, builds.candidate);
    await expect(p.getByRole('button', { name: /^(Retry|Try again)$/, exact: true }).first()).toBeVisible({
      timeout: 30000,
    });
    proxy.setPhase(profile, 'stale-rollback');
    proxy.switchDirectory(prior.directory);
    await reloadNotice(p);
    await shell(p, builds.prior);
    await expect(p.getByRole('button', { name: /^(Retry|Try again)$/, exact: true }).first()).toBeVisible({
      timeout: 30000,
    });
    await expect(p.getByText('Preserved lifecycle booking', { exact: true })).toHaveCount(0);
    assert.equal(await graph(profile, 'stale'), afterTrash);
    assert.equal(writes(), writeBefore);
    record(profile, 'actual old-worker rollback still refuses published Trash and cannot resurrect the booking');
    proxy.setPhase(profile, 'stale-return');
    proxy.switchDirectory(candidate);
    await p.reload();
    await shell(p, builds.candidate);
    await expect(p.getByRole('button', { name: /^(Retry|Try again)$/, exact: true }).first()).toBeVisible({
      timeout: 30000,
    });
    const restoreContext = await currentContext(stale, liveToken),
      restore = await localRpc(
        'save_family_booking_lifecycle_v1',
        { p_command: command(stale, restoreContext, 'restore') },
        liveToken
      );
    assert.equal(restore.status, 200);
    assert.equal(restore.data.status, 'committed');
    await p
      .getByRole('button', { name: /^(Retry|Try again)$/, exact: true })
      .first()
      .click();
    await expect(p.getByRole('button', { name: 'Plan', exact: true }).first()).toBeVisible();
    const restored = await localRpc('get_family_complete_planner_view_v6', { p_trip_id: stale.trip_id }, liveToken);
    assert.equal(restored.status, 200);
    assert.equal((await currentContext(stale, liveToken)).state.revision, 2);
    assert.equal(writes(), writeBefore);
    record(profile, 'same-ID canonical restore lets an explicit fresh old-format read recover without App mutation');
    await c.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(proxy.errors, []);
  assert.ok(network.some((x) => x.worker));
  assert.ok(
    proxy.events
      .filter((x) => x.kind === 'connect' && !x.denied)
      .every((x) => [new URL(f.logical_site).host + ':443', new URL(f.logical_api).host + ':443'].includes(x.authority))
  );
  assert.equal(await inputHash(), previous.application_inputs_sha256);
  assert.deepEqual(await inventory(candidate), artifacts.candidate);
  assert.deepEqual(await inventory(prior.directory), artifacts.prior);
  const proof = {
    format: 'family-booking-lifecycle-worker-proof.v1',
    passed: cases.length,
    failed: 0,
    skipped: 0,
    cases,
    readerRefusals,
    actual_generated_workers: true,
    actual_Auth_TOTP_PostgREST: true,
    actual_App: true,
    shared_Cache_Storage: true,
    HTTPS_proxy_only_owned_loopback: true,
    App_inputs_sha256: previous.application_inputs_sha256,
    artifact_manifest_sha256: {
      prior: hash(JSON.stringify(artifacts.prior) + '\n'),
      candidate: hash(JSON.stringify(artifacts.candidate) + '\n'),
    },
    actual_worker_network_requests: network.filter((x) => x.worker).length,
    controlled_faults: proxy.faults,
    normal_lifecycle_admission: false,
    hosted_calls: false,
  };
  await writeFile(path.join(output, 'browser-proof.json'), JSON.stringify(proof, null, 2) + '\n');
} catch (error) {
  await writeFile(
    path.join(output, 'browser-failure-private.json'),
    JSON.stringify(
      {
        message: error.message,
        stack: error.stack,
        cases,
        errors,
        proxy_errors: proxy?.errors,
        events: proxy?.events.slice(-30),
        faults: proxy?.faults,
      },
      null,
      2
    )
  );
  if (browser)
    for (const [ci, c] of browser.contexts().entries())
      for (const [pi, p] of c.pages().entries()) {
        await writeFile(path.join(output, `failure-${ci}-${pi}.html`), await p.content()).catch(() => {});
        await p.screenshot({ path: path.join(output, `failure-${ci}-${pi}.png`) }).catch(() => {});
      }
  throw error;
} finally {
  await browser?.close();
  await proxy?.close();
  await writeFile(
    path.join(output, 'proxy-closeout.json'),
    JSON.stringify({ closed: true, ephemeral_TLS_keys_removed: true, system_trust_changed: false }) + '\n'
  );
}

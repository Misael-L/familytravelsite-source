// Actual App/SDK -> disposable GoTrue/PostgREST. No API response is synthesized.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL, URLSearchParams } from 'node:url';
import { releaseSiteProxy } from './site-proxy.mjs';
const { fetch, AbortSignal } = globalThis;

const root = fileURLToPath(new URL('../../..', import.meta.url));
const fixturePath = process.env.FAMILY_RELEASE_PRODUCT_FIXTURE;
assert.match(fixturePath ?? '', /^\/private\/tmp\/family-release-product-[^/]+\/browser-fixture-private\.json$/);
assert.equal(await realpath(fixturePath), fixturePath);
const info = await stat(fixturePath);
assert.equal(info.mode & 0o077, 0, 'Synthetic credentials must remain owner-only');
const f = JSON.parse(await readFile(fixturePath, 'utf8'));
assert.equal(f.format, 'family-release-product-local-v1');
assert.equal(f.schema, 193);
assert.equal(f.api, 'http://127.0.0.1:59721');
assert.match(f.nonce, /^[0-9a-f]{32}$/);
const policy = JSON.parse(await readFile(path.join(root, 'corePrimaryProfiles.json'), 'utf8'));
const digest = (s) => createHash('sha256').update(s).digest('hex');
assert.equal(digest(f.logical_api), policy.originSha256);
assert.equal(digest(f.logical_site), policy.productionSiteSha256);
const require = createRequire(path.join(root, 'package.json'));
const { build } = await import(require.resolve('vite'));
const { chromium, expect } = require('@playwright/test');
process.chdir(root);
const dist = path.join(path.dirname(fixturePath), 'actual-dist');
const inputFiles = execFileSync(
  'git',
  [
    'ls-files',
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
  { cwd: path.dirname(root), encoding: 'utf8' }
)
  .split('\0')
  .filter(Boolean);
const inputHash = createHash('sha256');
for (const name of inputFiles) {
  inputHash.update(name + '\0');
  inputHash.update(await readFile(path.join(root, '..', name)));
}
// Actor passwords and TOTP state are never build inputs.
const binding = {
  source: inputHash.digest('hex'),
  fixture: digest(
    JSON.stringify({
      api: f.api,
      anon_key: f.anon_key,
      logical_api: f.logical_api,
      logical_site: f.logical_site,
      nonce: f.nonce,
      schema: f.schema,
    })
  ),
};
const bindingPath = path.join(path.dirname(fixturePath), 'website-build-binding.json');
if (existsSync(dist))
  assert.deepEqual(
    JSON.parse(await readFile(bindingPath, 'utf8')),
    binding,
    'Rebuild after any application/fixture change'
  );
else {
  for (const workspace of ['@family/shared-compat', '@trek/shared'])
    execFileSync('npm', ['run', 'build', '--workspace=' + workspace], { cwd: path.dirname(root), stdio: 'inherit' });
  await build({
    configFile: path.join(root, 'vite.config.js'),
    root,
    envDir: path.dirname(fixturePath),
    mode: 'production',
    define: {
      'import.meta.env.VITE_DATA_PLANE': JSON.stringify('supabase'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(f.logical_api),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(f.anon_key),
      'import.meta.env.VITE_FAMILY_CORE_WRITER_PROFILE': JSON.stringify(policy.production),
      'import.meta.env.VITE_MAPBOX_ACCESS_TOKEN': JSON.stringify(''),
    },
    build: { outDir: dist, emptyOutDir: false },
  });
  await writeFile(bindingPath, JSON.stringify(binding) + '\n', { mode: 0o600 });
}
const folder = path.dirname(fixturePath),
  prior = '/private/tmp/family-flexible-website-20261126/web-avatar-fix';
// Exact deployed baseline, including its original generated service worker.
const priorEntry = 'assets/index-Btk94gYK.js';
assert.equal(
  digest(await readFile(path.join(prior, priorEntry))),
  '0188efd766cfbea51c3a92761d9e206c66a7257306e70a5acf5d8d1246f26d65'
);
assert.equal(
  digest(await readFile(path.join(prior, 'sw.js'))),
  '5bd8389b0859999a394ebabcbbfa8d2f4a7968d92003a3d66b39112197e42995'
);
const nextHtml = await readFile(path.join(dist, 'index.html'), 'utf8');
const nextEntry = nextHtml.match(/src="(\/assets\/index-[^"]+)"/)[1];
const proxy = await releaseSiteProxy(f, folder, prior, [prior, dist]);
const mailPath = path.join(folder, 'mail-private.json');
assert.equal(await realpath(mailPath), mailPath);
assert.equal((await stat(mailPath)).mode & 0o077, 0);
const control = JSON.parse(await readFile(mailPath, 'utf8')).control;
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  proxy: { server: proxy.url, bypass: '<-loopback>' },
  args: ['--ignore-certificate-errors-spki-list=' + proxy.spki],
});
const checks = [],
  workerRequests = [];
let complete = false;
const record = (profile, name) => {
  checks.push({ profile, name, passed: true });
  console.log(profile + ': ' + name);
};
async function rawProxy(method, target) {
  return new Promise((resolve, reject) => {
    const request = http.request(proxy.url, { method, path: target }, (response) => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
    });
    request.on('connect', (response, socket) => {
      socket.destroy();
      resolve(response.statusCode);
    });
    request.on('error', reject);
    request.end();
  });
}
async function callback(actor) {
  const mail = await fetch('http://127.0.0.1:59820/messages', {
    headers: { 'x-fixture-control': control },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(mail.status, 200);
  const rows = (await mail.json()).messages.filter((row) => row.to.includes(actor.email));
  assert.equal(rows.length, 1);
  const raw = rows[0].raw
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  const link = [...raw.matchAll(/href="([^"]+)"/g)]
    .map((match) => match[1].replace(/&amp;/g, '&'))
    .find((value) => new URL(value).pathname === '/auth/v1/verify');
  assert.ok(link);
  assert.equal(new URL(link).origin, f.api);
  const response = await fetch(link, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 303);
  const destination = new URL(response.headers.get('location'));
  assert.equal(destination.origin, f.logical_site);
  assert.equal(destination.pathname, '/');
  assert.equal(new URLSearchParams(destination.hash.slice(1)).get('type'), 'invite');
  return destination.toString();
}
async function audit(page) {
  return page.evaluate(async () => {
    const rows = [];
    for (const name of await globalThis.caches.keys()) {
      const cache = await globalThis.caches.open(name);
      const keys = await cache.keys();
      rows.push({
        name,
        keys: keys.map((key) => ({
          path: new globalThis.URL(key.url).pathname,
          authorized: key.headers.has('authorization'),
        })),
      });
    }
    return rows;
  });
}
try {
  assert.equal(await rawProxy('GET', 'http://example.invalid/private'), 403);
  record('transport', 'foreign HTTP cannot leave local proxy');
  assert.equal(await rawProxy('CONNECT', 'example.invalid:443'), 403);
  record('transport', 'foreign TLS cannot leave local proxy');
  for (const profile of ['desktop', 'phone']) {
    proxy.switchDirectory(prior);
    const context = await browser.newContext({
      viewport: profile === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      isMobile: profile === 'phone',
      hasTouch: profile === 'phone',
      serviceWorkers: 'allow',
      locale: 'en-US',
    });
    context.on('request', (request) => {
      if (request.serviceWorker()) workerRequests.push({ profile, path: new URL(request.url()).pathname });
    });
    const page = await context.newPage();
    try {
      await page.goto(f.logical_site + '/login');
      await expect(page.locator('input[type=email]')).toBeVisible({ timeout: 30000 });
      await expect
        .poll(() => page.evaluate(() => !!globalThis.navigator.serviceWorker.controller), { timeout: 90000 })
        .toBe(true);
      assert.ok(
        (await audit(page)).some(
          (row) => row.name.includes('precache') && row.keys.some((key) => key.path === '/index.html')
        )
      );
      record(profile, 'exact prior production service worker installs and controls real website');
      await page.evaluate(async () => {
        for (const name of ['api-data', 'user-uploads'])
          await (
            await globalThis.caches.open(name)
          ).put('/api/family/legacy-private-fixture', new globalThis.Response('Synthetic former-owner data'));
        await (
          await globalThis.caches.open('book-fonts')
        ).put('/public-font-fixture', new globalThis.Response('Synthetic public font'));
        await (
          await globalThis.caches.open('map-tiles')
        ).put('/public-map-fixture', new globalThis.Response('Synthetic public map'));
      });
      assert.ok((await audit(page)).some((row) => row.name === 'api-data'));
      proxy.switchDirectory(dist);
      await page.evaluate(async () => {
        const service = globalThis.navigator.serviceWorker;
        const before = service.controller;
        const registration = await service.getRegistration();
        if (!registration) throw Error('No real worker registration');
        const changed = new Promise((resolve, reject) => {
          const observe = () => {
            if (service.controller !== before) {
              globalThis.clearTimeout(timer);
              service.removeEventListener('controllerchange', observe);
              resolve(true);
            }
          };
          const timer = globalThis.setTimeout(() => {
            service.removeEventListener('controllerchange', observe);
            reject(Error('Generated worker did not claim the existing page'));
          }, 45000);
          service.addEventListener('controllerchange', observe);
        });
        await registration.update();
        await changed;
      });
      await expect
        .poll(
          () =>
            page.evaluate(async (entry) => {
              for (const name of await globalThis.caches.keys())
                if (name.includes('precache')) {
                  const cache = await globalThis.caches.open(name);
                  for (const key of await cache.keys())
                    if (new globalThis.URL(key.url).pathname === '/index.html') {
                      const response = await cache.match(key);
                      if (response && (await response.text()).includes(entry)) return true;
                    }
                }
              return false;
            }, nextEntry),
          { timeout: 90000 }
        )
        .toBe(true);
      await page.reload();
      await expect(page.locator('input[type=email]')).toBeVisible({ timeout: 30000 });
      await expect(page.locator('script[type=module][src^="/assets/index-"]')).toHaveAttribute('src', nextEntry);
      await expect
        .poll(async () => {
          const rows = await audit(page);
          return rows.filter((row) => ['api-data', 'user-uploads'].includes(row.name)).length;
        })
        .toBe(0);
      const preserved = await audit(page);
      assert.ok(
        preserved.some(
          (row) => row.name === 'book-fonts' && row.keys.some((key) => key.path === '/public-font-fixture')
        )
      );
      assert.ok(
        preserved.some((row) => row.name === 'map-tiles' && row.keys.some((key) => key.path === '/public-map-fixture'))
      );
      record(
        profile,
        'actual worker update loads new App and retires former-owner response caches while preserving public caches'
      );
      const actor = f.actors['cached_' + profile],
        destination = await callback(actor);
      await page.goto(destination);
      await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible({ timeout: 30000 });
      assert.equal(new URL(page.url()).pathname, '/reset-password');
      assert.ok(await page.evaluate(() => !!globalThis.navigator.serviceWorker.controller));
      record(profile, 'installed current worker handles root invitation and selects initial-password page');
      const password = 'Synthetic-cached-invite-' + randomBytes(12).toString('hex') + 'A9!';
      await page.locator('input[type=password]').nth(0).fill(password);
      await page.locator('input[type=password]').nth(1).fill(password);
      await page.locator('button[type=submit]').click();
      await expect(page.getByRole('heading', { name: 'Password updated' })).toBeVisible({ timeout: 15000 });
      record(profile, 'first-password update reaches real Auth while generated worker controls page');
      await page.goto(f.logical_site + '/dashboard');
      await expect(page.getByRole('button', { name: 'New Trip', exact: true })).toBeVisible({ timeout: 30000 });
      await page.reload();
      await expect(page.getByRole('button', { name: 'New Trip', exact: true })).toBeVisible({ timeout: 30000 });
      const caches = await audit(page);
      assert.ok(
        caches.every((row) =>
          row.keys.every((key) => !key.authorized && !/^\/(?:api|rest|auth|storage)\//.test(key.path))
        )
      );
      record(profile, 'worker-controlled authenticated reload stores no private API response in shared caches');
      await page.evaluate(async () => {
        for (const name of ['api-data', 'user-uploads'])
          await (
            await globalThis.caches.open(name)
          ).put('/api/family/late-private-fixture', new globalThis.Response('Synthetic late private data'));
      });
      const status = await page.evaluate(
        async () => (await globalThis.fetch('/api/auth/logout', { method: 'POST' })).status
      );
      assert.equal(status, 200);
      await expect
        .poll(async () => (await audit(page)).filter((row) => ['api-data', 'user-uploads'].includes(row.name)).length)
        .toBe(0);
      record(profile, 'actual sign-out retires legacy shared response caches under worker control');
      proxy.setOffline(true);
      await page.goto(f.logical_site + '/reset-password');
      await expect(page.getByRole('heading', { name: 'Invalid reset link' })).toBeVisible({ timeout: 30000 });
      assert.ok(await page.evaluate(() => !!globalThis.navigator.serviceWorker.controller));
      assert.equal(await page.locator('input[type=password]').count(), 0);
      record(profile, 'offline shell after sign-out cannot reuse retired invitation session');
      await page.screenshot({ path: path.join(folder, profile + '-worker-offline.png') });
    } finally {
      proxy.setOffline(false);
      await context.close();
    }
  }
  assert.ok(workerRequests.length > 0);
  complete = true;
} finally {
  await browser.close();
  await proxy.close();
  await writeFile(
    path.join(folder, 'browser-worker-invitation-proof.json'),
    JSON.stringify(
      {
        format: 'family-release-local-generated-worker-invitation-v1',
        complete,
        schema: f.schema,
        checks,
        binding,
        generated_worker_requests: workerRequests.length,
        actual_TLS_transport: true,
        only_generated_certificate_SPki_trusted: true,
        API_responses_fabricated: false,
        public_transport_key_substituted: true,
        transport_counts: {
          site: proxy.events.filter((row) => row.kind === 'site').length,
          API: proxy.events.filter((row) => row.kind === 'api').length,
          denied_connect: proxy.events.filter((row) => row.kind === 'connect' && row.denied).length,
        },
        actual_service_workers_allowed: true,
        tls_test_key_removed: true,
        hosted_changes: 0,
        external_mail: 0,
        full_product_acceptance: false,
      },
      null,
      2
    ) + '\n'
  );
}
console.log(JSON.stringify({ local_generated_worker_checks: checks.length, all_passed: complete }));

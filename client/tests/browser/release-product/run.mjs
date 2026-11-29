// Actual App/SDK -> disposable GoTrue/PostgREST. No API response is synthesized.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
    'client/*.js',
    'client/*.mjs',
    'client/*.json',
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
const mime = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
});
const checks = [],
  statuses = [],
  diagnostics = [];
let complete = false;
const record = (profile, name) => {
  checks.push({ profile, name, passed: true });
  console.log(profile + ': ' + name);
};
function totp(secret) {
  let bits = '';
  for (const c of secret.toUpperCase().replace(/=/g, '')) {
    const v = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);
    assert.ok(v >= 0);
    bits += v.toString(2).padStart(5, '0');
  }
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))),
    counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const d = createHmac('sha1', key).update(counter).digest(),
    offset = d[19] & 15;
  return String((d.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}
try {
  for (const profile of ['desktop', 'phone']) {
    const actor = f.actors[profile],
      phone = profile === 'phone';
    const context = await browser.newContext({
      viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      isMobile: phone,
      hasTouch: phone,
      locale: 'en-US',
      serviceWorkers: 'block',
    });
    let token,
      secret,
      loseCreate = true;
    const receipts = [],
      outside = [];
    // Production origin checks remain unchanged. This transport mapping uses
    // only exact artifact bytes and the fixed loopback API; never hosting.
    await context.route('**/*', async (route) => {
      const req = route.request(),
        u = new URL(req.url());
      if (u.origin === f.logical_site) {
        let file = path.resolve(dist, '.' + decodeURIComponent(u.pathname));
        assert.ok(file.startsWith(dist + '/'));
        if ((!existsSync(file) || !(await stat(file)).isFile()) && req.resourceType() === 'document')
          file = path.join(dist, 'index.html');
        if (!existsSync(file)) {
          diagnostics.push({ profile, missing_artifact: u.pathname });
          return route.abort();
        }
        assert.equal(await realpath(file), file);
        return route.fulfill({ path: file, contentType: mime[path.extname(file)] ?? 'application/octet-stream' });
      }
      if (u.origin !== f.logical_api) {
        outside.push(u.origin);
        return route.abort();
      }
      try {
        const response = await route.fetch({ url: f.api + u.pathname + u.search, maxRedirects: 0, maxRetries: 0 });
        if (u.origin === f.logical_api) {
          statuses.push({ profile, path: u.pathname, method: req.method(), status: response.status() });
          if (u.pathname.startsWith('/auth/v1/')) {
            const data = await response.json().catch(() => null);
            if (data?.access_token) token = data.access_token;
            if (u.pathname === '/auth/v1/factors' && data?.totp?.secret) secret = data.totp.secret;
          }
          if (u.pathname === '/rest/v1/rpc/create_family_trip_proposal_v2' && response.status() === 200) {
            receipts.push({ body: req.postDataJSON(), result: await response.json() });
            if (loseCreate) {
              loseCreate = false;
              return route.abort();
            }
          }
        }
        await route.fulfill({
          response,
          headers: { ...response.headers(), 'access-control-allow-origin': f.logical_site },
        });
      } catch (error) {
        if (!/Target.*closed|disposed|cancelled|ERR_ABORTED/i.test(String(error)))
          diagnostics.push({
            profile,
            path: u.pathname,
            transport_error: digest(String(error)),
            message: String(error).split('\n')[0],
          });
        await route.abort().catch(() => {});
      }
    });
    await context.routeWebSocket('**/*', (ws) => ws.close());
    const page = await context.newPage();
    page.on('pageerror', (e) => diagnostics.push({ profile, error: e.message }));
    const api = async (method, suffix, body) => {
      assert.ok(token);
      assert.ok(suffix.startsWith('/rest/v1/') || suffix.startsWith('/auth/v1/'));
      return context.request.fetch(f.api + suffix, {
        method,
        headers: { apikey: f.anon_key, Authorization: 'Bearer ' + token },
        ...(body === undefined ? {} : { data: body }),
      });
    };
    try {
      await page.goto(f.logical_site + '/login');
      await page.locator('input[type="email"]').fill(actor.email);
      await page.locator('input[type="password"]').fill(actor.password);
      await page.getByRole('button', { name: 'Sign In', exact: true }).click();
      await expect(page).toHaveURL(/\/settings\?mfa=required$/, { timeout: 45000 });
      assert.equal((await api('GET', '/rest/v1/trips?select=id')).status(), 403);
      record(profile, 'password session cannot read trips before real MFA');
      await page.getByRole('button', { name: 'Set up authenticator', exact: true }).click();
      await expect(page.getByPlaceholder('6-digit code')).toBeVisible();
      assert.ok(secret);
      const input = page.getByPlaceholder('6-digit code');
      await input.fill(String((Number(totp(secret)) + 1) % 1000000).padStart(6, '0'));
      await page.getByRole('button', { name: 'Enable 2FA', exact: true }).click();
      await expect
        .poll(
          () => statuses.filter((r) => r.profile === profile && /\/verify$/.test(r.path) && r.status === 422).length
        )
        .toBe(1);
      assert.equal((await api('GET', '/rest/v1/trips?select=id')).status(), 403);
      record(profile, 'incorrect real TOTP remains denied');
      await input.fill(totp(secret));
      await page.getByRole('button', { name: 'Enable 2FA', exact: true }).click();
      await expect(page.getByText('2FA is enabled on your account.', { exact: true })).toBeVisible({ timeout: 20000 });
      const bootstrap = await api('POST', '/rest/v1/rpc/get_my_auth_bootstrap', {});
      const b = await bootstrap.json();
      assert.equal(b.gate, 'ok');
      assert.equal(b.aal, 'aal2');
      assert.equal(b.person_id, actor.person_id);
      record(profile, 'real browser TOTP enrollment reaches linked owner aal2');
      await page.goto(f.logical_site + '/dashboard');
      await page.getByRole('button', { name: 'New Trip', exact: true }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByText(/Shown on the trip.s card and at the top of the planner\./)).toBeVisible();
      await expect(dialog.locator('input[type="file"]')).toHaveCount(1);
      await expect.poll(() => dialog.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
      await page.screenshot({ path: path.join(path.dirname(fixturePath), profile + '-new-trip.png') });
      await dialog.getByPlaceholder('e.g. Summer in Japan').fill('Local ' + profile + ' proposal');
      await dialog.getByPlaceholder('What is this trip about?').fill('Synthetic persisted description');
      await dialog.getByLabel('Number of Days', { exact: true }).fill('4');
      await dialog.getByRole('button', { name: 'Currency', exact: true }).click();
      await page.getByRole('button', { name: /^MXN/ }).click();
      await dialog.getByRole('button', { name: 'Continue', exact: true }).click();
      await dialog.getByRole('button', { name: 'Mexico (MX)', exact: true }).click();
      await dialog.getByRole('button', { name: 'Continue', exact: true }).click();
      await dialog.getByRole('button', { name: 'Continue', exact: true }).click();
      await dialog.getByRole('button', { name: 'Continue', exact: true }).click();
      await dialog.getByRole('button', { name: 'Propose trip', exact: true }).click();
      await expect(dialog.getByRole('button', { name: 'Retry submission', exact: true })).toBeVisible();
      assert.equal(receipts.length, 1);
      await dialog.getByRole('button', { name: 'Retry submission', exact: true }).click();
      await expect(dialog).toHaveCount(0, { timeout: 20000 });
      assert.equal(receipts.length, 2);
      assert.deepEqual(receipts[0], receipts[1]);
      const trip = receipts[0].result.trip_id;
      record(profile, 'lost committed New Trip acknowledgement retries the same operation and receipt');
      await page.reload();
      await expect(page.getByText('Local ' + profile + ' proposal', { exact: true }).first()).toBeVisible({
        timeout: 30000,
      });
      const trips = await api('GET', '/rest/v1/trips?select=id,name,start_at,end_at,currency_code,notes&id=eq.' + trip);
      assert.equal(trips.status(), 200);
      const rows = await trips.json();
      assert.equal(rows.length, 1);
      assert.equal(rows[0].currency_code, 'MXN');
      assert.equal(rows[0].start_at, null);
      assert.equal(rows[0].end_at, null);
      assert.equal(rows[0].notes, 'Synthetic persisted description');
      const dayResponse = await api('GET', '/rest/v1/trip_days?select=id,civil_day&trip_id=eq.' + trip);
      assert.equal(dayResponse.status(), 200);
      const days = await dayResponse.json();
      assert.equal(days.length, 4);
      assert.ok(days.every((d) => d.civil_day === null));
      record(profile, 'cold dashboard reload preserves one undated four-day MXN trip');
      assert.equal((await api('POST', '/auth/v1/logout?scope=global')).status(), 204);
      assert.equal((await api('GET', '/rest/v1/trips?select=id')).status(), 403);
      record(profile, 'global sign-out blocks the previously valid access token');
    } catch (error) {
      await writeFile(
        path.join(path.dirname(fixturePath), profile + '-failure-private.txt'),
        await page.locator('body').innerText(),
        { mode: 0o600 }
      );
      throw error;
    } finally {
      await context.close();
    }
  }
  assert.equal(checks.length, 12);
  assert.deepEqual(diagnostics, []);
  complete = true;
} finally {
  await browser.close();
  await writeFile(
    path.join(path.dirname(fixturePath), 'browser-product-proof.json'),
    JSON.stringify(
      {
        format: 'family-release-product-browser-v1',
        all_passed: complete,
        checks,
        statuses,
        diagnostics,
        api_responses_synthesized: false,
        production_mode_build: true,
        build_input_binding: binding,
        transport: 'exact production-mode artifact bytes and fixed loopback API',
        actual_services: ['GoTrue', 'PostgREST', 'PostgreSQL17.12'],
        full_product_acceptance: false,
        production_build_qualified: false,
        hosted_changes: 0,
      },
      null,
      2
    ) + '\n',
    { mode: 0o600 }
  );
}

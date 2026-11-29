// Actual App/SDK -> disposable GoTrue/PostgREST, with explicitly injected transport failures.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { setTimeout, clearTimeout } from 'node:timers';
import { fileURLToPath, URL, URLSearchParams } from 'node:url';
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
// Capture stays RAM-only; no external delivery client exists.
const mailPath = path.join(path.dirname(fixturePath), 'mail-private.json');
assert.equal(await realpath(mailPath), mailPath);
assert.equal((await stat(mailPath)).mode & 0o077, 0);
const mailControl = JSON.parse(await readFile(mailPath, 'utf8')).control;
assert.ok(typeof mailControl === 'string' && mailControl.length >= 32);
const checks = [],
  statuses = [],
  diagnostics = [];
const mime = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
};
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
});
let complete = false;
const newPassword = () => 'Synthetic-failure-' + randomBytes(12).toString('hex') + 'A9!';
function record(profile, scenario, name) {
  checks.push({ profile, scenario, name, passed: true });
  console.log(profile + '/' + scenario + ': ' + name);
}
async function api(urlPath, body, token, method = 'POST') {
  assert.ok(urlPath.startsWith('/auth/v1/') || urlPath === '/rest/v1/rpc/get_my_auth_bootstrap');
  return fetch(f.api + urlPath, {
    method,
    headers: {
      apikey: f.anon_key,
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
}
async function messages(actor) {
  assert.match(actor.email, /^[0-9a-f-]{36}@fixture\.invalid$/);
  const response = await fetch('http://127.0.0.1:59820/messages', {
    headers: { 'x-fixture-control': mailControl },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.external_delivery_supported, false);
  return data.messages.filter((row) => row.to.includes(actor.email));
}
async function callback(actor, before) {
  await expect.poll(async () => (await messages(actor)).length).toBe(before + 1);
  const message = (await messages(actor)).at(-1);
  const raw = message.raw
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  const href = [...raw.matchAll(/href="([^"]+)"/g)]
    .map((match) => match[1].replace(/&amp;/g, '&'))
    .find((value) => new URL(value).pathname === '/auth/v1/verify');
  assert.ok(href);
  const link = new URL(href);
  assert.equal(link.origin, f.api);
  assert.equal(link.searchParams.get('type'), 'recovery');
  assert.equal(link.searchParams.get('redirect_to'), f.logical_site + '/reset-password');
  const response = await fetch(link, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 303);
  const destination = new URL(response.headers.get('location'));
  assert.equal(destination.origin, f.logical_site);
  assert.equal(destination.pathname, '/reset-password');
  assert.ok(new URLSearchParams(destination.hash.slice(1)).get('access_token'));
  return destination;
}
async function openRecovery(page, actor) {
  const before = (await messages(actor)).length;
  await page.goto(f.logical_site + '/forgot-password');
  await page.locator('input[type=email]').fill(actor.email);
  await page.locator('button[type=submit]').click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  const destination = await callback(actor, before);
  await page.goto(destination.toString());
  await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible();
  return new URLSearchParams(destination.hash.slice(1)).get('access_token');
}
async function submit(page, password) {
  await page.locator('input[type=password]').nth(0).fill(password);
  await page.locator('input[type=password]').nth(1).fill(password);
  await page.locator('button[type=submit]').click();
}
async function signInStatus(actor, password) {
  return (await api('/auth/v1/token?grant_type=password', { email: actor.email, password })).status;
}
async function revoked(token) {
  const logout = await api('/auth/v1/logout?scope=global', {}, token);
  assert.ok([200, 204].includes(logout.status));
  const gate = await api('/rest/v1/rpc/get_my_auth_bootstrap', {}, token);
  assert.ok([401, 403].includes(gate.status));
}
async function contextFor(profile, scenario) {
  const phone = profile === 'phone';
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    isMobile: phone,
    hasTouch: phone,
    locale: 'en-US',
    serviceWorkers: 'block',
  });
  const state = { context, puts: 0, injections: 0, held: false, release: null };
  await context.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin === f.logical_site) {
      let file = path.resolve(dist, '.' + decodeURIComponent(url.pathname));
      assert.ok(file === dist || file.startsWith(dist + '/'));
      if ((!existsSync(file) || !(await stat(file)).isFile()) && req.resourceType() === 'document')
        file = path.join(dist, 'index.html');
      if (!existsSync(file)) {
        diagnostics.push({ profile, scenario, missing: url.pathname });
        return route.abort();
      }
      assert.equal(await realpath(file), file);
      return route.fulfill({ path: file, contentType: mime[path.extname(file)] ?? 'application/octet-stream' });
    }
    if (url.origin !== f.logical_api) return route.abort();
    const isPut = url.pathname === '/auth/v1/user' && req.method() === 'PUT';
    if (isPut) state.puts++;
    if (isPut && scenario === 'outage' && state.puts === 1) {
      state.injections++;
      statuses.push({
        profile,
        scenario,
        path: url.pathname,
        method: req.method(),
        injected: 'aborted_before_forward',
      });
      return route.abort();
    }
    try {
      const response = await route.fetch({ url: f.api + url.pathname + url.search, maxRedirects: 0, maxRetries: 0 });
      assert.ok(response.status() < 300 || response.status() >= 400);
      statuses.push({ profile, scenario, path: url.pathname, method: req.method(), status: response.status() });
      if (isPut && scenario === 'ack' && state.puts === 1) {
        assert.equal(response.status(), 200);
        state.injections++;
        return route.abort();
      }
      if (isPut && scenario === 'late' && state.puts === 1) {
        assert.equal(response.status(), 200);
        state.injections++;
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('Bounded response hold expired')), 15000);
          state.release = () => {
            clearTimeout(timer);
            resolve();
          };
          state.held = true;
        });
      }
      return route.fulfill({ response });
    } catch {
      diagnostics.push({ profile, scenario, failed_transport: url.pathname });
      return route.abort();
    }
  });
  return state;
}
try {
  for (const profile of ['desktop', 'phone'])
    for (const scenario of ['ack', 'outage', 'revoked', 'known', 'late']) {
      const actor = f.actors[profile + '_' + scenario];
      assert.ok(actor);
      let original = actor.password;
      // Give the known-rejection fixture a strong password through actual Auth.
      if (scenario === 'known') {
        const signed = await api('/auth/v1/token?grant_type=password', { email: actor.email, password: original });
        assert.equal(signed.status, 200);
        const token = (await signed.json()).access_token;
        original = newPassword();
        assert.equal((await api('/auth/v1/user', { password: original }, token, 'PUT')).status, 200);
      }
      const s = await contextFor(profile, scenario),
        page = await s.context.newPage();
      try {
        const token = await openRecovery(page, actor),
          password = newPassword();
        if (scenario === 'revoked') await revoked(token);
        await submit(page, scenario === 'known' ? original : password);
        if (scenario === 'ack' || scenario === 'outage') {
          await expect(page.getByRole('heading', { name: 'Password update not confirmed' })).toBeVisible();
          await expect(page.locator('input[type=password]')).toHaveCount(0);
          assert.equal(s.puts, 1);
          assert.equal(s.injections, 1);
          assert.equal(await signInStatus(actor, password), scenario === 'ack' ? 200 : 400);
          assert.equal(await signInStatus(actor, original), scenario === 'ack' ? 400 : 200);
          record(
            profile,
            scenario,
            'unknown outcome is honest for the actual persisted password, without blind replay'
          );
          // Respect this fixture's real one-second email resend limit.
          await new Promise((resolve) => setTimeout(resolve, 1100));
          const before = (await messages(actor)).length;
          await page.getByRole('button', { name: 'Send reset link', exact: true }).click();
          await expect(page.locator('input[type=email]')).toBeVisible();
          await page.locator('input[type=email]').fill(actor.email);
          await page.locator('button[type=submit]').click();
          await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
          const destination = await callback(actor, before);
          await page.goto(destination.toString());
          await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible();
          const confirmed = newPassword();
          await submit(page, confirmed);
          await expect(page.getByRole('heading', { name: 'Password updated' })).toBeVisible();
          assert.equal(s.puts, 2);
          assert.equal(await signInStatus(actor, confirmed), 200);
          assert.equal(await signInStatus(actor, scenario === 'ack' ? password : original), 400);
          record(profile, scenario, 'fresh real email link completes a confirmed update after the injected failure');
        } else if (scenario === 'revoked') {
          await expect(page.getByRole('heading', { name: 'Invalid reset link' })).toBeVisible();
          await expect(page.locator('input[type=password]')).toHaveCount(0);
          assert.equal(s.puts, 1);
          assert.ok(
            statuses.some(
              (row) =>
                row.profile === profile && row.scenario === scenario && row.method === 'PUT' && row.status === 403
            )
          );
          assert.equal(await signInStatus(actor, original), 200);
          assert.equal(await signInStatus(actor, password), 400);
          record(
            profile,
            scenario,
            'real revoked-session rejection removes the form and preserves the original password'
          );
        } else if (scenario === 'known') {
          await expect(page.getByRole('button', { name: 'Reset password', exact: true })).toBeEnabled();
          await expect(page.getByText(/New password should be different/)).toBeVisible();
          assert.ok(
            statuses.some(
              (row) =>
                row.profile === profile && row.scenario === scenario && row.method === 'PUT' && row.status === 422
            )
          );
          assert.equal(await page.getByRole('heading', { name: 'Password update not confirmed' }).count(), 0);
          await submit(page, password);
          await expect(page.getByRole('heading', { name: 'Password updated' })).toBeVisible();
          assert.equal(s.puts, 2);
          assert.equal(await signInStatus(actor, password), 200);
          record(profile, scenario, 'actual policy rejection remains retryable with a different password');
        } else {
          await expect.poll(() => s.held).toBe(true);
          await revoked(token);
          s.release();
          await expect
            .poll(
              async () =>
                (await page.getByRole('heading', { name: 'Password updated' }).count()) +
                (await page.getByRole('heading', { name: 'Invalid reset link' }).count())
            )
            .toBe(1);
          // A committed change may truthfully be acknowledged. Its retired
          // session must still be rejected independently by the Family gate.
          const gate = await api('/rest/v1/rpc/get_my_auth_bootstrap', {}, token);
          assert.ok([401, 403].includes(gate.status));
          assert.equal(await signInStatus(actor, password), 200);
          assert.equal(await signInStatus(actor, original), 400);
          assert.equal(s.puts, 1);
          record(profile, scenario, 'late actual commit acknowledgement cannot restore a revoked Family session');
        }
        await page.screenshot({ path: path.join(path.dirname(fixturePath), profile + '-' + scenario + '.png') });
      } finally {
        s.release?.();
        await s.context.unrouteAll({ behavior: 'wait' });
        await s.context.close();
      }
    }
  assert.equal(diagnostics.length, 0);
  complete = true;
} finally {
  await browser.close();
  await writeFile(
    path.join(path.dirname(fixturePath), 'browser-auth-failure-proof.json'),
    JSON.stringify(
      {
        format: 'family-release-local-browser-auth-failure-v1',
        complete,
        schema: f.schema,
        checks,
        statuses,
        diagnostics,
        binding,
        actual_GoTrue_and_PostgREST: true,
        actual_SMTP_capture: true,
        successful_API_responses_fabricated: false,
        injected_failures: [
          'one committed PUT response aborted',
          'one PUT aborted before forwarding',
          'one committed PUT response delayed until real session revocation',
        ],
        service_workers_blocked: true,
        external_email: 0,
        hosted_changes: 0,
        full_product_acceptance: false,
      },
      null,
      2
    ) + '\n'
  );
}
console.log(JSON.stringify({ local_auth_failure_checks: checks.length, all_passed: complete }));

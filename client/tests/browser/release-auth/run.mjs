// Actual App/SDK -> disposable GoTrue/PostgREST. No API response is synthesized.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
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
// SMTP capture is RAM-only and has no relay implementation. It accepts only
// synthetic UUID@fixture.invalid recipients in the disposable Docker network.
const mailPath = path.join(path.dirname(fixturePath), 'mail-private.json');
assert.equal(await realpath(mailPath), mailPath);
assert.equal((await stat(mailPath)).mode & 0o077, 0);
const mailControl = JSON.parse(await readFile(mailPath, 'utf8')).control;
assert.ok(typeof mailControl === 'string' && mailControl.length >= 32);
const mime = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};
const checks = [],
  statuses = [],
  diagnostics = [];
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
});
let complete = false;
function record(profile, name) {
  checks.push({ profile, name, passed: true });
  console.log(profile + ': ' + name);
}
async function messages(email) {
  assert.match(email, /^[0-9a-f-]{36}@fixture\.invalid$/);
  const response = await fetch('http://127.0.0.1:59820/messages', {
    headers: { 'x-fixture-control': mailControl },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.external_delivery_supported, false);
  return data.messages.filter((row) => row.to.includes(email));
}
function verificationLink(message) {
  const raw = message.raw
    .replace(/=\r?\n/g, '')
    .replace(/=([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  const links = [...raw.matchAll(/href="([^"]+)"/g)].map((match) => match[1].replace(/&amp;/g, '&'));
  const link = links.find((value) => new URL(value).pathname === '/auth/v1/verify');
  assert.ok(link);
  const url = new URL(link);
  assert.equal(url.origin, f.api);
  assert.equal(url.searchParams.get('type'), 'recovery');
  assert.equal(url.searchParams.get('redirect_to'), f.logical_site + '/reset-password');
  return url;
}
async function verify(link) {
  assert.equal(link.origin, f.api);
  assert.equal(link.pathname, '/auth/v1/verify');
  // Handle GoTrue's real 303 outside browser interception. Playwright may
  // bypass the route handler for a redirect's document request; navigation to
  // the returned Location is a separate intercepted request for local bytes.
  const response = await fetch(link, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 303);
  const destination = new URL(response.headers.get('location'));
  assert.equal(destination.origin, f.logical_site);
  assert.equal(destination.pathname, '/reset-password');
  return destination;
}
async function contextFor(profile) {
  const phone = profile === 'phone';
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    isMobile: phone,
    hasTouch: phone,
    locale: 'en-US',
    serviceWorkers: 'block',
  });
  const session = { context, token: null };
  await context.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin === f.logical_site) {
      let file = path.resolve(dist, '.' + decodeURIComponent(url.pathname));
      assert.ok(file.startsWith(dist + '/'));
      if ((!existsSync(file) || !(await stat(file)).isFile()) && req.resourceType() === 'document')
        file = path.join(dist, 'index.html');
      if (!existsSync(file)) {
        diagnostics.push({ profile, missing: url.pathname });
        return route.abort();
      }
      assert.equal(await realpath(file), file);
      return route.fulfill({ path: file, contentType: mime[path.extname(file)] ?? 'application/octet-stream' });
    }
    if (url.origin !== f.logical_api) return route.abort();
    try {
      const response = await route.fetch({ url: f.api + url.pathname + url.search, maxRedirects: 0, maxRetries: 0 });
      // Never let a service redirect escape the fixed transport mapping.
      assert.ok(response.status() < 300 || response.status() >= 400);
      statuses.push({ profile, path: url.pathname, method: req.method(), status: response.status() });
      if (url.pathname.startsWith('/auth/v1/')) {
        const data = await response.json().catch(() => null);
        if (data?.access_token) session.token = data.access_token;
      }
      return route.fulfill({ response });
    } catch {
      diagnostics.push({ profile, failed_transport: url.pathname });
      return route.abort();
    }
  });
  return session;
}
const putCount = (profile) =>
  statuses.filter((row) => row.profile === profile && row.path === '/auth/v1/user' && row.method === 'PUT').length;
try {
  for (const profile of ['desktop', 'phone']) {
    const actor = f.actors[profile];
    assert.match(actor.email, /^[0-9a-f-]{36}@fixture\.invalid$/);
    const first = await contextFor(profile),
      page = await first.context.newPage();
    try {
      await page.goto(f.logical_site + '/reset-password?token=legacy-only');
      await expect(page.getByRole('heading', { name: 'Invalid reset link' })).toBeVisible();
      assert.equal(putCount(profile), 0);
      record(profile, 'legacy query token cannot replace a Family recovery session');
      await page.goto(f.logical_site + '/forgot-password');
      const before = (await messages(actor.email)).length;
      await page.locator('input[type=email]').fill(actor.email);
      await page.locator('button[type=submit]').click();
      await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
      await expect.poll(async () => (await messages(actor.email)).length).toBe(before + 1);
      assert.ok(
        statuses.some((row) => row.profile === profile && row.path === '/auth/v1/recover' && row.status === 200)
      );
      record(profile, 'actual browser recovery request reaches GoTrue and local SMTP capture');
      const link = verificationLink((await messages(actor.email)).at(-1));
      const destination = await verify(link);
      assert.ok(new URLSearchParams(destination.hash.slice(1)).get('access_token'));
      await page.goto(destination.toString());
      await expect(page.getByRole('heading', { name: 'Set a new password' })).toBeVisible();
      record(profile, 'real one-use recovery callback establishes the browser session');
      const replacement = 'Synthetic-' + randomBytes(12).toString('hex') + 'Z9!';
      await page.locator('input[type=password]').nth(0).fill(replacement);
      await page
        .locator('input[type=password]')
        .nth(1)
        .fill(replacement + 'mismatch');
      await page.locator('button[type=submit]').click();
      await expect(page.getByText("Passwords don't match", { exact: true })).toBeVisible();
      assert.equal(putCount(profile), 0);
      record(profile, 'mismatched confirmation sends no password update');
      await page.locator('input[type=password]').nth(1).fill(replacement);
      await page.locator('button[type=submit]').click();
      await expect(page.getByRole('heading', { name: 'Password updated' })).toBeVisible();
      assert.equal(putCount(profile), 1);
      assert.ok(
        statuses.some(
          (row) => row.profile === profile && row.path === '/auth/v1/user' && row.method === 'PUT' && row.status === 200
        )
      );
      record(profile, 'actual SDK password-only update persists in GoTrue');
      // A fresh browser, rather than persisted recovery state, must sign in.
      const second = await contextFor(profile),
        login = await second.context.newPage();
      try {
        await login.goto(f.logical_site + '/login');
        await login.locator('input[type=email]').fill(actor.email);
        await login.locator('input[type=password]').fill(actor.password);
        await login.getByRole('button', { name: 'Sign In', exact: true }).click();
        await expect
          .poll(
            () =>
              statuses.filter((row) => row.profile === profile && row.path === '/auth/v1/token' && row.status === 400)
                .length
          )
          .toBe(1);
        await expect(login.locator('input[type=email]')).toBeVisible();
        record(profile, 'previous password cannot sign in after recovery');
        await login.locator('input[type=password]').fill(replacement);
        await login.getByRole('button', { name: 'Sign In', exact: true }).click();
        await expect(login).toHaveURL(/\/dashboard$/, { timeout: 30000 });
        assert.ok(second.token);
        const response = await fetch(f.api + '/rest/v1/rpc/get_my_auth_bootstrap', {
          method: 'POST',
          headers: { apikey: f.anon_key, Authorization: 'Bearer ' + second.token, 'Content-Type': 'application/json' },
          body: '{}',
          redirect: 'error',
          signal: AbortSignal.timeout(15000),
        });
        assert.equal(response.status, 200);
        const bootstrap = await response.json();
        assert.equal(bootstrap.gate, 'ok');
        assert.equal(bootstrap.person_id, actor.person_id);
        await login.reload();
        await expect(login.getByRole('button', { name: 'New Trip', exact: true })).toBeVisible({ timeout: 30000 });
        record(profile, 'replacement password signs in and reload retains exact Family person');
      } finally {
        await second.context.unrouteAll({ behavior: 'wait' });
        await second.context.close();
      }
      const replay = await verify(link),
        replayParams = new URLSearchParams(replay.hash.slice(1));
      assert.equal(replayParams.get('access_token'), null);
      assert.ok(replayParams.get('error'));
      record(profile, 'used recovery link cannot issue another session');
      await page.screenshot({ path: path.join(path.dirname(fixturePath), profile + '-recovery-success.png') });
    } finally {
      await first.context.unrouteAll({ behavior: 'wait' });
      await first.context.close();
    }
    const unknown = await contextFor(profile),
      unknownPage = await unknown.context.newPage();
    try {
      const email = randomUUID() + '@fixture.invalid';
      await unknownPage.goto(f.logical_site + '/forgot-password');
      await unknownPage.locator('input[type=email]').fill(email);
      await unknownPage.locator('button[type=submit]').click();
      await expect(unknownPage.getByRole('heading', { name: 'Check your email' })).toBeVisible();
      assert.equal((await messages(email)).length, 0);
      record(profile, 'unknown account retains enumeration-safe UI without email');
    } finally {
      await unknown.context.unrouteAll({ behavior: 'wait' });
      await unknown.context.close();
    }
  }
  assert.equal(diagnostics.length, 0);
  complete = true;
} finally {
  await browser.close();
  await writeFile(
    path.join(path.dirname(fixturePath), 'browser-auth-proof.json'),
    JSON.stringify(
      {
        format: 'family-release-local-browser-password-recovery-v1',
        complete,
        schema: f.schema,
        checks,
        statuses,
        diagnostics,
        binding,
        actual_GoTrue_and_PostgREST: true,
        actual_SMTP_capture: true,
        API_responses_fabricated: false,
        verification_redirects_followed_manually: true,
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
console.log(JSON.stringify({ local_auth_browser_checks: checks.length, all_passed: complete }));

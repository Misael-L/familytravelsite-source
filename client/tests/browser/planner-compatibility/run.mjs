// Ordinary main/App and immutable previous production bytes; all API traffic reaches owned local services.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { qualifyAuthority } from './authority.mjs';
import { frozenProduction } from './frozenProduction.mjs';
import { qualifyLifecycle } from './lifecycle.mjs';
import { expectedLogoutRead as classifyLogoutRead } from './logoutReadAudit.mjs';
const root = fileURLToPath(new URL('../../../..', import.meta.url)),
  client = path.join(root, 'client'),
  input = process.argv[2];
assert.match(
  input ?? '',
  /^\/private\/tmp\/family-planner-compatibility-browser-[^/]+\/browser-fixture-private\.json$/
);
assert.equal(await realpath(input), input);
const info = await stat(input);
assert.equal(info.uid, process.getuid());
assert.equal(info.mode & 0o077, 0);
const f = JSON.parse(await readFile(input, 'utf8')),
  output = path.dirname(input);
assert.equal(f.format, 'family-planner-compatibility-browser-fixture.v1');
assert.equal(f.schema, 210);
assert.match(f.nonce, /^[a-f0-9]{32}$/);
assert.match(f.api, /^http:\/\/127\.0\.0\.1:59[89][0-9][0-9]$/);
assert.ok(Number(new URL(f.api).port) >= 59840 && Number(new URL(f.api).port) <= 59950);
const hash = (value) => createHash('sha256').update(value).digest('hex');
const policy = JSON.parse(await readFile(path.join(client, 'corePrimaryProfiles.json'), 'utf8'));
assert.equal(hash(f.logical_api), policy.originSha256);
assert.equal(hash(f.logical_site), policy.productionSiteSha256);
const prior = await frozenProduction(f.prior_root, f.logical_api),
  require = createRequire(path.join(client, 'package.json'));
const { build } = await import(require.resolve('vite'));
const { chromium, expect } = require('@playwright/test');
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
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
    'shared/src',
    'family-shared/src',
    'package.json',
    'package-lock.json',
  ],
  { cwd: root }
)
  .toString()
  .split('\0')
  .filter(Boolean);
const sources = {};
for (const file of [
  ...files,
  'client/tests/browser/planner-compatibility/run.mjs',
  'client/tests/browser/planner-compatibility/frozenProduction.mjs',
  'client/tests/browser/planner-compatibility/lifecycle.mjs',
  'client/tests/browser/planner-compatibility/authority.mjs',
  'client/tests/browser/planner-compatibility/logoutReadAudit.mjs',
  'client/tests/browser/planner-compatibility/logoutReadAudit.test.mjs',
  'client/tests/browser/booking-app/releaseArtifact.mjs',
  'supabase/tests/planner_compatibility_browser.py',
])
  sources[file] = hash(await readFile(path.join(root, file)));
const applicationDigest = hash(JSON.stringify(sources));
await writeFile(
  path.join(output, '.env.production'),
  'VITE_DATA_PLANE=supabase\nVITE_SUPABASE_URL=' +
    f.logical_api +
    '\nVITE_SUPABASE_ANON_KEY=' +
    prior.publicKey +
    '\nVITE_FAMILY_CORE_WRITER_PROFILE=' +
    policy.plannerCandidate +
    '\n',
  { mode: 0o600 }
);
for (const key of Object.keys(process.env)) if (key.startsWith('VITE_')) delete process.env[key];
Object.assign(process.env, {
  FAMILY_SOURCE_COMMIT: sourceCommit,
  FAMILY_RELEASE_BUILD: '0',
  FAMILY_MAP_DISTRIBUTION: 'maplibre-only-v1',
});
process.chdir(client);
const dist = path.join(output, 'candidate-dist');
await build({
  configFile: path.join(client, 'vite.config.js'),
  root: client,
  envDir: output,
  mode: 'production',
  build: { outDir: dist, emptyOutDir: false },
});
const receipt = JSON.parse(await readFile(path.join(dist, 'family-public-config.json'), 'utf8'));
assert.equal(receipt.writerProfile, policy.plannerCandidate);
assert.equal(receipt.sourceCommit, sourceCommit);
const mime = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
};
const otp = (secret) => {
  let bits = '';
  for (const c of secret.toUpperCase().replace(/=+$/, ''))
    bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((v) => parseInt(v, 2))),
    counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const v = createHmac('sha1', key).update(counter).digest(),
    offset = v.at(-1) & 15;
  return String((v.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
};
const cases = [],
  errors = [],
  statuses = [],
  outside = [],
  providerRefusals = [],
  faults = [],
  writes = [],
  cancellations = [],
  logoutEvents = [];
const knownSessions = new Map();
let sequence = 0;
const sessionIdentity = (authorization) => {
  try {
    const claims = JSON.parse(Buffer.from(authorization.replace(/^Bearer /, '').split('.')[1], 'base64url'));
    if (claims.role !== 'authenticated' || !claims.sub || !claims.session_id) return null;
    const person = hash(claims.sub),
      session = hash(claims.session_id);
    if (!knownSessions.has(person)) knownSessions.set(person, new Set());
    knownSessions.get(person).add(session);
    return { person, session };
  } catch {
    return null;
  }
};
const expectedLogoutRead = (entry) => classifyLogoutRead(entry, logoutEvents);
let browser;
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
const login = async (page, actor) => {
  await page.locator('input[type=email]').fill(actor.email);
  await page.locator('input[type=password]').fill(actor.password);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  const factor = page.locator('input[autocomplete=one-time-code]');
  await expect(factor).toBeVisible({ timeout: 30000 });
  await factor.fill(otp(actor.secret));
  await page.locator('button[type=submit]').click();
  await expect(factor).toHaveCount(0, { timeout: 30000 });
  await expect(page).not.toHaveURL(/\/login(?:[?#]|$)/, { timeout: 30000 });
};
const transports = async (page) => {
  await expect(page.getByRole('button', { name: 'Transports', exact: true })).toBeVisible({ timeout: 45000 });
  await page.getByRole('button', { name: 'Transports', exact: true }).click();
};
const editTransport = async (page) => {
  await transports(page);
  await page.getByText('Normalized native flight', { exact: true }).first().click();
  await page
    .getByRole('dialog', { name: 'Normalized native flight', exact: true })
    .getByRole('button', { name: 'Edit', exact: true })
    .click();
  await expect(page.getByLabel('Booking notes', { exact: true })).toBeVisible();
};
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  for (const profile of ['desktop', 'phone']) {
    const actor = f.actors[profile],
      context = await browser.newContext({
        viewport: profile === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        isMobile: profile === 'phone',
        hasTouch: profile === 'phone',
        locale: 'en-US',
        serviceWorkers: 'block',
      });
    let variant = 'candidate',
      priorPage = null,
      fault = null,
      cancelLoss = null,
      phase = profile + ':pending-compatibility',
      token,
      closing = false;
    const closedContexts = new WeakSet();
    const attachRoutes = async (target, label) => {
      target.on('close', () => closedContexts.add(target));
      await target.route('**/*', async (route) => {
        const request = route.request(),
          url = new URL(request.url()),
          requestPhase = phase,
          startSequence = ++sequence;
        const selected = priorPage && request.frame().page() === priorPage ? 'prior' : variant;
        if (url.origin === f.logical_site) {
          const folder = selected === 'prior' ? prior.dist : dist;
          let file = path.resolve(folder, '.' + decodeURIComponent(url.pathname));
          assert.ok(file.startsWith(folder + '/'));
          try {
            if (!(await stat(file)).isFile()) throw new Error('route');
          } catch {
            if (request.resourceType() === 'document') file = path.join(folder, 'index.html');
            else {
              outside.push({ profile, kind: 'missing-asset', path: url.pathname });
              return route.abort();
            }
          }
          assert.equal(await realpath(file), file);
          return route.fulfill({ path: file, contentType: mime[path.extname(file)] ?? 'application/octet-stream' });
        }
        if (url.origin !== f.logical_api) {
          providerRefusals.push({ profile, origin: url.origin });
          return route.abort('blockedbyclient');
        }
        const name = url.pathname.split('/').at(-1);
        const identity = sessionIdentity(request.headers().authorization ?? '');
        const logout =
          request.method() === 'POST' &&
          url.pathname === '/auth/v1/logout' &&
          (url.searchParams.get('scope') ?? 'global') === 'global' &&
          identity
            ? { profile, label, scope: 'global', startSequence, sessionHashes: [...knownSessions.get(identity.person)] }
            : null;
        const cancel = request.method() === 'POST' && request.postDataJSON()?.p_cancel === true;
        if (cancel) cancellations.push({ profile, client: selected, label, phase: requestPhase, name });
        if (request.method() === 'POST' && /^(save|change|create|review|convert)_family_/.test(name)) {
          writes.push({ profile, client: selected, label, phase: requestPhase, name });
          if (fault === name) {
            fault = null;
            faults.push({ profile, name, kind: 'blocked-before-dispatch' });
            return route.abort('failed');
          }
        }
        const headers = { ...request.headers(), connection: 'close' };
        if (headers.apikey !== undefined) {
          assert.equal(headers.apikey, prior.publicKey);
          headers.apikey = f.anonymous_gateway_jwt;
        } else assert.ok(['GET', 'HEAD', 'OPTIONS'].includes(request.method()));
        if (headers.authorization === 'Bearer ' + prior.publicKey)
          headers.authorization = 'Bearer ' + f.anonymous_gateway_jwt;
        let response;
        try {
          response = await route.fetch({
            url: f.api + url.pathname + url.search,
            headers,
            maxRetries: 0,
            maxRedirects: 0,
          });
        } catch (error) {
          if (
            !closing &&
            !closedContexts.has(target) &&
            !/ERR_ABORTED|Target.*closed|disposed|cancelled/i.test(request.failure()?.errorText ?? '')
          )
            outside.push({ profile, kind: 'transport', path: url.pathname, code: error.code ?? null });
          return route.abort().catch(() => {});
        }
        statuses.push({
          profile,
          client: selected,
          label,
          phase: requestPhase,
          path: url.pathname,
          method: request.method(),
          status: response.status(),
          sessionHash: identity?.session,
          endSequence: ++sequence,
        });
        if (logout) logoutEvents.push({ ...logout, status: response.status() });
        if (cancel && name === cancelLoss) {
          assert.equal(response.status(), 200);
          cancelLoss = null;
          faults.push({ profile, name, kind: 'committed-cancellation-reply-dropped' });
          return route.abort('failed');
        }
        if (url.pathname.startsWith('/auth/v1/')) {
          const data = await response.json().catch(() => null);
          if (data?.access_token) token = data.access_token;
        }
        return route.fulfill({
          response,
          headers: { ...response.headers(), 'access-control-allow-origin': f.logical_site },
        });
      });
      await target.routeWebSocket('**/*', (ws) => ws.close());
    };
    context.setDefaultTimeout(30000);
    context.setDefaultNavigationTimeout(45000);
    await attachRoutes(context, 'main');
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push({ profile, message: e.message }));
    const trip = () => page.goto(f.logical_site + '/trips/' + actor.config.trip_id);
    const canonical = async () => {
      assert.ok(token);
      const response = await context.request.post(f.api + '/rest/v1/rpc/get_family_complete_planner_view_v1', {
        headers: { apikey: f.anonymous_gateway_jwt, Authorization: 'Bearer ' + token },
        data: { p_trip_id: actor.config.trip_id },
      });
      assert.equal(response.status(), 200);
      return response.json();
    };
    try {
      await page.goto(f.logical_site + '/login');
      await login(page, actor);
      await trip();
      await transports(page);
      await expect(
        page.getByRole('button', { name: profile === 'phone' ? 'Add transport' : 'Transport', exact: true })
      ).toBeVisible();
      record(profile, 'ordinary candidate profile signs in through actual MFA and admits the complete transport form');
      priorPage = await context.newPage();
      priorPage.on('pageerror', (e) => errors.push({ profile, client: 'prior', message: e.message }));
      await priorPage.goto(f.logical_site + '/trips/' + actor.config.trip_id);
      await expect(priorPage.getByRole('button', { name: 'Plan', exact: true }).first()).toBeVisible({
        timeout: 45000,
      });
      record(
        profile,
        'unmodified current-production artifact opens against schema210 at the exact same source and logical origin'
      );
      await editTransport(page);
      await page.getByLabel('Booking notes', { exact: true }).fill('Compat retained transport note');
      fault = 'save_family_transport_document_v1';
      const count = faults.length;
      await page.getByRole('button', { name: 'Save transport', exact: true }).click();
      await expect.poll(() => faults.length).toBe(count + 1);
      await expect(page.getByRole('button', { name: 'Retry original transport save', exact: true })).toBeEnabled({
        timeout: 30000,
      });
      const retained = await work(page);
      assert.equal((await rows(page)).length, 1);
      assert.equal((await rows(page))[0].schemaVersion, 4);
      const sent = writes.length;
      await priorPage.evaluate(() => globalThis.document.dispatchEvent(new globalThis.Event('visibilitychange')));
      await priorPage.waitForTimeout(1500);
      assert.deepEqual(await work(page), retained);
      assert.equal(writes.length, sent);
      record(
        profile,
        'already-open frozen production tab preserves the complete transport original and journal on visibility sync'
      );
      await priorPage.close();
      priorPage = null;
      variant = 'prior';
      await trip();
      await expect(page.getByRole('button', { name: 'Export retained work', exact: true })).toBeVisible({
        timeout: 45000,
      });
      await context.setOffline(true);
      await context.setOffline(false);
      await page.evaluate(() => globalThis.document.dispatchEvent(new globalThis.Event('visibilitychange')));
      await page.waitForTimeout(1500);
      assert.deepEqual(await work(page), retained);
      assert.equal(writes.length, sent);
      record(
        profile,
        'cold frozen production startup/reconnect leaves the opaque transport original and journal byte-exact'
      );
      variant = 'candidate';
      await trip();
      await page.getByRole('button', { name: 'Retry original booking save', exact: true }).click();
      await expect.poll(async () => (await rows(page)).length, { timeout: 30000 }).toBe(0);
      await transports(page);
      assert.equal(writes.length, sent + 1);
      let packet = await canonical();
      assert.equal(
        packet.transport.booking_view.bookings.find((x) => x.record.id === actor.config.normalized_id).record.notes,
        'Compat retained transport note'
      );
      record(
        profile,
        'returning candidate executes the same original once and republishes the complete current planner'
      );
      await page.getByRole('button', { name: 'Lodgings · Trash · Family review', exact: true }).click();
      await page
        .getByRole('region', { name: 'Active lodgings', exact: true })
        .getByRole('article')
        .filter({ hasText: 'Day 1 – Day 3' })
        .getByRole('button', { name: 'Edit Synthetic lodging', exact: true })
        .click();
      await page.getByLabel('Stay notes', { exact: true }).fill('Compat retained lodging note');
      fault = 'change_family_stay_v1';
      const stayFault = faults.length;
      await page.getByRole('button', { name: 'Save lodging', exact: true }).click();
      await expect.poll(() => faults.length).toBe(stayFault + 1);
      await expect(page.getByRole('button', { name: 'Retry original lodging save', exact: true })).toBeEnabled({
        timeout: 30000,
      });
      const stayWork = await work(page);
      assert.equal((await rows(page))[0].schemaVersion, 6);
      const beforeStay = writes.length;
      variant = 'prior';
      await trip();
      await expect(page.getByRole('button', { name: 'Export retained work', exact: true })).toBeVisible({
        timeout: 45000,
      });
      await page.evaluate(() => globalThis.document.dispatchEvent(new globalThis.Event('visibilitychange')));
      await page.waitForTimeout(1500);
      assert.deepEqual(await work(page), stayWork);
      assert.equal(writes.length, beforeStay);
      record(
        profile,
        'frozen production retains the complete lodging original and its newer journal without interpreting or rewriting them'
      );
      variant = 'candidate';
      await trip();
      await page.getByRole('button', { name: 'Retry original stay save', exact: true }).click();
      await expect.poll(async () => (await rows(page)).length, { timeout: 30000 }).toBe(0);
      await transports(page);
      assert.equal(writes.length, beforeStay + 1);
      packet = await canonical();
      assert.equal(
        packet.lodgings.stays.find((x) => x.calendar.stay_id === actor.config.stay_id).fields.notes,
        'Compat retained lodging note'
      );
      record(profile, 'candidate recovers the lodging original once with the same canonical stay and complete planner');
      const terminal = await work(page);
      variant = 'prior';
      await trip();
      await page.evaluate(() => globalThis.document.dispatchEvent(new globalThis.Event('visibilitychange')));
      await page.waitForTimeout(1500);
      assert.deepEqual(await work(page), terminal);
      record(profile, 'archive-only transport and lodging decisions remain opaque in the frozen production client');
      const signout = async (selectedPage = page) => {
        await selectedPage.evaluate(async () => {
          const response = await globalThis.fetch('/api/auth/logout', { method: 'POST' });
          if (!response.ok) throw new Error('Ordinary product sign-out failed');
        });
        await expect(selectedPage.locator('input[type=email]')).toBeVisible({ timeout: 30000 });
      };
      const changeVariant = (value) => {
        variant = value;
      };
      const setPhase = (value) => {
        phase = profile + ':' + value;
      };
      await qualifyLifecycle({
        page,
        context,
        actor,
        profile,
        expect,
        record,
        work,
        rows,
        trip,
        editTransport,
        canonical,
        login,
        signout,
        writes,
        cancellations,
        faults,
        changeVariant,
        setPhase,
        setFault: (name) => {
          fault = name;
        },
        dropCancellation: (name) => {
          cancelLoss = name;
        },
        site: f.logical_site,
      });
      const peer = async (label) => {
        const target = await browser.newContext({
          viewport: profile === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
          isMobile: profile === 'phone',
          hasTouch: profile === 'phone',
          locale: 'en-US',
          serviceWorkers: 'block',
        });
        target.setDefaultTimeout(30000);
        target.setDefaultNavigationTimeout(45000);
        await attachRoutes(target, label);
        const selectedPage = await target.newPage();
        selectedPage.on('pageerror', (e) => errors.push({ profile, label, phase, message: e.message }));
        return { page: selectedPage, close: () => target.close() };
      };
      await qualifyAuthority({
        page,
        actor,
        stranger: f.actors[profile === 'desktop' ? 'phone' : 'desktop'],
        profile,
        expect,
        record,
        rows,
        trip,
        editTransport,
        canonical,
        login,
        signout,
        peer,
        writes,
        statuses,
        setPhase,
        site: f.logical_site,
      });
    } catch (error) {
      await writeFile(
        path.join(output, profile + '-failure-private.json'),
        JSON.stringify({
          body: await page
            .locator('body')
            .innerText()
            .catch(() => null),
          work: await work(page).catch(() => null),
          statuses: statuses.filter((x) => x.profile === profile),
          errors,
        }),
        { mode: 0o600 }
      );
      await page.screenshot({ path: path.join(output, profile + '-failure.png'), fullPage: true }).catch(() => {});
      throw error;
    } finally {
      closing = true;
      await context.close();
    }
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
  const apiFailures = statuses.filter((x) => x.status >= 400);
  assert.deepEqual(
    apiFailures.filter(
      (x) =>
        !expectedLogoutRead(x) &&
        !(
          (/:(stale|foreign|revoked)$/.test(x.phase) &&
            [400, 401, 403, 404, 409].includes(x.status) &&
            (x.path.startsWith('/rest/v1/rpc/') || x.path === '/auth/v1/token')) ||
          (x.phase === x.profile + ':revoked' && x.path === '/auth/v1/logout' && x.status === 403)
        )
    ),
    []
  );
  for (const [file, sha] of Object.entries(sources))
    assert.equal(hash(await readFile(path.join(root, file))), sha, file);
  assert.deepEqual((await frozenProduction(f.prior_root, f.logical_api)).proof, prior.proof);
  const compiled = {};
  for (const name of await readdir(dist, { recursive: true }))
    if (typeof name === 'string' && name.endsWith('.js')) compiled[name] = hash(await readFile(path.join(dist, name)));
  await writeFile(path.join(output, 'verified-application-inputs-private.json'), JSON.stringify(sources));
  await writeFile(
    path.join(output, 'browser-proof.json'),
    JSON.stringify(
      {
        format: 'family-planner-compatibility-browser-proof.v1',
        passed: cases.length,
        failed: 0,
        skipped: 0,
        cases,
        source_commit: sourceCommit,
        real_Auth_PostgREST: true,
        real_IndexedDB: true,
        real_Web_Locks: true,
        full_main_App: true,
        default_App_qualified: false,
        source_sha256: sources,
        application_inputs_sha256: applicationDigest,
        compiled_artifacts_sha256: compiled,
        frozen_production: prior.proof,
        public_config_receipt: receipt,
        actual_write_requests: writes,
        actual_cancellation_requests: cancellations,
        faults,
        unexpected_origins: outside,
        uncaught_errors: errors,
        apiFailures,
        expected_logout_read_refusals: apiFailures.filter(expectedLogoutRead),
        confirmed_logout_events: logoutEvents,
        providerRefusals,
        hosted_mutations: 0,
      },
      null,
      2
    ) + '\n'
  );
  process.stdout.write(JSON.stringify({ passed: cases.length, failed: 0, skipped: 0, hosted_mutations: 0 }) + '\n');
} finally {
  if (browser) await browser.close();
}

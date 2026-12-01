// Compiled complete document protocol harness and product recovery -> real SDK -> owned local services.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { copyFile, readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../../../..', import.meta.url)),
  client = path.join(root, 'client');
const input = process.argv[2];
assert.match(input ?? '', /^\/private\/tmp\/family-planner-authority-browser-[^/]+\/browser-fixture-private\.json$/);
assert.equal(await realpath(input), input);
const info = await stat(input);
assert.equal(info.uid, process.getuid());
assert.equal(info.mode & 0o077, 0);
const f = JSON.parse(await readFile(input, 'utf8')),
  output = path.dirname(input);
assert.equal(f.format, 'family-planner-authority-browser-fixture.v1');
assert.equal(f.schema, 210);
assert.match(f.nonce, /^[a-f0-9]{32}$/);
assert.match(f.api, /^http:\/\/127\.0\.0\.1:59[89][0-9][0-9]$/);
assert.ok(Number(new URL(f.api).port) >= 59840 && Number(new URL(f.api).port) <= 59950);
const require = createRequire(path.join(client, 'package.json'));
const { build, preview } = await import(require.resolve('vite'));
const react = (await import(require.resolve('@vitejs/plugin-react'))).default;
const { VitePWA } = await import(require.resolve('vite-plugin-pwa'));
const { chromium, expect } = require('@playwright/test');
const { rtlTextAlias, plyrSpriteAlias } = await import(path.join(client, 'rtlTextAlias.js'));
const hash = (v) => createHash('sha256').update(v).digest('hex');
const sources = {};
for (const name of [
  'client/tests/browser/planner-authority/app.tsx',
  'client/tests/browser/planner-authority/index.html',
  'client/tests/browser/planner-authority/run.mjs',
  'supabase/tests/planner_authority_browser.py',
  'supabase/tests/booking_creation_http.py',
  'supabase/tests/booking_creation_http_fixture.py',
])
  sources[name] = hash(await readFile(path.join(root, name)));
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
    'client/*.json',
    'client/*.js',
    'family-backend/src',
    'shared/src',
    'family-shared/src',
    'package-lock.json',
  ],
  { cwd: root }
)
  .toString()
  .split('\0')
  .filter(Boolean);
const digest = createHash('sha256');
for (const file of files) {
  digest.update(file + '\0');
  digest.update(await readFile(path.join(root, file)));
}
const applicationInputsSha256 = digest.digest('hex');
const dist = path.join(output, 'fixture-dist');
await writeFile(
  path.join(output, '.env.production'),
  'VITE_FAMILY_COMPLETE_PLANNER_QUALIFICATION=local-complete-v1\nVITE_DATA_PLANE=supabase\nVITE_SUPABASE_URL=' +
    f.api +
    '\nVITE_SUPABASE_ANON_KEY=' +
    f.anon_key +
    '\n',
  { mode: 0o600 }
);
process.chdir(client);
await build({
  configFile: false,
  root: client,
  envDir: output,
  mode: 'production',
  plugins: [
    react(),
    VitePWA({ injectRegister: false, registerType: 'prompt', workbox: { globPatterns: [], navigateFallback: null } }),
  ],
  resolve: {
    alias: [
      rtlTextAlias,
      plyrSpriteAlias,
      {
        find: /^@family\/backend\/supabase\/(.+)$/,
        replacement: path.join(root, 'family-backend/src/data/supabase/$1.ts'),
      },
    ],
  },
  define: {
    __TREK_UI_VERSION__: JSON.stringify(JSON.parse(await readFile(path.join(client, 'package.json'), 'utf8')).version),
    __FAMILY_MAPLIBRE_ONLY__: 'true',
    __FAMILY_MEXICO_PREVIEW_TRIP__: 'null',
    __FAMILY_HOSTED_DEVICE_RECOVERY__: 'false',
    'import.meta.env.VITE_DATA_PLANE': JSON.stringify('supabase'),
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(f.api),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(f.anon_key),
  },
  build: {
    outDir: dist,
    emptyOutDir: false,
    rolldownOptions: { input: path.join(client, 'tests/browser/planner-authority/index.html') },
  },
});
await copyFile(path.join(dist, 'tests/browser/planner-authority/index.html'), path.join(dist, 'index.html'));
const server = await preview({
  configFile: false,
  root: client,
  envDir: output,
  build: { outDir: dist },
  preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false },
});
const site = 'http://127.0.0.1:' + server.httpServer.address().port;
const cases = [],
  outside = [],
  errors = [];
let browser;
const record = (profile, label) => {
  cases.push({ profile, label, passed: true });
  process.stdout.write(profile + ': ' + label + '\n');
};
const code = (secret) => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.toUpperCase().replace(/=+$/, '')) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const bytes = Buffer.from(bits.match(/.{8}/g).map((n) => parseInt(n, 2)));
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const value = createHmac('sha1', bytes).update(time).digest(),
    offset = value.at(-1) & 15;
  return String((value.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
};
const invoke = (page, method, ...args) =>
  page.evaluate(async ({ method, args }) => globalThis.plannerAuthority[method](...args), { method, args });
const model = (page) => invoke(page, 'model');
const blockedProviders = [],
  apiFailures = [];
let activePage;
const documentFor = (state, id) =>
  state.reservations.find((r) => r.family_transport_document?.document.reservation_id === id)?.family_transport_document
    .document;
const saved = async (page) => {
  await page.getByRole('button', { name: 'Save transport', exact: true }).click();
  await expect(page.getByLabel('Booking notes', { exact: true })).toHaveCount(0, { timeout: 30000 });
};
const openEdited = async (page, title) => {
  await page.getByRole('button', { name: 'Transports', exact: true }).click();
  await page.getByText(title, { exact: true }).first().click();
  await page
    .getByRole('dialog', { name: title, exact: true })
    .getByRole('button', { name: 'Edit', exact: true })
    .click();
  await expect(page.getByLabel('Booking notes', { exact: true })).toBeVisible({ timeout: 20000 });
};
const writes = [],
  statuses = [],
  contexts = [];
let phase = 'initial';
const setupContext = async (profile, label) => {
  const context = await browser.newContext({
    viewport: profile === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
    isMobile: profile === 'phone',
    hasTouch: profile === 'phone',
    serviceWorkers: 'block',
  });
  contexts.push(context);
  const phases = new WeakMap();
  context.on('request', (request) => phases.set(request, phase));
  await context.route('**/*', async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (![site, f.api].includes(url.origin)) {
      blockedProviders.push({ profile, origin: url.origin });
      await route.abort('blockedbyclient');
      return;
    }
    if (url.origin === f.api && request.method() === 'POST' && url.pathname.startsWith('/rest/v1/rpc/')) {
      const name = url.pathname.split('/').at(-1),
        data = request.postDataJSON();
      if (/^(save|propose|review|create|cancel)_/.test(name) || data?.p_cancel === true)
        writes.push({ profile, label, phase: phases.get(request), name, body: data });
    }
    await route.continue();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push({ profile, label, phase, message: e.message }));
  page.on('response', (response) => {
    const url = new URL(response.url());
    if (url.origin !== f.api) return;
    const entry = {
      profile,
      label,
      phase: phases.get(response.request()),
      path: url.pathname,
      status: response.status(),
    };
    statuses.push(entry);
    if (response.status() >= 400) apiFailures.push(entry);
  });
  return { page, context };
};
const load = async (page, actor, trip, published = true) => {
  await page.goto(site + '/login');
  await page.waitForFunction(() => globalThis.plannerAuthority?.ready, undefined, { timeout: 45000 });
  await page.locator('input[type=email]').fill(actor.email);
  await page.locator('input[type=password]').fill(actor.password);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  const factor = page.locator('input[autocomplete=one-time-code]');
  await expect(factor).toBeVisible({ timeout: 30000 });
  await factor.fill(code(actor.secret));
  await page.locator('button[type=submit]').click();
  await expect(factor).toHaveCount(0, { timeout: 30000 });
  await expect(page).not.toHaveURL(/\/login(?:[?#]|$)/, { timeout: 30000 });
  await page.goto(site + '/trips/' + trip);
  await page.waitForFunction(() => globalThis.plannerAuthority?.ready);
  if (published) await expect.poll(async () => (await model(page)).publication, { timeout: 45000 }).toBe(true);
};
const logout = async (page) => {
  await invoke(page, 'signout');
  await expect.poll(() => page.url(), { timeout: 30000 }).toContain('/login');
  await expect(page.getByLabel('Booking notes', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Stay notes', { exact: true })).toHaveCount(0);
};
const workspace = async (page) => {
  await page.getByRole('button', { name: 'Lodgings · Trash · Family review', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Active lodgings', exact: true })).toBeVisible();
};
const closeWorkspace = (page) =>
  page
    .getByRole('dialog', { name: 'Lodgings', exact: true })
    .getByRole('button', { name: 'Close', exact: true })
    .click();
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  for (const profile of ['desktop', 'phone']) {
    const actor = f.actors[profile],
      trip = actor.config.trip_id;
    phase = profile + ':owner';
    const main = await setupContext(profile, 'main'),
      page = main.page;
    activePage = page;
    await load(page, actor, trip);
    const original = await model(page),
      originalStay = original.stays.familyLodgings.stays.find((s) => s.calendar.stay_id === actor.config.stay_id);
    assert.equal(original.trip.family_uuid, trip);
    record(profile, 'ordinary owner sign-in publishes the complete protected Trip');
    await openEdited(page, 'Normalized native flight');
    await page.getByLabel('Booking notes', { exact: true }).fill('Private unsaved owner draft');
    const unsaved = writes.length;
    await logout(page);
    assert.equal(writes.length, unsaved);
    record(profile, 'global logout closes an actual native editor without writing its unsaved private draft');

    phase = profile + ':child';
    await load(page, actor.child, trip);
    assert.equal((await model(page)).trip.family_uuid, trip);
    await page.getByRole('button', { name: 'Transports', exact: true }).click();
    await page.getByText('Normalized native flight', { exact: true }).first().click();
    const detail = page.getByRole('dialog', { name: 'Normalized native flight', exact: true });
    await expect(detail).toBeVisible();
    await expect(detail.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: profile === 'phone' ? 'Add transport' : 'Transport', exact: true })
    ).toHaveCount(0);
    await detail.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Plan', exact: true }).first().click();
    await expect(page.getByRole('button', { name: 'Choose dates', exact: true })).toHaveCount(0);
    record(
      profile,
      'travelling child reads transport details while direct transport and date controls remain unavailable'
    );

    await workspace(page);
    const lodging = page
      .getByRole('region', { name: 'Active lodgings', exact: true })
      .getByRole('article')
      .filter({ hasText: 'Day 1 – Day 3' });
    await lodging.getByRole('button', { name: 'Edit Synthetic lodging', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Edit lodging', exact: true })).toBeVisible();
    await page.getByLabel('Stay notes', { exact: true }).fill('Actual child proposed lodging');
    await page.getByLabel('Save as', { exact: true }).selectOption('direct');
    const denied = writes.length;
    await page.getByRole('button', { name: 'Save lodging', exact: true }).click();
    await expect(
      page.getByText('You cannot publish this lodging directly. Choose Propose for Family review if available.', {
        exact: true,
      })
    ).toBeVisible();
    assert.equal(writes.length, denied);
    assert.equal((await model(page)).rows.length, 0);
    assert.equal(
      (await model(page)).stays.familyLodgings.stays.find((s) => s.calendar.stay_id === actor.config.stay_id).fields
        .notes,
      originalStay.fields.notes
    );
    record(
      profile,
      'backend-observed admission refuses child direct lodging publication before retaining or sending a command'
    );
    await page.getByLabel('Save as', { exact: true }).selectOption('propose');
    await page.getByRole('button', { name: 'Save lodging', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Edit lodging', exact: true })).toHaveCount(0, { timeout: 30000 });
    await expect(
      page.getByText('Proposed for Family review. The published itinerary is unchanged.', { exact: true })
    ).toBeVisible();
    let state = await model(page);
    assert.equal(
      state.stays.familyLodgings.stays.find((s) => s.calendar.stay_id === actor.config.stay_id).fields.notes,
      originalStay.fields.notes
    );
    assert.equal(state.rows.length, 0);
    record(
      profile,
      'child proposal saves through the real App while published lodging and independent hotel facts stay unchanged'
    );
    await page
      .getByRole('region', { name: 'Family lodging proposals', exact: true })
      .getByRole('button', { name: 'View proposal', exact: true })
      .click();
    await expect(page.getByRole('region', { name: 'Review lodging proposal', exact: true })).toContainText(
      'Actual child proposed lodging'
    );
    await expect(page.getByRole('button', { name: 'Approve full lodging proposal', exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Family review note', { exact: true })).toBeDisabled();
    record(profile, 'proposal author sees the complete proposal but cannot approve it');
    await logout(page);

    phase = profile + ':owner-review';
    await load(page, actor, trip);
    await workspace(page);
    await page
      .getByRole('region', { name: 'Family lodging proposals', exact: true })
      .getByRole('button', { name: 'Review proposal', exact: true })
      .click();
    await page.getByLabel('Family review note', { exact: true }).fill('Owner reviewed actual App proposal');
    await page.getByRole('button', { name: 'Approve full lodging proposal', exact: true }).click();
    await expect(
      page.getByText('The full lodging proposal was approved. The current planner is refreshed.', { exact: true })
    ).toBeVisible({ timeout: 30000 });
    state = await model(page);
    const approved = state.stays.familyLodgings.stays.find((s) => s.calendar.stay_id === actor.config.stay_id);
    assert.equal(approved.fields.notes, 'Actual child proposed lodging');
    assert.equal(approved.calendar.stay_id, originalStay.calendar.stay_id);
    assert.equal(approved.calendar.dates.arrival.id, originalStay.calendar.dates.arrival.id);
    assert.deepEqual(approved.booking, originalStay.booking);
    assert.equal(approved.fields.check_in_window_end_day_offset, 1);
    assert.equal(state.rows.length, 0);
    record(
      profile,
      'owner approval publishes the full child proposal while retaining lodging/day identities and independent hotel facts'
    );
    await closeWorkspace(page);

    phase = profile + ':concurrent';
    await openEdited(page, 'Normalized native flight');
    await page.getByLabel('Booking notes', { exact: true }).fill('Stale owner draft must not overwrite');
    const peer = await setupContext(profile, 'peer');
    await load(peer.page, actor, trip);
    await openEdited(peer.page, 'Normalized native flight');
    await peer.page.getByLabel('Booking notes', { exact: true }).fill('Concurrent current owner note');
    await saved(peer.page);
    assert.equal(
      documentFor(await model(peer.page), actor.config.normalized_id).header.notes,
      'Concurrent current owner note'
    );
    phase = profile + ':stale';
    await page.getByRole('button', { name: 'Save transport', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry original transport save', exact: true })).toBeEnabled({
      timeout: 30000,
    });
    await expect(page.getByLabel('Booking notes', { exact: true })).toBeDisabled();
    await expect(page.getByLabel('Booking notes', { exact: true })).toHaveValue('Stale owner draft must not overwrite');
    const retained = (await model(page)).rows;
    assert.equal(retained.length, 1);
    assert.equal(
      documentFor(await model(peer.page), actor.config.normalized_id).header.notes,
      'Concurrent current owner note'
    );
    record(
      profile,
      'a second real owner session commits; the original stale native form is refused and retained without overwriting it'
    );
    await page.getByRole('button', { name: 'Cancel original booking save…', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click();
    await expect(page.getByLabel('Booking notes', { exact: true })).toHaveCount(0, { timeout: 30000 });
    assert.equal((await model(page)).rows.length, 0);
    assert.equal(
      documentFor(await model(page), actor.config.normalized_id).header.notes,
      'Concurrent current owner note'
    );
    record(
      profile,
      'explicit cancellation settles the stale original and refreshes the actual App with the current owner edit'
    );
    await peer.context.close();
    await logout(page);

    phase = profile + ':foreign';
    const stranger = f.actors[profile === 'desktop' ? 'phone' : 'desktop'];
    await load(page, stranger, trip, false);
    await expect.poll(async () => (await model(page)).readProblem, { timeout: 45000 }).not.toBeNull();
    assert.equal((await model(page)).publication, false);
    await expect(page.getByText('Actual child proposed lodging', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Booking notes', { exact: true })).toHaveCount(0);
    record(profile, 'a real foreign-Family sign-in cannot publish or expose the other Family Trip');
    await logout(page);

    phase = profile + ':revoked';
    await load(page, actor, trip);
    const revoker = await setupContext(profile, 'revoker');
    await load(revoker.page, actor, trip);
    await logout(revoker.page); // Ordinary global logout revokes both real sessions.
    await page.reload();
    await expect(page.getByText('Could not start the app', { exact: true })).toBeVisible({ timeout: 45000 });
    await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeVisible();
    await expect(page.getByText('Actual child proposed lodging', { exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Booking notes', { exact: true })).toHaveCount(0);
    assert.equal((await model(page)).publication, false);
    assert.equal((await model(page)).trip, null);
    assert.ok(
      apiFailures.some(
        (entry) =>
          entry.profile === profile &&
          entry.phase === profile + ':revoked' &&
          entry.path === '/rest/v1/rpc/get_my_auth_bootstrap' &&
          entry.status === 403
      )
    );
    record(
      profile,
      'cold actual App startup blocks a revoked session with retry guidance and no private Trip publication'
    );
    await page.getByRole('button', { name: 'Log out', exact: true }).click();
    await expect.poll(() => page.url(), { timeout: 30000 }).toContain('/login');
    phase = profile + ':reauthenticated';
    await load(page, actor, trip);
    assert.equal((await model(page)).trip.family_uuid, trip);
    assert.equal(
      documentFor(await model(page), actor.config.normalized_id).header.notes,
      'Concurrent current owner note'
    );
    record(
      profile,
      'the blocked-startup logout control enables a fresh real MFA sign-in and complete private Trip recovery'
    );
    await logout(page);
    await page.screenshot({ path: path.join(output, profile + '-authority-login.png') });
    await revoker.context.close();
    await main.context.close();
  }
  assert.deepEqual(errors, []);
  const unexpected = apiFailures.filter(
    (entry) =>
      !(
        (/:(stale|foreign|revoked)$/.test(entry.phase ?? '') &&
          [400, 401, 403, 404, 409].includes(entry.status) &&
          (entry.path.startsWith('/rest/v1/rpc/') || entry.path === '/auth/v1/token')) ||
        (entry.phase === entry.profile + ':revoked' && entry.path === '/auth/v1/logout' && entry.status === 403)
      )
  );
  assert.deepEqual(unexpected, []);
  const inputs = {};
  const digestNow = createHash('sha256');
  for (const file of files) {
    const bytes = await readFile(path.join(root, file));
    inputs[file] = hash(bytes);
    digestNow.update(file + '\0');
    digestNow.update(bytes);
  }
  assert.equal(digestNow.digest('hex'), applicationInputsSha256);
  for (const [name, sha] of Object.entries(sources))
    assert.equal(hash(await readFile(path.join(root, name))), sha, name);
  const compiled = {};
  for (const name of await readdir(dist, { recursive: true }))
    if (typeof name === 'string' && name.endsWith('.js')) compiled[name] = hash(await readFile(path.join(dist, name)));
  await writeFile(path.join(output, 'verified-application-inputs-private.json'), JSON.stringify(inputs));
  await writeFile(
    path.join(output, 'browser-proof.json'),
    JSON.stringify(
      {
        format: 'family-planner-authority-browser-proof.v1',
        passed: cases.length,
        failed: 0,
        skipped: 0,
        cases,
        real_Auth_PostgREST: true,
        real_IndexedDB: true,
        real_Web_Locks: true,
        full_main_App: true,
        default_App_qualified: false,
        source_sha256: sources,
        application_inputs_sha256: applicationInputsSha256,
        compiled_artifacts_sha256: compiled,
        blockedProviders,
        apiFailures,
        unexpected_origins: outside,
        uncaught_errors: errors,
        expected_API_refusals: apiFailures,
        actual_write_requests: writes.map(({ profile, label, phase, name }) => ({ profile, label, phase, name })),
        hosted_mutations: 0,
      },
      null,
      2
    ) + '\n'
  );
  process.stdout.write(JSON.stringify({ passed: cases.length, failed: 0, skipped: 0, hosted_mutations: 0 }) + '\n');
} catch (error) {
  if (activePage) {
    await activePage.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }).catch(() => {});
    await writeFile(
      path.join(output, 'failure-diagnostics-private.json'),
      JSON.stringify(
        {
          errors,
          apiFailures,
          blockedProviders,
          actual_writes: writes.map(({ profile, label, phase, name }) => ({ profile, label, phase, name })),
          body: await activePage
            .locator('body')
            .innerText()
            .catch(() => null),
          buttons: await activePage
            .getByRole('button')
            .evaluateAll((nodes) => nodes.map((n) => ({ name: n.getAttribute('aria-label'), text: n.textContent })))
            .catch(() => []),
        },
        null,
        2
      )
    );
  }
  throw error;
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}

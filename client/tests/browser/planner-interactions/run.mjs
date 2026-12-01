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
assert.match(input ?? '', /^\/private\/tmp\/family-planner-interactions-browser-[^/]+\/browser-fixture-private\.json$/);
assert.equal(await realpath(input), input);
const info = await stat(input);
assert.equal(info.uid, process.getuid());
assert.equal(info.mode & 0o077, 0);
const f = JSON.parse(await readFile(input, 'utf8')),
  output = path.dirname(input);
assert.equal(f.format, 'family-planner-interactions-browser-fixture.v1');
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
  'client/tests/browser/planner-interactions/app.tsx',
  'client/tests/browser/planner-interactions/index.html',
  'client/tests/browser/planner-interactions/run.mjs',
  'supabase/tests/planner_interactions_browser.py',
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
    rolldownOptions: { input: path.join(client, 'tests/browser/planner-interactions/index.html') },
  },
});
await copyFile(path.join(dist, 'tests/browser/planner-interactions/index.html'), path.join(dist, 'index.html'));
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
  page.evaluate(async ({ method, args }) => globalThis.plannerInteractions[method](...args), { method, args });
const model = (page) => invoke(page, 'model');
const credentials = (actor) => ({
  email: actor.email,
  password: actor.password,
  factor: actor.factor,
  code: code(actor.secret),
});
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
const faults = [],
  sent = [];
const created = [];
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
        serviceWorkers: 'block',
      });
    let loseSave = false;
    await context.route('**/*', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (![site, f.api].includes(url.origin)) {
        blockedProviders.push({ profile, origin: url.origin });
        await route.abort('blockedbyclient');
        return;
      }
      if (
        url.origin === f.api &&
        url.pathname.endsWith('/save_family_transport_document_v1') &&
        request.method() === 'POST'
      ) {
        sent.push({ profile, command: request.postDataJSON() });
        if (loseSave) {
          loseSave = false;
          const response = await route.fetch();
          assert.equal(response.status(), 200);
          faults.push({ profile, kind: 'real-committed-reply-lost' });
          await route.abort('failed');
          return;
        }
      }
      await route.continue();
    });
    const page = await context.newPage();
    activePage = page;
    page.on('pageerror', (e) => errors.push({ profile, message: e.message }));
    page.on('response', (response) => {
      if (response.url().startsWith(f.api) && response.status() >= 400)
        apiFailures.push({ profile, path: new URL(response.url()).pathname, status: response.status() });
    });
    await page.goto(site + '/login');
    await page.waitForFunction(() => globalThis.plannerInteractions?.ready, undefined, { timeout: 45000 });
    await invoke(page, 'signin', credentials(actor));
    await page.goto(site + '/trips/' + actor.config.trip_id);
    await page.waitForFunction(() => globalThis.plannerInteractions?.ready);
    await expect.poll(async () => (await model(page)).publication, { timeout: 45000 }).toBe(true);
    let state = await model(page);
    const dayIds = state.days.map((d) => d.id),
      stay = state.stays.familyLodgings.stays.find((s) => s.calendar.stay_id === actor.config.stay_id),
      original = documentFor(state, actor.config.normalized_id);
    record(profile, 'actual protected App loads complete undated planner and independent lodging/transport facts');
    await openEdited(page, 'Normalized native flight');
    const departure = page
      .getByRole('group', { name: 'Leg 1', exact: true })
      .getByRole('group', { name: 'Departure', exact: true });
    await expect(departure.getByLabel('Local time', { exact: true })).toHaveValue('13:00:00.123456');
    await page.getByLabel('Booking notes', { exact: true }).fill('Actual planner transport note');
    await saved(page);
    state = await model(page);
    assert.deepEqual(documentFor(state, actor.config.normalized_id), {
      ...original,
      header: { ...original.header, notes: 'Actual planner transport note' },
    });
    record(
      profile,
      'actual transport card/detail/editor saves a note while preserving exact clocks, routes and source observations'
    );
    await page.getByRole('button', { name: profile === 'phone' ? 'Add transport' : 'Transport', exact: true }).click();
    await page.getByLabel('Transport title', { exact: true }).fill('Actual relative transport');
    await page
      .getByRole('group', { name: 'Stop 1', exact: true })
      .getByLabel('Stop name', { exact: true })
      .fill('Numbered departure');
    await page
      .getByRole('group', { name: 'Stop 2', exact: true })
      .getByLabel('Stop name', { exact: true })
      .fill('Numbered arrival');
    const dep = page
      .getByRole('group', { name: 'Leg 1', exact: true })
      .getByRole('group', { name: 'Departure', exact: true });
    await dep.getByLabel('Date basis', { exact: true }).selectOption('day');
    await dep.getByLabel('Trip day', { exact: true }).selectOption({ label: 'Day 2 · dates not chosen' });
    await dep.getByLabel('Local time', { exact: true }).fill('09:10:11.123456');
    await dep.getByLabel('Time zone', { exact: true }).fill('Asia/Tokyo');
    await saved(page);
    state = await model(page);
    const relative = state.reservations.find((r) => r.title === 'Actual relative transport').family_transport_document
      .document;
    created.push(relative.reservation_id);
    assert.equal(relative.schedule.legs[0].departure.date.observed_civil_day, null);
    assert.equal(relative.schedule.legs[0].departure.utc_offset_seconds, null);
    record(
      profile,
      'native transport creation preserves a selected numbered day and microseconds without inventing dates or offsets'
    );
    await page.getByRole('button', { name: 'Plan', exact: true }).first().click();
    await page.getByRole('button', { name: 'Choose dates', exact: true }).click();
    await page.getByRole('button', { name: 'Enter date manually', exact: true }).click();
    await page.getByRole('textbox', { name: 'Enter date manually', exact: true }).fill('2027-06-10');
    await page.getByRole('textbox', { name: 'Enter date manually', exact: true }).press('Enter');
    await page.getByRole('button', { name: 'Save dates', exact: true }).click();
    await expect.poll(async () => (await model(page)).trip?.start_date, { timeout: 30000 }).toBe('2027-06-10');
    state = await model(page);
    assert.deepEqual(
      state.days.map((d) => d.id),
      dayIds
    );
    assert.deepEqual(
      state.days.map((d) => d.date),
      ['2027-06-10', '2027-06-11', '2027-06-12']
    );
    const current = state.stays.familyLodgings.stays.find((s) => s.calendar.stay_id === actor.config.stay_id);
    assert.equal(current.calendar.dates.arrival.id, stay.calendar.dates.arrival.id);
    assert.equal(current.calendar.dates.arrival.civil_day, '2027-06-10');
    assert.deepEqual(current.booking, stay.booking);
    const observed = documentFor(state, relative.reservation_id);
    assert.equal(observed.schedule.legs[0].departure.date.observed_civil_day, '2027-06-11');
    assert.equal(observed.schedule.legs[0].departure.local_time, '09:10:11.123456');
    assert.equal(observed.schedule.legs[0].departure.utc_offset_seconds, null);
    record(
      profile,
      'date assignment preserves day/stay identities, independent hotel dates and relative transport clocks while resolving the selected day'
    );
    await openEdited(page, 'Normalized native flight');
    await page.getByLabel('Booking notes', { exact: true }).fill('Committed actual App lost reply');
    loseSave = true;
    const previous = faults.length;
    await page.getByRole('button', { name: 'Save transport', exact: true }).click();
    await expect.poll(() => faults.length).toBe(previous + 1);
    await expect(page.getByRole('button', { name: 'Retry original transport save', exact: true })).toBeEnabled({
      timeout: 30000,
    });
    const retained = (await model(page)).rows;
    assert.equal(retained.length, 1);
    const beforeSaves = sent.length;
    await page.reload();
    await page.waitForFunction(() => globalThis.plannerInteractions?.ready);
    await expect(page.getByRole('button', { name: 'Check retained booking save', exact: true })).toBeEnabled({
      timeout: 45000,
    });
    await page.getByRole('button', { name: 'Check retained booking save', exact: true }).click();
    await expect.poll(async () => (await model(page)).rows.length, { timeout: 30000 }).toBe(0);
    await expect.poll(async () => (await model(page)).publication, { timeout: 30000 }).toBe(true);
    assert.equal(sent.length, beforeSaves);
    assert.equal(
      documentFor(await model(page), actor.config.normalized_id).header.notes,
      'Committed actual App lost reply'
    );
    record(
      profile,
      'cold actual App recovery checks a lost committed reply and refreshes the complete planner without a duplicate save'
    );
    await page.screenshot({ path: path.join(output, profile + '-planner-interactions.png') });
    await invoke(page, 'signout');
    await expect.poll(() => page.url()).toContain('/login');
    await context.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(apiFailures, []);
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
        format: 'family-planner-interactions-browser-proof.v1',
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
        created_bookings: created,
        faults,
        original_save_requests: sent.length,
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
          faults,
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

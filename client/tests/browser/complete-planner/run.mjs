// Compiled complete document protocol harness and product recovery -> real SDK -> owned local services.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../../../..', import.meta.url)),
  client = path.join(root, 'client');
const input = process.argv[2];
assert.match(input ?? '', /^\/private\/tmp\/family-complete-planner-browser-[^/]+\/browser-fixture-private\.json$/);
assert.equal(await realpath(input), input);
const info = await stat(input);
assert.equal(info.uid, process.getuid());
assert.equal(info.mode & 0o077, 0);
const f = JSON.parse(await readFile(input, 'utf8')),
  output = path.dirname(input);
assert.equal(f.format, 'family-complete-planner-browser-fixture.v1');
assert.equal(f.schema, 210);
assert.match(f.nonce, /^[a-f0-9]{32}$/);
assert.match(f.api, /^http:\/\/127\.0\.0\.1:59[89][0-9][0-9]$/);
assert.ok(Number(new URL(f.api).port) >= 59840 && Number(new URL(f.api).port) <= 59950);
const require = createRequire(path.join(client, 'package.json'));
const { build, preview } = await import(require.resolve('vite'));
const react = (await import(require.resolve('@vitejs/plugin-react'))).default;
const { chromium, expect } = require('@playwright/test');
const { rtlTextAlias, plyrSpriteAlias } = await import(path.join(client, 'rtlTextAlias.js'));
const hash = (v) => createHash('sha256').update(v).digest('hex');
const sources = {};
for (const name of [
  'client/tests/browser/complete-planner/fixture.tsx',
  'client/tests/browser/complete-planner/index.html',
  'client/tests/browser/complete-planner/run.mjs',
  'supabase/tests/complete_planner_browser.py',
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
  plugins: [react()],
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
    rolldownOptions: { input: path.join(client, 'tests/browser/complete-planner/index.html') },
  },
});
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
  errors = [],
  faults = [];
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
  page.evaluate(async ({ method, args }) => globalThis.transportNative[method](...args), { method, args });
const model = (page) => invoke(page, 'model');
const credentials = (actor) => ({
  email: actor.email,
  password: actor.password,
  factor: actor.factor,
  code: code(actor.secret),
});
const boot = async (page, config, actor, signin = false) => {
  await page.goto(site + '/tests/browser/complete-planner/index.html');
  await page.waitForFunction(() => globalThis.transportNative?.ready, undefined, { timeout: 45000 });
  await invoke(page, 'boot', config, signin ? credentials(actor) : undefined);
};
const newForm = async (page, title) => {
  await page.getByRole('button', { name: 'New transport', exact: true }).click();
  await page.getByLabel('Transport title', { exact: true }).fill(title);
  await page
    .getByRole('group', { name: 'Stop 1', exact: true })
    .getByLabel('Stop name', { exact: true })
    .fill('From browser');
  await page
    .getByRole('group', { name: 'Stop 2', exact: true })
    .getByLabel('Stop name', { exact: true })
    .fill('To browser');
};
const saved = async (page) => {
  await page.getByRole('button', { name: 'Save transport', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30000 });
};
const documentFor = (m, id) =>
  m.reservations.find((r) => r.family_transport_document?.document.reservation_id === id)?.family_transport_document
    .document;
const created = [];
const catalogFailures = [];
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  for (const profile of ['desktop', 'phone']) {
    const actor = f.actors[profile],
      config = { ...actor.config, user_id: actor.id, family_id: actor.family, person_id: actor.person, profile };
    const context = await browser.newContext({
      viewport: profile === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      isMobile: profile === 'phone',
      hasTouch: profile === 'phone',
      serviceWorkers: 'block',
    });
    let failure = null,
      saves = 0,
      cancels = 0,
      conversions = 0;
    await context.route('**/*', async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (![site, f.api].includes(url.origin)) {
        outside.push({ profile, origin: url.origin });
        await route.abort('blockedbyclient');
        return;
      }
      if (url.origin === f.api && req.method() === 'POST') {
        const body = req.postDataJSON();
        if (url.pathname.endsWith('/save_family_transport_document_v1')) {
          saves++;
          if (failure === 'block') {
            failure = null;
            faults.push({ profile, kind: 'save-not-sent' });
            await route.abort('failed');
            return;
          }
          if (failure === 'drop') {
            failure = null;
            const response = await route.fetch();
            assert.equal(response.status(), 200);
            faults.push({ profile, kind: 'save-reply-lost' });
            await route.abort('failed');
            return;
          }
        }
        if (url.pathname.endsWith('/convert_family_transport_document_v1')) {
          conversions++;
          if (failure === 'convert-drop') {
            failure = null;
            const response = await route.fetch();
            assert.equal(response.status(), 200);
            faults.push({ profile, kind: 'conversion-reply-lost' });
            await route.abort('failed');
            return;
          }
        }
        if (url.pathname.endsWith('/get_family_transport_document_outcome_v1') && body.p_cancel === true) {
          cancels++;
          if (failure === 'cancel-drop') {
            failure = null;
            const response = await route.fetch();
            assert.equal(response.status(), 200);
            faults.push({ profile, kind: 'cancel-reply-lost' });
            await route.abort('failed');
            return;
          }
        }
      }
      await route.continue();
    });
    const page = await context.newPage();
    page.on('response', async (response) => {
      const url = new URL(response.url());
      if (url.origin === f.api && /^\/rest\/v1\/(airports|airlines|places)$/.test(url.pathname) && !response.ok())
        catalogFailures.push({ profile, path: url.pathname, status: response.status(), body: await response.json() });
    });
    page.on('pageerror', (e) => errors.push({ profile, message: e.message }));
    await boot(page, config, actor, true);
    await expect(page.getByRole('button', { name: 'New transport', exact: true })).toBeEnabled({ timeout: 30000 });
    assert.equal((await model(page)).automated, false);
    record(profile, 'real Auth/TOTP and complete cohort enable only the explicit manual candidate');
    const paired = (await model(page)).stays;
    assert.ok(paired?.familyLodgings);
    const stay = paired.accommodations.find((row) => row.family_lodging.calendar.stay_id === config.stay_id);
    assert.ok(stay);
    assert.equal(stay.check_in, '22:00:01');
    assert.equal(stay.family_lodging.fields.check_in_window_end_day_offset, 1);
    assert.equal(stay.family_lodging.fields.time_zone, 'America/Mexico_City');
    assert.ok(paired.unplacedStayIds.includes(config.off_calendar_id));
    assert.ok(paired.familyLodgings.stays.some((row) => row.calendar.stay_id === config.off_calendar_id));
    record(
      profile,
      'ordinary planner bootstrap publishes numbered lodgings, full clocks, independent bookings and explicit off-calendar stays together with V3 transports'
    );
    await page.getByRole('button', { name: 'Lodgings · Trash · Family review', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Active lodgings', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Edit / }).first()).toBeEnabled({ timeout: 30000 });
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    record(
      profile,
      'shared lodging workspace obtains compatible complete choices on a Trip containing normalized transports'
    );
    const original = documentFor(await model(page), config.normalized_id);
    assert.ok(original);
    await page.getByRole('button', { name: 'Edit Normalized native flight', exact: true }).click();
    await expect(page.getByLabel('Booking notes', { exact: true })).toBeVisible();
    const leg = page.getByRole('group', { name: 'Leg 1', exact: true }),
      departure = leg.getByRole('group', { name: 'Departure', exact: true });
    await expect(departure.getByLabel('Local time', { exact: true })).toHaveValue('13:00:00.123456');
    await expect(departure.getByLabel('UTC offset', { exact: true })).toHaveValue('-04:00');
    await page.getByLabel('Booking notes', { exact: true }).fill('Native edited note');
    await page.screenshot({ path: path.join(output, profile + '-native-transport-editor.png') });
    await saved(page);
    let now = documentFor(await model(page), config.normalized_id);
    assert.deepEqual(now, { ...original, header: { ...original.header, notes: 'Native edited note' } });
    record(
      profile,
      'the actual native shell saves a note while preserving microseconds, offsets, identities and route facts'
    );
    await page.getByRole('button', { name: 'Edit Normalized native flight', exact: true }).click();
    await page.getByLabel('Catalog search', { exact: true }).fill('Native browser');
    await page.getByRole('button', { name: 'Search catalog', exact: true }).click();
    await page.getByRole('button', { name: /^Add Native browser airport.*to choices$/ }).click();
    await page
      .getByRole('group', { name: 'Stop 1', exact: true })
      .getByLabel('Stop source', { exact: true })
      .selectOption({ label: 'Native browser airport · airport' });
    await page.getByLabel('Catalog kind', { exact: true }).selectOption('place');
    await page.getByRole('button', { name: 'Search catalog', exact: true }).click();
    await page.getByRole('button', { name: /^Add Native browser place.*to choices$/ }).click();
    await page
      .getByRole('group', { name: 'Stop 2', exact: true })
      .getByLabel('Stop source', { exact: true })
      .selectOption({ label: 'Native browser place · place' });
    await page.getByLabel('Catalog kind', { exact: true }).selectOption('airline');
    await page.getByRole('button', { name: 'Search catalog', exact: true }).click();
    await page.getByRole('button', { name: /^Add Native browser airline.*to choices$/ }).click();
    await page
      .getByRole('group', { name: 'Leg 1', exact: true })
      .getByLabel('Carrier source', { exact: true })
      .selectOption({ label: 'Native browser airline' });
    await saved(page);
    now = documentFor(await model(page), config.normalized_id);
    assert.equal(now.route.endpoints[0].name, 'Native browser airport');
    assert.equal(now.route.legs[0].carrier_name, 'Native browser airline');
    record(profile, 'actual airport, place and airline observations save through the complete writer');
    await newForm(page, 'Native created undated');
    const dep = page
      .getByRole('group', { name: 'Leg 1', exact: true })
      .getByRole('group', { name: 'Departure', exact: true });
    await dep.getByLabel('Date basis', { exact: true }).selectOption('day');
    await dep.getByLabel('Local time', { exact: true }).fill('09:10:11.123456');
    await dep.getByLabel('Time zone', { exact: true }).fill('Asia/Tokyo');
    await saved(page);
    let m = await model(page),
      made = m.reservations.find((r) => r.title === 'Native created undated').family_transport_document.document;
    created.push(made.reservation_id);
    assert.equal(made.schedule.legs[0].departure.date.observed_civil_day, null);
    assert.equal(made.schedule.legs[0].departure.utc_offset_seconds, null);
    assert.ok(m.days.every((d) => d.date === null));
    record(
      profile,
      'new native transport preserves an undated Trip day and exact independent clock without inventing an offset'
    );
    await page.getByRole('button', { name: 'Edit Legacy original route', exact: true }).click();
    await expect(page.getByRole('group', { name: 'Convert original transport', exact: true })).toBeVisible();
    assert.ok((await page.locator('pre').textContent()).includes('9007199254740993'));
    const beforeConversions = conversions;
    await page.getByRole('button', { name: 'Convert original booking', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'explain the chosen clocks' })).toBeVisible();
    assert.equal(conversions, beforeConversions);
    record(profile, 'legacy conversion shows exact original numeric text and requires review before executing');
    await page
      .getByLabel('Why these clocks were chosen', { exact: true })
      .fill('Dates and clocks will be agreed later; preserve the complete original.');
    await page.getByLabel('I reviewed the original booking and the chosen clocks.', { exact: true }).check();
    failure = 'convert-drop';
    await page.getByRole('button', { name: 'Convert original booking', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry original transport save', exact: true })).toBeEnabled({
      timeout: 30000,
    });
    const conversionRow = (await model(page)).rows[0];
    assert.ok(conversionRow);
    await invoke(page, 'flush');
    await boot(page, config, actor);
    await page.getByRole('button', { name: 'Check retained booking save', exact: true }).click();
    await expect(page.getByRole('button', { name: 'New transport', exact: true })).toBeEnabled({ timeout: 30000 });
    m = await model(page);
    assert.equal(conversions, beforeConversions + 1);
    assert.equal(m.rows.length, 0);
    const converted = m.reservations.find((r) => r.family_transport_conversion?.reservation_id === config.legacy_id);
    assert.ok(converted.family_transport_conversion.original_json.includes('9007199254740993'));
    record(profile, 'cold product recovery checks a lost conversion and fully refreshes without converting twice');
    await newForm(page, 'Native lost save');
    failure = 'drop';
    await page.getByRole('button', { name: 'Save transport', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry original transport save', exact: true })).toBeEnabled({
      timeout: 30000,
    });
    await expect(page.getByLabel('Transport title', { exact: true })).toBeDisabled();
    const sent = saves,
      originalRow = (await model(page)).rows[0];
    assert.ok(originalRow);
    record(profile, 'a real lost save response freezes its original fields and leaves its original row retained');
    await page.getByRole('button', { name: 'Retry original transport save', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30000 });
    assert.equal(saves, sent);
    m = await model(page);
    assert.equal(m.rows.length, 0);
    created.push(
      m.reservations.find((r) => r.title === 'Native lost save').family_transport_document.document.reservation_id
    );
    record(profile, 'native Retry checks the committed original and refreshes without a second save');
    await page.getByRole('button', { name: 'Edit Normalized native flight', exact: true }).click();
    await page.getByLabel('Booking notes', { exact: true }).fill('Cancelled original must never publish');
    failure = 'block';
    await page.getByRole('button', { name: 'Save transport', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry original transport save', exact: true })).toBeEnabled({
      timeout: 30000,
    });
    const pending = (await model(page)).rows[0],
      exported = await invoke(page, 'exported');
    assert.ok(exported.rows.some((r) => r.id === pending.id));
    record(profile, 'an unsent native original remains unchanged and exportable');
    const beforeCancel = cancels;
    await page.getByRole('button', { name: 'Cancel original booking save…', exact: true }).click();
    await expect(page.getByRole('group', { name: 'Confirm cancellation of original save', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Keep original save', exact: true }).click();
    assert.equal(cancels, beforeCancel);
    record(profile, 'native cancellation requires explicit second confirmation and dismissal sends nothing');
    await page.getByRole('button', { name: 'Cancel original booking save…', exact: true }).click();
    failure = 'cancel-drop';
    await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry original cancellation', exact: true })).toBeVisible({
      timeout: 30000,
    });
    await boot(page, config, actor, true);
    const savesBeforeCancel = saves;
    await page.getByRole('button', { name: 'Retry original cancellation', exact: true }).click();
    await expect(page.getByRole('button', { name: 'New transport', exact: true })).toBeEnabled({ timeout: 30000 });
    assert.equal(saves, savesBeforeCancel);
    assert.equal(documentFor(await model(page), config.normalized_id).header.notes, 'Native edited note');
    record(profile, 'lost cancellation finishes after a new real sign-in without executing the cancelled desired edit');
    await page.getByRole('button', { name: 'Edit Normalized native flight', exact: true }).click();
    await page.getByLabel('Booking notes', { exact: true }).fill('Concurrent native decision');
    failure = 'block';
    await page.getByRole('button', { name: 'Save transport', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry original transport save', exact: true })).toBeEnabled({
      timeout: 30000,
    });
    const raced = (await model(page)).rows[0];
    await invoke(page, 'flush');
    const other = await context.newPage();
    other.on('pageerror', (e) => errors.push({ profile, message: e.message }));
    await boot(other, config, actor);
    await other.getByRole('button', { name: 'Cancel original booking save…', exact: true }).click();
    await Promise.all([
      page.getByRole('button', { name: 'Retry original transport save', exact: true }).click(),
      other.getByRole('button', { name: 'Confirm cancellation', exact: true }).click(),
    ]);
    await expect.poll(async () => (await model(page)).rows.length, { timeout: 30000 }).toBe(0);
    const terminal = (await model(page)).documentArchive.find((e) => e.id === raced.id);
    assert.ok(['committed', 'cancelled'].includes(terminal.state));
    await expect(other.getByRole('button', { name: 'New transport', exact: true })).toBeEnabled({ timeout: 30000 });
    if (await page.getByRole('button', { name: 'Close transport editor', exact: true }).count())
      await page.getByRole('button', { name: 'Close transport editor', exact: true }).click();
    await other.close();
    record(
      profile,
      'two real tabs serialize native Retry versus confirmed cancellation through original-operation Web Locks'
    );
    await boot(page, config, actor);
    await expect(page.getByRole('button', { name: 'New transport', exact: true })).toBeEnabled({ timeout: 30000 });
    await page.getByRole('button', { name: 'Edit Normalized native flight', exact: true }).click();
    await page.getByLabel('Booking notes', { exact: true }).fill('Stale native edit');
    const priorNote = documentFor(await model(page), config.normalized_id).header.notes;
    await invoke(page, 'appendDay');
    await page.getByRole('button', { name: 'Save transport', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry original transport save', exact: true })).toBeEnabled({
      timeout: 30000,
    });
    assert.equal(documentFor(await model(page), config.normalized_id).header.notes, priorNote);
    record(profile, 'a concurrent calendar change refuses the old observed edit and retains its fields');
    await page.getByRole('button', { name: 'Cancel original booking save…', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30000 });
    assert.equal((await model(page)).days.length, 4);
    record(profile, 'settling a stale original refreshes the complete current planner');
    await page.getByRole('button', { name: 'Edit Normalized native flight', exact: true }).click();
    await page.getByLabel('Booking notes', { exact: true }).fill('Private unsaved native field');
    await invoke(page, 'signout');
    await expect(page.getByLabel('Booking notes', { exact: true })).toHaveCount(0);
    record(profile, 'real global sign-out removes private fields from the open native shell');
    const child = actor.child,
      childConfig = { ...config, user_id: child.id, person_id: child.person };
    await boot(page, childConfig, child, true);
    await expect(page.getByRole('button', { name: 'New transport', exact: true })).toBeDisabled();
    assert.equal((await model(page)).automated, false);
    record(profile, 'a real proposer lacks direct manual actions and automated transit stays gated');
    const deniedWrites = saves;
    await invoke(page, 'forceOpen', config.normalized_id);
    await expect(page.getByRole('alert').filter({ hasText: /cannot be edited/ })).toBeVisible({ timeout: 30000 });
    assert.equal(saves, deniedWrites);
    assert.equal((await model(page)).rows.length, 0);
    record(profile, 'backend context authority refuses a forced denied opening before any save is retained or sent');
    assert.equal(
      await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth),
      true
    );
    assert.deepEqual((await model(page)).failures, []);
    assert.ok((await model(page)).locks);
    record(profile, 'desktop/phone entrypoints avoid raw legacy saves, fit the viewport and use real browser locks');
    await context.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
  const inputHashes = {};
  for (const file of files) {
    const data = await readFile(path.join(root, file));
    inputHashes[file] = hash(data);
  }
  const digestNow = createHash('sha256');
  for (const file of files) {
    digestNow.update(file + '\0');
    digestNow.update(await readFile(path.join(root, file)));
  }
  assert.equal(digestNow.digest('hex'), applicationInputsSha256);
  for (const [name, digest] of Object.entries(sources))
    assert.equal(hash(await readFile(path.join(root, name))), digest, name);
  const compiled = {};
  for (const name of await readdir(dist, { recursive: true }))
    if (typeof name === 'string' && name.endsWith('.js')) compiled[name] = hash(await readFile(path.join(dist, name)));
  await writeFile(path.join(output, 'verified-application-inputs-private.json'), JSON.stringify(inputHashes));
  await writeFile(
    path.join(output, 'browser-proof.json'),
    JSON.stringify(
      {
        format: 'family-complete-planner-browser-proof.v1',
        passed: cases.length,
        failed: 0,
        skipped: 0,
        cases,
        real_Auth_PostgREST: true,
        real_IndexedDB: true,
        real_Web_Locks: true,
        actual_desktop_phone_entrypoints: true,
        complete_cohort_refresh: true,
        ordinary_planner_bootstrap: true,
        combined_lodging_transport_read: true,
        full_main_App: false,
        product_cold_recovery: true,
        default_App_qualified: false,
        source_sha256: sources,
        application_inputs_sha256: applicationInputsSha256,
        compiled_artifacts_sha256: compiled,
        faults,
        catalogFailures,
        unexpected_origins: outside,
        uncaught_errors: errors,
        created_bookings: created,
        hosted_mutations: 0,
      },
      null,
      2
    ) + '\n'
  );
  process.stdout.write(JSON.stringify({ passed: cases.length, failed: 0, skipped: 0, hosted_mutations: 0 }) + '\n');
} catch (error) {
  const pages = browser?.contexts().flatMap((c) => c.pages()) ?? [];
  for (let i = 0; i < pages.length; i++)
    await pages[i].screenshot({ path: path.join(output, 'failure-' + i + '.png'), fullPage: true }).catch(() => {});
  await writeFile(
    path.join(output, 'failure-diagnostics-private.json'),
    JSON.stringify(
      {
        errors,
        outside,
        faults,
        body: await pages[0]
          ?.locator('body')
          .innerText()
          .catch(() => null),
      },
      null,
      2
    )
  );
  throw error;
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}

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
assert.match(input ?? '', /^\/private\/tmp\/family-planner-app-browser-[^/]+\/browser-fixture-private\.json$/);
assert.equal(await realpath(input), input);
const info = await stat(input);
assert.equal(info.uid, process.getuid());
assert.equal(info.mode & 0o077, 0);
const f = JSON.parse(await readFile(input, 'utf8')),
  output = path.dirname(input);
assert.equal(f.format, 'family-planner-app-browser-fixture.v1');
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
  'client/tests/browser/planner-app/app.tsx',
  'client/tests/browser/planner-app/index.html',
  'client/tests/browser/planner-app/run.mjs',
  'supabase/tests/planner_app_browser.py',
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
    rolldownOptions: { input: path.join(client, 'tests/browser/planner-app/index.html') },
  },
});
await copyFile(path.join(dist, 'tests/browser/planner-app/index.html'), path.join(dist, 'index.html'));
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
  page.evaluate(async ({ method, args }) => globalThis.plannerApp[method](...args), { method, args });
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
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  for (const profile of ['desktop', 'phone']) {
    const actor = f.actors[profile];
    const context = await browser.newContext({
      viewport: profile === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      isMobile: profile === 'phone',
      hasTouch: profile === 'phone',
      serviceWorkers: 'block',
    });
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (![site, f.api].includes(url.origin)) {
        blockedProviders.push({ profile, origin: url.origin });
        await route.abort('blockedbyclient');
        return;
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
    await page.waitForFunction(() => globalThis.plannerApp?.ready, undefined, { timeout: 45000 });
    await invoke(page, 'signin', credentials(actor));
    record(profile, 'real main/App and ordinary Auth/TOTP sign-in');
    await page.goto(site + '/trips/' + actor.config.trip_id);
    await page.waitForFunction(() => globalThis.plannerApp?.ready);
    await expect.poll(async () => (await model(page)).publication, { timeout: 45000 }).toBe(true);
    let state = await model(page);
    assert.equal(state.trip.family_uuid, actor.config.trip_id);
    assert.equal(state.days.length, 3);
    assert.equal(state.stays.familyLodgings.stays.length, 2);
    assert.ok(state.stays.unplacedStayIds.includes(actor.config.off_calendar_id));
    record(profile, 'normal protected Trip route publishes numbered/off-calendar lodgings and normalized transport');
    await page.screenshot({ path: path.join(output, profile + '-actual-app.png') });
    await writeFile(path.join(output, profile + '-body-private.txt'), await page.locator('body').innerText());
    if (profile === 'phone') await page.getByRole('button', { name: 'Day 1', exact: true }).click();
    else await page.getByText('Day 1', { exact: true }).first().click();
    await expect(page.getByLabel('Lodging guidance').first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByLabel('Lodging guidance').first()).toContainText('22:00:01');
    await expect(page.getByLabel('Lodging guidance').first()).toContainText('02:00:59 (+1 day)');
    await expect(page.getByLabel('Lodging guidance').first()).toContainText('America/Mexico_City');
    record(profile, 'native day card displays full seconds, overnight offset and time zone');
    if (profile === 'desktop') await page.getByRole('button', { name: 'Edit accommodation', exact: true }).click();
    else
      await page
        .getByLabel('Lodging guidance')
        .first()
        .locator('..')
        .getByRole('button', { name: 'Synthetic lodging', exact: true })
        .click();
    await expect(page.getByRole('form', { name: 'Edit lodging', exact: true })).toBeVisible({ timeout: 20000 });
    await expect(page.getByLabel('Check-in time', { exact: true })).toHaveValue('22:00:01');
    await page.getByLabel('Stay notes', { exact: true }).fill('Actual App native lodging note');
    await page.getByRole('button', { name: 'Save lodging', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Edit lodging', exact: true })).toHaveCount(0, { timeout: 30000 });
    state = await model(page);
    const row = state.stays.familyLodgings.stays.find((s) => s.calendar.stay_id === actor.config.stay_id);
    assert.equal(row.fields.notes, 'Actual App native lodging note');
    assert.equal(row.fields.check_in_window_end_day_offset, 1);
    assert.equal(row.booking.dates.start_date, '2027-05-01');
    record(
      profile,
      'native edit routes through the observed shared editor and refreshes the real App without losing independent hotel dates'
    );
    const dialog = page.getByRole('dialog', { name: 'Lodgings', exact: true });
    await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    record(profile, 'the whole lodging dialog exposes its header Close control to the accessibility tree');
    // Re-enter through a native card after a cold normal App load.
    await page.reload();
    await page.waitForFunction(() => globalThis.plannerApp?.ready);
    await expect.poll(async () => (await model(page)).publication, { timeout: 45000 }).toBe(true);
    if (profile === 'phone') await page.getByRole('button', { name: 'Day 1', exact: true }).click();
    else await page.getByText('Day 1', { exact: true }).first().click();
    if (profile === 'desktop') await page.getByRole('button', { name: 'Remove', exact: true }).click();
    else {
      await page
        .getByLabel('Lodging guidance')
        .first()
        .locator('..')
        .getByRole('button', { name: 'Synthetic lodging', exact: true })
        .click();
      await page.getByRole('button', { name: 'Back to lodgings', exact: true }).click();
      await page
        .getByRole('article')
        .filter({ hasText: 'Actual App native lodging note' })
        .getByRole('button', { name: 'Move Synthetic lodging to Trash', exact: true })
        .click();
    }
    await expect(page.getByRole('form', { name: 'Move lodging to Trash', exact: true })).toBeVisible();
    assert.ok(
      (await model(page)).stays.familyLodgings.stays.some((row) => row.calendar.stay_id === actor.config.stay_id)
    );
    await page.getByRole('button', { name: 'Confirm move to Trash', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Move lodging to Trash', exact: true })).toHaveCount(0, {
      timeout: 30000,
    });
    state = await model(page);
    assert.ok(!state.stays.familyLodgings.stays.some((row) => row.calendar.stay_id === actor.config.stay_id));
    assert.ok(state.reservations.some((r) => r.family_booking_snapshot?.record.id === row.booking.record.id));
    record(
      profile,
      'cold App reload preserves the native edit; confirmed Trash removes only the lodging and keeps its independent hotel'
    );
    await page
      .getByRole('region', { name: 'Lodging Trash' })
      .getByRole('button', { name: 'Restore Synthetic lodging', exact: true })
      .click();
    await expect(page.getByRole('form', { name: 'Restore lodging', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Save lodging', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Restore lodging', exact: true })).toHaveCount(0, { timeout: 30000 });
    state = await model(page);
    const restored = state.stays.familyLodgings.stays.find((s) => s.calendar.stay_id === actor.config.stay_id);
    assert.equal(restored.booking.record.id, row.booking.record.id);
    assert.equal(restored.fields.check_in_time, '22:00:01');
    record(profile, 'restore retains stay/hotel identities, full guidance and the complete normal App snapshot');
    await page
      .getByRole('dialog', { name: 'Lodgings', exact: true })
      .getByRole('button', { name: 'Close', exact: true })
      .click();
    if (profile === 'phone') {
      const dayChip = page.getByRole('button', { name: 'Day 2', exact: true });
      await dayChip.click();
      await expect(dayChip).toHaveAttribute('aria-current', 'true');
      await dayChip.click();
    } else await page.getByText('Day 2', { exact: true }).first().click();
    await page.getByRole('button', { name: 'Add accommodation', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Add lodging', exact: true })).toBeVisible();
    await expect(page.getByLabel('Arrival day', { exact: true }).locator('option:checked')).toHaveText(/^Day 2/);
    await expect(page.getByLabel('Departure day', { exact: true }).locator('option:checked')).toHaveText(/^Day 3/);
    await page.getByLabel('Stay notes', { exact: true }).fill('Actual native Day 2 creation');
    await page.getByRole('button', { name: 'Save lodging', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Add lodging', exact: true })).toHaveCount(0, { timeout: 30000 });
    state = await model(page);
    const added = state.stays.familyLodgings.stays.find((s) => s.fields.notes === 'Actual native Day 2 creation');
    assert.equal(added.calendar.dates.kind, 'trip_days');
    assert.equal(added.calendar.dates.arrival.day_index, 2);
    assert.equal(added.calendar.dates.arrival.civil_day, null);
    assert.equal(added.booking, null);
    record(
      profile,
      'native Add accommodation starts on its selected numbered day and saves without invented dates or a hotel'
    );
    await page.screenshot({ path: path.join(output, profile + '-native-lodging-saved.png') });
    assert.equal(
      await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth),
      true
    );
    await invoke(page, 'signout');
    await expect.poll(async () => page.url()).toContain('/login');
    await expect(page.getByRole('dialog', { name: 'Lodgings', exact: true })).toHaveCount(0);
    await expect(page.getByText('Actual App native lodging note', { exact: true })).toHaveCount(0);
    record(profile, 'ordinary global logout closes the native/shared lodging UI and removes private fields');
    await context.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(apiFailures, []);
  const inputHashes = {};
  for (const file of files) inputHashes[file] = hash(await readFile(path.join(root, file)));
  const digestNow = createHash('sha256');
  for (const file of files) {
    digestNow.update(file + '\0');
    digestNow.update(await readFile(path.join(root, file)));
  }
  assert.equal(digestNow.digest('hex'), applicationInputsSha256);
  for (const [name, sha] of Object.entries(sources))
    assert.equal(hash(await readFile(path.join(root, name))), sha, name);
  const compiled = {};
  for (const name of await readdir(dist, { recursive: true }))
    if (typeof name === 'string' && name.endsWith('.js')) compiled[name] = hash(await readFile(path.join(dist, name)));
  await writeFile(path.join(output, 'verified-application-inputs-private.json'), JSON.stringify(inputHashes));
  await writeFile(
    path.join(output, 'browser-proof.json'),
    JSON.stringify(
      {
        format: 'family-planner-app-browser-proof.v1',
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
        created_bookings: [],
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
          body: await activePage
            .locator('body')
            .innerText()
            .catch(() => null),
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

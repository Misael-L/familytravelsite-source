import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
const root = fileURLToPath(new URL('../../../..', import.meta.url)),
  client = path.join(root, 'client'),
  out = process.argv[2];
assert.match(out ?? '', /^\/private\/tmp\/family-transport-form-[^/]+$/);
await mkdir(out, { mode: 0o700 });
assert.equal(await realpath(out), out);
const hash = (data) => createHash('sha256').update(data).digest('hex');
const files = execFileSync(
  'git',
  [
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '-z',
    'client/src',
    'client/tests/helpers/transportForm.ts',
    'client/tests/fixtures/transport-document-v1.json',
    'client/tests/browser/transport-form',
    'client/public',
    'client/*.json',
    'client/*.js',
    'package-lock.json',
  ],
  { cwd: root }
)
  .toString()
  .split('\0')
  .filter(Boolean);
const inputs = {};
for (const file of files) inputs[file] = hash(await readFile(path.join(root, file)));
const require = createRequire(path.join(client, 'package.json')),
  { chromium, expect } = require('@playwright/test'),
  { build, preview } = await import(require.resolve('vite'));
const react = (await import(require.resolve('@vitejs/plugin-react'))).default;
const dist = path.join(out, 'dist');
process.chdir(client);
await build({
  configFile: false,
  root: client,
  envDir: path.join(out, 'no-env'),
  plugins: [react()],
  define: { __TREK_UI_VERSION__: JSON.stringify('5.1.4') },
  build: {
    outDir: dist,
    emptyOutDir: false,
    rolldownOptions: { input: path.join(client, 'tests/browser/transport-form/index.html') },
  },
});
const server = await preview({
  configFile: false,
  root: client,
  build: { outDir: dist },
  preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false },
});
const site = 'http://127.0.0.1:' + server.httpServer.address().port,
  checks = [],
  errors = [],
  outside = [];
const model = (page) => page.evaluate(() => globalThis.transportFormFixture.model());
const record = (profile, label) => {
  checks.push({ profile, label, passed: true });
  process.stdout.write(profile + ': ' + label + '\n');
};
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  for (const profile of ['desktop', 'phone']) {
    const context = await browser.newContext({
      viewport: profile === 'desktop' ? { width: 1440, height: 1000 } : { width: 390, height: 844 },
      serviceWorkers: 'block',
      isMobile: profile === 'phone',
      hasTouch: profile === 'phone',
    });
    await context.route('**/*', async (route) => {
      if (new URL(route.request().url()).origin !== site) {
        outside.push(route.request().url());
        await route.abort();
      } else await route.continue();
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(site + '/tests/browser/transport-form/index.html');
    await expect(page.getByLabel('Transport title')).toHaveValue('Synthetic manual journey');
    const original = await page.evaluate(() => globalThis.transportFormFixture.original());
    const save = () => page.getByRole('button', { name: 'Validate transport fields', exact: true }).click();
    const stop = (n) => page.getByRole('group', { name: 'Stop ' + n, exact: true }),
      leg = (n) => page.getByRole('group', { name: 'Leg ' + n, exact: true });
    await save();
    await expect.poll(async () => (await model(page)).saved).toEqual(original);
    record(profile, 'all saved fields round-trip through actual shared controls without truncation');
    await page.getByLabel('Booking notes', { exact: true }).fill('Edited notes');
    await save();
    await expect
      .poll(async () => (await model(page)).saved)
      .toEqual({ ...original, header: { ...original.header, notes: 'Edited notes' } });
    record(profile, 'note edits preserve independent geometry, catalog observations, leg codes and clocks');
    const departure = leg(1).getByRole('group', { name: 'Departure', exact: true });
    await expect(departure.getByLabel('Local time', { exact: true })).toHaveValue('01:30:00.123456');
    await expect(departure.getByLabel('UTC offset', { exact: true })).toHaveValue('-04:00');
    await expect(leg(1).getByRole('group', { name: 'Arrival', exact: true }).getByLabel('UTC offset')).toHaveValue(
      '-05:00'
    );
    record(profile, 'separate DST-fold offsets and six fractional seconds remain visible');
    await departure.getByLabel('Local time', { exact: true }).fill('01:30:00.000001');
    await save();
    await expect
      .poll(async () => (await model(page)).saved?.schedule.legs[0].departure.local_time)
      .toBe('01:30:00.000001');
    record(profile, 'editing microseconds does not normalize them to minutes');
    const undated = leg(3).getByRole('group', { name: 'Departure', exact: true });
    await undated.getByLabel('Date basis').selectOption('day');
    await save();
    await expect
      .poll(async () => (await model(page)).saved?.schedule.legs[2].departure.date)
      .toEqual({ kind: 'day', day_id: '90000000-0000-4000-8000-000000000001', observed_civil_day: null });
    record(profile, 'numbered-day selection remains undated');
    await stop(1).getByLabel('Stop source').selectOption('pick:0');
    await save();
    await expect.poll(async () => (await model(page)).saved?.route.endpoints[0].name).toBe('Selected airport');
    const chosen = (await model(page)).saved.route.endpoints[0];
    assert.equal(chosen.id, original.route.endpoints[0].id);
    assert.equal(chosen.source.observed_sha256, 'd'.repeat(64));
    record(profile, 'an explicit injected catalog choice preserves the stop identity and exact observation');
    await stop(1).getByLabel('Stop source').selectOption('manual');
    await save();
    await expect.poll(async () => (await model(page)).saved?.route.endpoints[0].source.kind).toBe('manual');
    assert.equal((await model(page)).saved.route.endpoints[0].name, chosen.name);
    record(profile, 'manual-source choice is explicit and keeps chosen display facts');
    await page.getByLabel('Transport type').selectOption('train');
    await save();
    await expect(page.getByRole('alert').filter({ hasText: 'retains an airline link' })).toBeVisible();
    assert.equal((await model(page)).saved, null);
    record(profile, 'a type change cannot silently erase an airline identity');
    await leg(1).getByLabel('Carrier source').selectOption('manual');
    await save();
    await expect.poll(async () => (await model(page)).saved?.header.type).toBe('train');
    record(profile, 'explicit carrier detachment permits the chosen new type');
    const before = (await model(page)).draft;
    await page.getByRole('button', { name: 'Add stop after 1', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Validate transport fields' })).toBeDisabled();
    await expect(page.getByRole('group', { name: 'Confirm route change' })).toContainText('LEG-1');
    await page.getByRole('button', { name: 'Keep current route' }).click();
    assert.deepEqual((await model(page)).draft, before);
    record(profile, 'structural change previews expose removed facts and cancellation keeps every field');
    await page.getByRole('button', { name: 'Add stop after 1', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm replacement of leg details' }).click();
    await stop(2).getByLabel('Stop name').fill('New intermediate stop');
    await save();
    await expect.poll(async () => (await model(page)).saved?.route.legs.length).toBe(4);
    const inserted = (await model(page)).saved;
    assert.equal(inserted.route.legs[2].id, original.route.legs[1].id);
    assert.deepEqual(inserted.schedule.legs[2], original.schedule.legs[1]);
    assert.equal(inserted.schedule.legs[0].departure.local_time, null);
    record(profile, 'confirmed insertion creates empty new edges and preserves unchanged logical leg facts');
    assert.equal(
      await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth),
      true
    );
    await page.getByLabel('Transport title').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, profile + '-transport-fields.png') });
    record(profile, 'shared controls fit desktop and phone without horizontal overflow');
    await context.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
  for (const [file, digest] of Object.entries(inputs))
    assert.equal(hash(await readFile(path.join(root, file))), digest, file);
  const compiled = {};
  for (const name of await readdir(dist, { recursive: true }))
    if (typeof name === 'string' && name.endsWith('.js')) compiled[name] = hash(await readFile(path.join(dist, name)));
  await writeFile(path.join(out, 'verified-inputs-private.json'), JSON.stringify(inputs));
  const proof = {
    format: 'family-transport-form-fields-browser.v1',
    passed: checks.length,
    failed: 0,
    skipped: 0,
    checks,
    input_files: files.length,
    compiled_sha256: compiled,
    uncaught_errors: errors,
    unexpected_origins: outside,
    synthetic_display_inputs: true,
    backend_requests: 0,
    native_shell_or_save_integration_qualified: false,
    default_App_qualified: false,
    hosted_changes: 0,
  };
  await writeFile(path.join(out, 'browser-proof.json'), JSON.stringify(proof, null, 2) + '\n');
  process.stdout.write(JSON.stringify({ passed: checks.length, failed: 0, backend_requests: 0 }) + '\n');
} catch (e) {
  const pages = browser?.contexts().flatMap((c) => c.pages()) ?? [];
  for (let i = 0; i < pages.length; i++)
    await pages[i].screenshot({ path: path.join(out, `failure-${i}.png`) }).catch(() => {});
  throw e;
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}

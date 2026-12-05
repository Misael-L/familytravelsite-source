/* global window, document */
import assert from 'node:assert/strict';
import console from 'node:console';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
const root = fileURLToPath(new URL('../../../..', import.meta.url)),
  client = path.join(root, 'client'),
  out = process.argv[2];
assert.match(out ?? '', /^\/private\/tmp\/family-b02g4b2-transport-20261204\/browser-[a-z0-9-]+$/);
await mkdir(out, { recursive: true, mode: 0o700 });
const require = createRequire(path.join(client, 'package.json')),
  { build, preview } = await import(require.resolve('vite')),
  { chromium, expect } = require('@playwright/test'),
  react = (await import(require.resolve('@vitejs/plugin-react'))).default;
const { rtlTextAlias, plyrSpriteAlias } = await import(path.join(client, 'rtlTextAlias.js'));
await writeFile(
  path.join(out, '.env.production'),
  'VITE_DATA_PLANE=supabase\nVITE_SUPABASE_URL=http://127.0.0.1:55331\nVITE_SUPABASE_ANON_KEY=local-fixture-only\n',
  { mode: 0o600 }
);
const sdk = path.join(client, 'tests/browser/transport-proposals/client.ts');
process.chdir(client);
await build({
  configFile: false,
  root: client,
  envDir: out,
  mode: 'production',
  plugins: [
    {
      name: 'owned-transport-fixture-sdk',
      enforce: 'pre',
      async load(id) {
        if (/\/(?:legacy\/data\/supabase|family-backend\/(?:src|dist)\/data\/supabase)\/client\.(?:ts|js)$/.test(id))
          return readFile(sdk, 'utf8');
      },
    },
    react(),
  ],
  resolve: {
    alias: [
      { find: /^(?:.*\/legacy\/data\/supabase\/client|@family\/backend\/supabase\/client)$/, replacement: sdk },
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
  },
  build: {
    outDir: path.join(out, 'dist'),
    emptyOutDir: false,
    rollupOptions: { input: path.join(client, 'tests/browser/transport-proposals/index.html') },
  },
});
const server = await preview({
    configFile: false,
    root: client,
    build: { outDir: path.join(out, 'dist') },
    preview: { host: '127.0.0.1', port: 0 },
  }),
  origin = server.resolvedUrls.local[0],
  browser = await chromium.launch({ headless: true, channel: 'chrome' });

let activePage;
const checks = [],
  failures = [];
try {
  for (const profile of [
    { name: 'desktop', width: 1440, height: 1000 },
    { name: 'phone', width: 390, height: 844 },
  ]) {
    const context = await browser.newContext({
        viewport: { width: profile.width, height: profile.height },
        deviceScaleFactor: profile.name === 'phone' ? 2 : 1,
      }),
      page = await context.newPage();
    activePage = page;
    page.on('pageerror', (e) => failures.push(profile.name + ': ' + e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') failures.push(profile.name + ': ' + m.text());
    });
    await page.route('**/*', (r) => {
      if (new URL(r.request().url()).origin !== new URL(origin).origin) {
        failures.push('Unexpected external request: ' + r.request().url());
        return r.abort();
      }
      return r.continue();
    });
    await page.goto(
      origin + 'tests/browser/transport-proposals/index.html' + (profile.name === 'phone' ? '?phone' : '')
    );
    await page.waitForFunction(() => window.transportProposalFixture);
    const stats = () => page.evaluate(() => window.transportProposalFixture.stats());
    const open = async (propose = false) => {
      await page
        .getByRole('button', { name: propose ? 'Open Propose transport' : 'Open Direct transport', exact: true })
        .click();
      await expect(page.getByLabel('Transport title', { exact: true })).toBeVisible();
    };
    const fill = async (title) => {
      await page.getByLabel('Transport title', { exact: true }).fill(title);
      for (let i = 0; i < 2; i++)
        await page
          .getByRole('group', { name: 'Stop ' + (i + 1), exact: true })
          .getByLabel('Stop name', { exact: true })
          .fill(i ? 'Destination station' : 'Departure station');
      await page.getByRole('checkbox', { name: 'Family traveler', exact: true }).check();
    };
    const clock = async () => {
      const d = page.getByRole('group', { name: 'Departure', exact: true });
      await d.getByLabel('Date basis', { exact: true }).selectOption('day');
      await d.getByLabel('Local time', { exact: true }).fill('09:15:22.123456');
      await d.getByLabel('Time zone', { exact: true }).fill('America/New_York');
    };
    const done = async () => {
      await page.getByRole('button', { name: 'Done', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Open Direct transport', exact: true })).toBeVisible();
    };
    const propose = async (title) => {
      await open(true);
      await fill(title);
      await clock();
      await page.getByRole('button', { name: 'Propose transport', exact: true }).click();
      await expect(
        page.getByText('Your transport proposal was sent for Family review. It is not published yet.', { exact: true })
      ).toBeVisible();
      await done();
    };
    await open();
    await expect(page.getByRole('radio', { name: 'Save directly', exact: true })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Propose for Family review', exact: true })).toBeVisible();
    await fill('Direct browser route');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    checks.push(profile.name + '/shared-editor-names-authority-fit');
    await page.screenshot({ path: path.join(out, profile.name + '-editor.png'), fullPage: true });
    await page.getByRole('button', { name: 'Save transport', exact: true }).click();
    await expect(page.getByText('Transport saved.', { exact: true })).toBeVisible();
    assert.equal((await stats()).commands.length, 1);
    checks.push(profile.name + '/direct-complete-save');
    await done();
    await propose('Proposed browser route');
    assert.equal(Object.values((await stats()).statuses).filter((s) => s === 'committed').length, 1);
    checks.push(profile.name + '/propose-only-without-publication');
    await page.getByRole('button', { name: 'Transport proposals', exact: true }).click();
    await page.getByRole('button', { name: 'View full transport proposal', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Proposed transport', exact: true })).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Leg 1: Departure station → Destination station', exact: true })
    ).toBeVisible();
    await expect(page.getByText('Family traveler', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Current published transport', exact: true })).toBeVisible();
    await expect(
      page.getByText('Departure: Day 1 · dates not chosen · 09:15:22.123456 · America/New_York', { exact: true })
    ).toBeVisible();
    await page.screenshot({ path: path.join(out, profile.name + '-review.png'), fullPage: true });
    checks.push(profile.name + '/complete-proposal-and-current-review');
    await page.getByLabel('Family review note', { exact: true }).fill('Reviewed complete route and travelers.');
    await page.getByRole('button', { name: 'Approve full transport proposal', exact: true }).click();
    await expect(page.getByText('The full transport proposal was approved.', { exact: true })).toBeVisible();
    assert.equal(Object.values((await stats()).statuses).filter((s) => s === 'committed').length, 2);
    checks.push(profile.name + '/complete-approval-and-publication');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await propose('Withdraw browser route');
    await page.getByRole('button', { name: 'Transport proposals', exact: true }).click();
    await page.getByRole('button', { name: 'Withdraw my transport proposal…', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm transport withdrawal', exact: true }).click();
    await expect(page.getByText('Your transport proposal was withdrawn.', { exact: true })).toBeVisible();
    assert.equal(Object.values((await stats()).statuses).filter((s) => s === 'cancelled').length, 1);
    checks.push(profile.name + '/author-withdrawal-exact-original');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await open();
    await fill('Lost reply browser route');
    await page.evaluate(() => window.transportProposalFixture.loseReply());
    await page.getByRole('button', { name: 'Save transport', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry original save', exact: true })).toBeVisible();
    await expect(page.getByLabel('Transport title', { exact: true })).toBeDisabled();
    const before = (await stats()).calls.filter((c) => c === 'save_family_booking_unit_v7').length;
    await page.getByRole('button', { name: 'Retry original save', exact: true }).click();
    await expect(page.getByText('Transport saved.', { exact: true })).toBeVisible();
    assert.equal((await stats()).calls.filter((c) => c === 'save_family_booking_unit_v7').length, before);
    checks.push(profile.name + '/lost-reply-original-recovery-without-replay');
    await done();
    await open();
    await fill('Kept offline draft');
    await page.evaluate(() => window.transportProposalFixture.offline(true));
    await expect(page.getByRole('button', { name: 'Save transport', exact: true })).toBeDisabled();
    await expect(page.getByLabel('Transport title', { exact: true })).toHaveValue('Kept offline draft');
    await page.evaluate(() => window.transportProposalFixture.offline(false));
    await expect(page.getByRole('button', { name: 'Save transport', exact: true })).toBeEnabled();
    checks.push(profile.name + '/offline-keeps-open-edits');
    await page.evaluate(() => window.transportProposalFixture.retire());
    await expect(
      page.getByText('This transport session ended. Close the editor and reopen the current Trip.', { exact: true })
    ).toBeVisible();
    assert.equal(await page.getByLabel('Transport title', { exact: true }).count(), 0);
    checks.push(profile.name + '/private-session-clears-fields');
    await context.close();
  }
  assert.deepEqual(failures, []);
  await writeFile(
    path.join(out, 'proof.json'),
    JSON.stringify(
      {
        format: 'family-transport-proposal-browser.v1',
        checks: checks.length,
        passed: checks,
        profiles: ['desktop', 'phone'],
        controlled_RPC_and_Auth: true,
        actual_source_owned_IndexedDB: true,
        hosted_calls: 0,
        uncaught_and_console_errors: failures,
        production_changes: false,
      },
      null,
      2
    ) + '\n'
  );
  console.log(JSON.stringify({ checks: checks.length, errors: failures.length, output: out }));
} catch (e) {
  await writeFile(
    path.join(out, 'failure.json'),
    JSON.stringify(
      {
        error: String(e),
        passed: checks,
        failures,
        alerts: await activePage?.getByRole('alert').allTextContents(),
        body: (await activePage?.locator('body').innerText())?.slice(0, 18000),
      },
      null,
      2
    )
  );
  throw e;
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}

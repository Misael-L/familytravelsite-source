/* global window, document */
import assert from 'node:assert/strict';
import console from 'node:console';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { runImportContinuations } from './continuation.mjs';
const root = fileURLToPath(new URL('../../../..', import.meta.url)),
  client = path.join(root, 'client'),
  out = process.argv[2];
assert.match(out ?? '', /^\/private\/tmp\/family-b02g(?:3d3[bc]|4b3)-import-20261204\/browser-[a-z0-9-]+$/);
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
const sdk = path.join(client, 'tests/browser/import-native-editor/client.ts');
process.chdir(client);
await build({
  configFile: false,
  root: client,
  envDir: out,
  mode: 'production',
  plugins: [
    {
      name: 'owned-import-fixture-sdk',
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
    rollupOptions: { input: path.join(client, 'tests/browser/import-native-editor/index.html') },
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
    await page.route('**/*', (route) => {
      if (new URL(route.request().url()).origin !== new URL(origin).origin) {
        failures.push('Unexpected external browser request: ' + route.request().url());
        return route.abort();
      }
      return route.continue();
    });
    await page.goto(origin + 'tests/browser/import-native-editor/index.html');
    await page.waitForFunction(() => window.importBrowser);
    const open = async () => {
      await page
        .getByRole('button', { name: /Open import ·/ })
        .first()
        .click();
      await page
        .getByRole('button', { name: /Imported source booking/ })
        .last()
        .click();
      await page
        .getByRole('button', { name: /Open native booking details|Resume native booking details|Check original save/ })
        .click();
      await expect(page.getByRole('button', { name: 'Keep booking details', exact: true })).toBeVisible();
    };
    const confirm = async () => {
      const data = await page.evaluate(() => window.importBrowser.fields());
      for (const f of data.fields) {
        const control = page.getByLabel('Final decision · ' + f.label, { exact: true });
        const details = control.locator('xpath=ancestor::details');
        await details.locator('summary').click();
        await control.selectOption(f.action);
        if (f.action !== 'verified')
          await page.getByLabel('Final review note · ' + f.label, { exact: true }).fill('Explicit source-only choice.');
        await details.locator('summary').click();
      }
      for (let i = 0; i < data.issues; i++)
        await page
          .getByLabel(`Resolution note · source check ${i + 1}`, { exact: true })
          .fill('Reviewed the retained source issue.');
      await page
        .getByRole('checkbox', { name: 'I checked all kept booking details, dates, travelers and source decisions.' })
        .check();
      await page.getByRole('checkbox', { name: 'I checked the requested follow-ups and the complete save.' }).check();
    };
    const fit = async () => {
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    };
    for (const kind of ['ordinary', 'hotel', 'transport', 'transport_proposal']) {
      await page.evaluate((k) => window.importBrowser.boot(k), kind);
      await open();
      await expect(
        page.getByLabel(kind.startsWith('transport') ? 'Transport title' : 'Booking title', { exact: true })
      ).toBeVisible();
      if (kind === 'transport_proposal') {
        await page.getByRole('checkbox', { name: 'Trip owner', exact: true }).check();
        await expect(page.getByRole('radio', { name: 'Save directly', exact: true })).toBeChecked();
      }
      await fit();
      checks.push(`${profile.name}/${kind}/shared-fields-and-fit`);
      await page.getByRole('button', { name: 'Keep booking details', exact: true }).click();
      await expect(
        page.getByText('Booking details kept. Confirm each source field before saving.', { exact: true })
      ).toBeVisible();
      await confirm();
      await page.getByRole('heading', { name: 'Review booking details', exact: true }).scrollIntoViewIfNeeded();
      await page.evaluate(
        () => new Promise((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)))
      );
      await page.screenshot({ path: path.join(out, profile.name + '-' + kind + '.png') });
      await page.getByRole('button', { name: 'Confirm and save complete booking' }).click();
      await expect(page.getByText('Booking saved; the Trip was refreshed.', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Check original save' })).toBeVisible();
      assert.deepEqual(await page.evaluate(() => window.importBrowser.stats()), { saves: 1, contexts: 1, visible: 1 });
      if (kind === 'transport_proposal') {
        const binding = await page.evaluate(() => window.importBrowser.binding());
        assert.equal(binding.format, 'family.import-native-save.v2');
        assert.equal(binding.publication, 'direct');
        assert.equal(binding.travelers, 1);
        assert.equal(binding.queue_stamp, 21);
      }
      checks.push(`${profile.name}/${kind}/confirmed-save-and-full-refresh`);
      await page.getByRole('button', { name: 'Check original save' }).click();
      await expect(page.getByText('The booking is saved and the Trip is refreshed.', { exact: true })).toBeVisible();
      assert.equal((await page.evaluate(() => window.importBrowser.stats())).saves, 1);
      checks.push(`${profile.name}/${kind}/same-original-recovery`);
    }

    await page.evaluate(() => window.importBrowser.boot('transport_proposal', false, true));
    await open();
    await expect(page.getByRole('radio', { name: 'Save directly', exact: true })).toHaveCount(0);
    await page.getByRole('checkbox', { name: 'Trip owner', exact: true }).check();
    await page.getByRole('button', { name: 'Keep booking details', exact: true }).click();
    await expect(
      page.getByText('Booking details kept. Confirm each source field before saving.', { exact: true })
    ).toBeVisible();
    await confirm();
    await page.getByRole('button', { name: 'Confirm and save complete booking' }).click();
    await expect(
      page.getByText('Booking submitted for Family review; the Trip was refreshed.', { exact: true })
    ).toBeVisible();
    const binding = await page.evaluate(() => window.importBrowser.binding());
    assert.equal(binding.publication, 'propose');
    assert.equal(binding.travelers, 1);
    assert.equal((await page.evaluate(() => window.importBrowser.stats())).visible, 0);
    checks.push(`${profile.name}/complete-transport-import-proposal-retained-without-publication`);
    await page.getByRole('button', { name: 'Check original save', exact: true }).click();
    await page.getByRole('button', { name: 'Withdraw booking proposal', exact: true }).click();
    await expect(page.getByText(/proposal.*withdrawn|unconfirmed save is cancelled/i)).toBeVisible();
    checks.push(`${profile.name}/complete-transport-import-withdrawal`);
    await page.evaluate(() => window.importBrowser.boot('ordinary'));
    await open();
    await page.getByLabel('Booking notes', { exact: true }).fill('Unfinished notes survive closing.');
    await page.getByRole('button', { name: 'Keep booking details', exact: true }).click();
    await expect(
      page.getByText('Booking details kept. Confirm each source field before saving.', { exact: true })
    ).toBeVisible();
    await page.reload();
    await page.waitForFunction(() => window.importBrowser);
    await page.evaluate(() => window.importBrowser.boot('ordinary', true));
    await open();
    await expect(page.getByLabel('Booking notes', { exact: true })).toHaveValue('Unfinished notes survive closing.');
    assert.equal((await page.evaluate(() => window.importBrowser.stats())).saves, 0);
    checks.push(`${profile.name}/cold-reopen-kept-draft`);
    await page.evaluate(() => window.importBrowser.boot('ordinary'));
    await open();
    await confirm();
    await page.evaluate(() => window.importBrowser.loseReply());
    await page.getByRole('button', { name: 'Confirm and save complete booking' }).click();
    await expect(page.getByRole('button', { name: 'Check original save' })).toBeVisible();
    await page.getByRole('button', { name: 'Check original save' }).click();
    await expect(page.getByText('The booking is saved and the Trip is refreshed.', { exact: true })).toBeVisible();
    assert.equal((await page.evaluate(() => window.importBrowser.stats())).saves, 1);
    checks.push(`${profile.name}/lost-reply-original-kept`);
    await page.evaluate(() => window.importBrowser.boot('transport'));
    await open();
    await page.getByRole('button', { name: 'Add stop after 1' }).click();
    await expect(page.getByRole('button', { name: 'Keep booking details', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Confirm and save complete booking' })).toBeDisabled();
    await page.getByRole('button', { name: 'Keep current route' }).click();
    await expect(page.getByRole('button', { name: 'Keep booking details', exact: true })).toBeEnabled();
    checks.push(`${profile.name}/route-replacement-confirmation`);
    await page.evaluate(() => window.importBrowser.boot('ordinary', false, true));
    await open();
    await confirm();
    await page.getByRole('button', { name: 'Confirm and save complete booking' }).click();
    await expect(
      page.getByText('Booking submitted for Family review; the Trip was refreshed.', { exact: true })
    ).toBeVisible();
    assert.equal((await page.evaluate(() => window.importBrowser.stats())).visible, 0);
    checks.push(`${profile.name}/proposal-is-not-publication`);
    await page.evaluate(() => window.importBrowser.boot('ordinary'));
    await open();
    await page.getByRole('button', { name: 'Back to source review' }).click();
    await page.evaluate(() => window.importBrowser.newSignIn());
    await open();
    await expect(page.getByRole('button', { name: 'Keep details with current Trip choices' })).toBeDisabled();
    await page
      .getByRole('checkbox', { name: 'I reviewed these details against the current Trip and sign-in.' })
      .check();
    await page.getByRole('button', { name: 'Keep details with current Trip choices' }).click();
    await expect(
      page.getByText('Booking details kept. Confirm each source field before saving.', { exact: true })
    ).toBeVisible();
    checks.push(`${profile.name}/new-sign-in-explicit-revalidation`);
    await page.evaluate(() => window.importBrowser.end());
    await expect(
      page.getByText('This import editor session ended. Reopen the current Trip. Your kept work is available.', {
        exact: true,
      })
    ).toBeVisible();
    assert.equal(await page.getByLabel('Booking title', { exact: true }).count(), 0);
    checks.push(`${profile.name}/private-session-ended-clears-fields`);
    await runImportContinuations({ page, expect, checks, profile: profile.name, out, open, confirm });
    await context.close();
  }
  assert.deepEqual(failures, []);
  await writeFile(
    path.join(out, 'proof.json'),
    JSON.stringify(
      {
        format: 'family-import-native-editor-browser.v1',
        checks: checks.length,
        passed: checks,
        profiles: ['desktop', 'phone'],
        controlled_RPC_and_Auth: true,
        actual_source_owned_IndexedDB: true,
        actual_full_v8_reader_and_cohort_publisher: true,
        uncaught_and_console_errors: failures,
        hosted_calls: 0,
        production_changes: false,
      },
      null,
      2
    ) + '\n'
  );
  console.log(JSON.stringify({ checks: checks.length, uncaught_errors: failures.length, output: out }));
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
  await new Promise((resolve) => server.httpServer.close(resolve));
}

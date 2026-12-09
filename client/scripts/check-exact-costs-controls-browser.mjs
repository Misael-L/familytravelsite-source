/** Actual desktop/phone Costs read controls, synthetic source owner and modeled receipt provider. */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
const output = await mkdtemp('/private/tmp/family-costs-read-renderer-'),
  wire = JSON.parse(await readFile('../family-backend/tests/settlementBatchesSqlFixture.json', 'utf8'));
const decimal = (minor, unit) => {
  const neg = minor.startsWith('-'),
    digits = (neg ? minor.slice(1) : minor).padStart(unit + 1, '0');
  return (neg ? '-' : '') + (unit ? digits.slice(0, -unit) + '.' + digits.slice(-unit) : digits);
};
const env = {
  VITE_DATA_PLANE: 'supabase',
  VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
  VITE_SUPABASE_ANON_KEY: 'synthetic-no-auth-or-network',
  VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
  VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
  VITE_FAMILY_COSTS_READ_CONTROLS_QUALIFICATION: 'local-exact-v1',
};
const errors = [],
  blocked = [],
  checks = [];
let server, browser;
try {
  server = await createServer({
    root: process.cwd(),
    configFile: resolve('vite.config.js'),
    envDir: false,
    define: Object.fromEntries(Object.entries(env).map(([k, v]) => ['import.meta.env.' + k, JSON.stringify(v)])),
    server: { host: '127.0.0.1', port: 0, hmr: false },
    clearScreen: false,
  });
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-networking', '--disable-component-update', '--disable-sync'],
  });
  for (const [profile, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
    ['phone', { width: 390, height: 844 }],
  ]) {
    const context = await browser.newContext({ viewport, locale: 'en-US' });
    await context.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== origin || /^\/api(?:\/|$)/.test(u.pathname)) {
        blocked.push(u.origin + u.pathname);
        return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push({ profile, message: String(e) }));
    let downloads = 0;
    page.on('download', () => downloads++);
    try {
      for (const sample of [
        'after_quick',
        'wide_minor',
        'three_decimal',
        'unknown_legacy_FX',
        'different_frozen_target',
        'no_target_currency',
      ]) {
        const baselineDownloads = downloads,
          s = wire.cohorts[sample].snapshot;
        await page.goto(
          origin + '/tests/browser/family-costs-read/index.html?sample=' + sample + '&surface=' + profile
        );
        await page.getByRole('searchbox', { name: 'Search expenses', exact: true }).waitFor({ timeout: 60000 });
        await page.getByRole('searchbox').fill('No such expense');
        await page
          .getByText(
            '0 of ' +
              s.expenses.entries.length +
              (s.expenses.entries.length === 1 ? ' expense' : ' expenses') +
              ' · 0 payments',
            { exact: true }
          )
          .waitFor();
        if (!s.expenses.entries.length) {
          assert(await page.getByRole('button', { name: 'Export all expenses (CSV)', exact: true }).isDisabled());
          await page.getByRole('button', { name: 'Reset filters', exact: true }).click();
          await page.getByText('No expenses saved.', { exact: true }).waitFor();
          await page.evaluate(() => globalThis.costsReadFixture.end());
          await page.getByText('Reload this Trip to use its current Costs.', { exact: true }).waitFor();
          assert.equal(downloads, baselineDownloads);
          checks.push({
            profile,
            sample,
            empty_cohort: true,
            export_disabled: true,
            no_placeholder_expense: true,
            no_download_after_private_end: true,
            fits_viewport: true,
          });
          continue;
        }
        let downloaded;
        try {
          [downloaded] = await Promise.all([
            page.waitForEvent('download', { timeout: 10000 }),
            page.getByRole('button', { name: 'Export all expenses (CSV)', exact: true }).click({ timeout: 10000 }),
          ]);
        } catch (error) {
          await writeFile(
            output + '/download-failure.txt',
            profile + ' ' + sample + '\n' + (await page.locator('body').innerText())
          );
          await page.screenshot({ path: output + '/download-failure.png', fullPage: false });
          throw error;
        }
        if (s.expenses.entries.length) {
          const download = downloaded;
          const csv = await readFile(await download.path(), 'utf8');
          assert(csv.startsWith('\uFEFF"Date";'));
          for (const e of s.expenses.entries)
            assert(csv.includes('"' + decimal(e.state.total_minor, e.state.currency_minor_unit) + '"'));
          assert(!csv.includes(s.scope.user_id) && !csv.includes(s.scope.session_id));
        } else throw Error('Empty-cohort export should be checked separately before attempting a download');
        await page.getByRole('button', { name: 'Reset filters', exact: true }).click();
        await page.getByRole('button', { name: 'Table', exact: true }).click();
        const table = page.getByRole('region', { name: 'Expense table', exact: true });
        await table.waitFor();
        for (const e of s.expenses.entries)
          assert(
            (await table.innerText()).includes(
              decimal(e.state.total_minor, e.state.currency_minor_unit) + ' ' + e.state.currency_code
            )
          );
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await table.evaluate((el) => {
          el.scrollLeft = el.scrollWidth;
        });
        const details = table.getByRole('button', {
          name: 'Details for ' + s.expenses.entries[0].state.name,
          exact: true,
        });
        await details.scrollIntoViewIfNeeded();
        assert(await details.isVisible());
        await details.click();
        const dialog = page.getByRole('dialog', { name: 'Expense details', exact: true });
        await dialog.waitFor();
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(
            document
              .getAnimations()
              .filter((a) => a.effect?.getTiming().iterations !== Infinity)
              .map((a) => a.finished.catch(() => {}))
          );
        });
        assert(
          (await dialog.innerText()).includes(
            decimal(s.expenses.entries[0].state.total_minor, s.expenses.entries[0].state.currency_minor_unit) +
              ' ' +
              s.expenses.entries[0].state.currency_code
          )
        );
        assert(!(await dialog.innerText()).includes('costs.cat.'));
        const receipt = dialog.getByRole('button', { name: 'Dinner receipt.png', exact: true });
        await receipt.scrollIntoViewIfNeeded();
        const box = await receipt.boundingBox();
        assert(box && box.y >= 0 && box.y + box.height <= viewport.height + 1);
        if (['wide_minor', 'three_decimal'].includes(sample))
          await page.screenshot({
            path: output + '/' + profile + '-' + sample + '-detail-bottom.png',
            fullPage: false,
          });
        await receipt.click();
        const image = page.getByRole('img', { name: 'Dinner receipt.png', exact: true });
        await image.waitFor();
        await image.evaluate(async (el) => {
          if (!el.complete)
            await new Promise((ok, fail) => {
              el.onload = ok;
              el.onerror = fail;
            });
          if (!el.naturalWidth) throw Error('Modeled receipt did not render');
        });
        await page.keyboard.press('Escape');
        await image.waitFor({ state: 'detached' });
        assert(await dialog.isVisible());
        await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
        if (sample === 'after_quick')
          await table.evaluate((el) => {
            el.scrollLeft = 0;
          });
        if (sample === 'after_quick')
          await page.screenshot({ path: output + '/' + profile + '-table.png', fullPage: false });
        await page.evaluate(() => {
          const button = [...document.querySelectorAll('button')].find(
            (b) => b.textContent === 'Export all expenses (CSV)'
          );
          globalThis.costsReadFixture.end();
          button.click();
        });
        await page.getByText('Reload this Trip to use its current Costs.', { exact: true }).waitFor();
        assert.equal(downloads, baselineDownloads + 1);
        const model = await page.evaluate(() => globalThis.costsReadFixture.model());
        assert.equal(model.receipt_leases, 1);
        checks.push({
          profile,
          sample,
          exact_CSV_and_table_digits: true,
          filters_leave_all_expense_export: true,
          table_and_last_detail_field_reachable: true,
          actual_receipt_preview_with_modeled_provider: true,
          no_download_after_private_end: true,
          fits_viewport: true,
        });
      }
    } finally {
      await context.close();
    }
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(blocked, []);
  await writeFile(
    output + '/browser-proof.json',
    JSON.stringify(
      {
        format: 'family.exact-costs-controls-renderer.v1',
        complete: true,
        checks,
        errors,
        blocked,
        synthetic_source_owner: true,
        receipt_provider_modeled: true,
        real_services: false,
        actual_whole_App: false,
        financial_writes_qualified: false,
      },
      null,
      2
    ) + '\n'
  );
  console.log(JSON.stringify({ complete: true, cases: checks.length, profiles: 2, output }));
} catch (error) {
  await writeFile(
    output + '/failure.json',
    JSON.stringify({ message: String(error), errors, blocked }, null, 2) + '\n'
  );
  console.error(JSON.stringify({ complete: false, output, message: String(error) }));
  throw error;
} finally {
  await browser?.close();
  await server?.close();
}

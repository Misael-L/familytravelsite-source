/** Source-owned actual desktop/phone read entries; synthetic financial cohort and modeled receipts, no Auth/RPC. */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
const output = await mkdtemp('/private/tmp/family-costs-ledger-renderer-');
const env = {
  VITE_DATA_PLANE: 'supabase',
  VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
  VITE_SUPABASE_ANON_KEY: 'synthetic-no-auth-or-network',
  VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
  VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
  VITE_FAMILY_COSTS_READ_CONTROLS_QUALIFICATION: 'local-exact-v1',
};
const copy = {
  en: {
    search: 'Search expenses',
    table: 'Table',
    region: 'Expense table',
    balances: 'Balances',
    food: 'Show or hide Food & drink',
    details: 'Details for ',
    reset: 'Reset filters',
    csv: 'Export all expenses (CSV)',
    title: 'Expense details',
    trip: 'Trip Costs',
    readonly: 'Read only',
    unavailable: 'Balances are unavailable for the recorded currency and conversion details.',
    reload: 'Reload this Trip to use its current Costs.',
  },
  es: {
    search: 'Buscar gastos',
    table: 'Tabla',
    region: 'Tabla de gastos',
    balances: 'Saldos',
    food: 'Mostrar u ocultar Comida y bebida',
    details: 'Detalles de ',
    reset: 'Restablecer filtros',
    csv: 'Exportar todos los gastos (CSV)',
    title: 'Detalles del gasto',
    trip: 'Gastos del viaje',
    readonly: 'Solo lectura',
    unavailable: 'Los saldos no están disponibles para la moneda y los datos de conversión registrados.',
    reload: 'Vuelve a cargar este viaje para ver sus gastos actuales.',
  },
  ar: {
    search: 'البحث عن المصروفات',
    table: 'جدول',
    region: 'جدول المصروفات',
    balances: 'الأرصدة',
    food: 'إظهار أو إخفاء الطعام والشراب',
    details: 'تفاصيل ',
    reset: 'إعادة ضبط المرشحات',
    csv: 'تصدير كل المصروفات (CSV)',
    title: 'تفاصيل المصروف',
    trip: 'مصروفات الرحلة',
    readonly: 'للقراءة فقط',
    unavailable: 'الأرصدة غير متاحة للعملة وتفاصيل التحويل المسجلة.',
    reload: 'أعد تحميل هذه الرحلة لعرض مصروفاتها الحالية.',
  },
};
const checks = [],
  errors = [],
  blocked = [];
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
  ])
    for (const language of ['en', 'es', 'ar']) {
      const c = copy[language],
        context = await browser.newContext({ viewport, locale: 'en-US', timezoneId: 'Pacific/Honolulu' });
      await context.route('**/*', (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== origin || /^\/api(?:\/|$)/.test(u.pathname)) {
          blocked.push(u.origin + u.pathname);
          return route.abort();
        }
        return route.continue();
      });
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push({ profile, language, message: String(e) }));
      try {
        for (const sample of ['after_quick', 'unknown_legacy_FX', 'no_target_currency']) {
          await page.goto(
            origin +
              '/tests/browser/family-costs-read/index.html?surface=' +
              profile +
              '&lang=' +
              language +
              '&sample=' +
              sample +
              '&ledger=1'
          );
          await page.getByRole('region', { name: c.trip, exact: true }).waitFor({ timeout: 60000 });
          await page.getByRole('searchbox', { name: c.search, exact: true }).waitFor();
          await page.getByText(c.readonly, { exact: true }).waitFor();
          assert.equal(
            await page
              .getByRole('button', { name: /^(Add expense|Add payment|Payment proposals|Settle all)$/ })
              .count(),
            0
          );
          if (sample !== 'after_quick') {
            await page.getByRole('status').filter({ hasText: c.unavailable }).waitFor();
            assert.equal(await page.getByRole('region', { name: c.balances, exact: true }).count(), 0);
            assert(
              !(await page.getByRole('region', { name: c.trip, exact: true }).innerText()).includes('costs.exact.')
            );
            checks.push({
              profile,
              language,
              sample,
              actual_Costs_entry: true,
              unavailable_balance_remains_explicit: true,
              no_invented_zero_or_write_admission: true,
            });
            continue;
          }
          const balance = await page.getByRole('region', { name: c.balances, exact: true }).innerText();
          await page.getByRole('button', { name: c.table, exact: true }).click();
          const table = page.getByRole('region', { name: c.region, exact: true }),
            footer = table.locator('tfoot');
          await table.waitFor();
          assert((await footer.innerText()).includes('12.64 EUR'));
          assert((await footer.innerText()).includes('102.00 USD'));
          assert.deepEqual(
            await table
              .getByRole('button', { name: new RegExp('^' + c.details) })
              .evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label'))),
            [
              c.details + 'Synthetic batch basis 12.34',
              c.details + 'Synthetic batch basis 0.30',
              c.details + 'Synthetic batch basis 2.01',
              c.details + 'Synthetic batch basis 99.99',
            ]
          );
          const toggle = table.getByRole('button', { name: c.food, exact: true });
          await toggle.focus();
          await page.keyboard.press('Enter');
          assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
          assert.equal(await table.getByRole('button', { name: new RegExp('^' + c.details) }).count(), 1);
          assert((await footer.innerText()).includes('12.64 EUR') && (await footer.innerText()).includes('102.00 USD'));
          await page.getByRole('searchbox').fill('2.01');
          assert((await footer.innerText()).includes('2.01 USD'));
          assert(!(await footer.innerText()).includes('EUR'));
          assert.equal(await table.getByRole('button', { name: new RegExp('^' + c.details) }).count(), 0);
          assert.equal(await page.getByRole('region', { name: c.balances, exact: true }).innerText(), balance);
          const [download] = await Promise.all([
            page.waitForEvent('download'),
            page.getByRole('button', { name: c.csv, exact: true }).click(),
          ]);
          const csv = await readFile(await download.path(), 'utf8');
          for (const amount of ['2.01', '12.34', '0.30', '99.99']) assert(csv.includes('"' + amount + '"'));
          await page.getByRole('button', { name: c.reset, exact: true }).click();
          assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
          await toggle.focus();
          await page.keyboard.press('Space');
          assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
          assert.equal(await table.getByRole('button', { name: new RegExp('^' + c.details) }).count(), 4);
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          const details = table.getByRole('button', { name: c.details + 'Synthetic batch basis 12.34', exact: true });
          await details.scrollIntoViewIfNeeded();
          assert(await details.isVisible());
          await details.click();
          const dialog = page.getByRole('dialog', { name: c.title, exact: true });
          await dialog.waitFor();
          assert((await dialog.innerText()).includes('12.34 EUR'));
          await page.keyboard.press('Escape');
          await dialog.waitFor({ state: 'detached' });
          await footer.scrollIntoViewIfNeeded();
          await page.evaluate(async () => {
            await document.fonts.ready;
            await Promise.all(
              document
                .getAnimations()
                .filter((a) => a.effect?.getTiming().iterations !== Infinity)
                .map((a) => a.finished.catch(() => {}))
            );
          });
          await page.screenshot({ path: output + '/' + profile + '-' + language + '-ledger.png', fullPage: false });
          const before = await page.evaluate(() =>
            JSON.stringify(
              Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith('family:costs-view:v1:')))
            )
          );
          await toggle.evaluate((button) => {
            globalThis.costsReadFixture.end();
            button.click();
          });
          await page.getByText(c.reload, { exact: true }).waitFor();
          assert.equal(
            await page.evaluate(() =>
              JSON.stringify(
                Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith('family:costs-view:v1:')))
              )
            ),
            before
          );
          checks.push({
            profile,
            language,
            sample,
            actual_Costs_entry: true,
            category_keyboard_collapse_and_expand: true,
            category_and_footer_totals_survive_collapse: true,
            filtered_original_currency_totals: true,
            all_expense_CSV_and_full_balances_preserved: true,
            dated_stable_ledger_order: true,
            detail_action_reachable: true,
            private_end_clears_read_controls: true,
            fits_viewport: true,
          });
        }
      } catch (error) {
        await page
          .screenshot({ path: output + '/' + profile + '-' + language + '-failure.png', fullPage: false })
          .catch(() => {});
        await writeFile(output + '/failure.txt', String(error) + '\n' + (await page.locator('body').innerText()));
        throw error;
      } finally {
        await context.close();
      }
    }
  assert.equal(checks.length, 18);
  assert.deepEqual(errors, []);
  assert.deepEqual(blocked, []);
  await writeFile(
    output + '/browser-proof.json',
    JSON.stringify(
      {
        complete: true,
        synthetic_source_owner: true,
        receipt_provider_modeled: true,
        real_services: false,
        actual_whole_App: false,
        durable_business_write_qualified: false,
        checks,
        errors,
        blocked,
      },
      null,
      2
    ) + '\n'
  );
  console.log(JSON.stringify({ complete: true, cases: checks.length, profiles: 2, languages: 3, output }));
} finally {
  await browser?.close();
  await server?.close();
}

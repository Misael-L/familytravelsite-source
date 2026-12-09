/** Actual web Costs read surfaces; synthetic owner, no Auth/RPC or durable financial-write acceptance. */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
const output = await mkdtemp('/private/tmp/family-costs-display-renderer-');
const wire = JSON.parse(await readFile('../family-backend/tests/settlementBatchesSqlFixture.json', 'utf8'));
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
    balances: 'Balances',
    search: 'Search expenses',
    table: 'Table',
    tableRegion: 'Expense table',
    list: 'List',
    details: 'Details for ',
    title: 'Expense details',
    close: 'Close',
    reload: 'Reload this Trip to use its current Costs.',
  },
  es: {
    balances: 'Saldos',
    search: 'Buscar gastos',
    table: 'Tabla',
    tableRegion: 'Tabla de gastos',
    list: 'Lista',
    details: 'Detalles de ',
    title: 'Detalles del gasto',
    close: 'Cerrar',
    reload: 'Vuelve a cargar este viaje para ver sus gastos actuales.',
  },
  ar: {
    balances: 'الأرصدة',
    search: 'البحث عن المصروفات',
    table: 'جدول',
    tableRegion: 'جدول المصروفات',
    list: 'قائمة',
    details: 'تفاصيل ',
    title: 'تفاصيل المصروف',
    close: 'إغلاق',
    reload: 'أعد تحميل هذه الرحلة لعرض مصروفاتها الحالية.',
  },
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
    for (const [language, sample, storageBlocked] of [
      ...['en', 'es', 'ar'].flatMap((l) => ['wide_minor', 'three_decimal'].map((s) => [l, s, false])),
      ['en', 'wide_minor', true],
    ]) {
      const context = await browser.newContext({ viewport, locale: 'en-US', timezoneId: 'Pacific/Honolulu' });
      const c = copy[language],
        tag = profile + '-' + language + '-' + sample + (storageBlocked ? '-blocked' : '');
      await context.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin !== origin || /^\/api(?:\/|$)/.test(url.pathname)) {
          blocked.push(url.origin + url.pathname);
          return route.abort();
        }
        return route.continue();
      });
      const page = await context.newPage();
      page.on('pageerror', (e) => errors.push({ tag, message: String(e) }));
      let downloads = 0;
      page.on('download', () => downloads++);
      try {
        await page.addInitScript(() => {
          localStorage.setItem('trek:costs-view', 'table');
        });
        await page.goto(
          origin +
            '/tests/browser/family-costs-read/index.html?sample=' +
            sample +
            '&surface=' +
            profile +
            '&dated=1&lang=' +
            language
        );
        await page.getByRole('searchbox', { name: c.search, exact: true }).waitFor({ timeout: 60000 });
        assert.equal(
          await page.getByRole('button', { name: c.list, exact: true }).getAttribute('aria-pressed'),
          'true'
        );
        assert.equal(await page.locator('html').getAttribute('lang'), language);
        assert.equal(await page.locator('html').getAttribute('dir'), language === 'ar' ? 'rtl' : 'ltr');
        const signedBalance = page
          .getByRole('region', { name: c.balances, exact: true })
          .locator('bdi')
          .filter({ hasText: /^-/ });
        assert.equal(await signedBalance.count(), 1);
        assert.equal(await signedBalance.getAttribute('dir'), 'ltr');

        if (storageBlocked)
          await page.evaluate(() => {
            Storage.prototype.setItem = () => {
              throw new DOMException('Full', 'QuotaExceededError');
            };
          });
        await page.getByRole('searchbox').fill('private search text');
        await page.getByRole('button', { name: c.table, exact: true }).click();
        assert(
          Number(
            await page
              .getByRole('button', { name: c.table, exact: true })
              .evaluate((el) => getComputedStyle(el).fontWeight)
          ) >= 600
        );
        await page.getByRole('searchbox').fill('');
        const table = page.getByRole('region', { name: c.tableRegion, exact: true });
        await table.waitFor();
        const formattedDay = await page.evaluate(() =>
          new Intl.DateTimeFormat(
            document.documentElement.lang === 'ar'
              ? 'ar-SA'
              : document.documentElement.lang === 'es'
                ? 'es-ES'
                : 'en-US',
            {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
              timeZone: 'UTC',
              calendar: 'gregory',
            }
          ).format(new Date('2026-01-01T00:00:00Z'))
        );
        assert.equal(await page.locator('option[value="2026-01-01"]').textContent(), formattedDay);
        const state = wire.cohorts[sample].snapshot.expenses.entries[0].state;
        const digits = state.total_minor.padStart(state.currency_minor_unit + 1, '0');
        const amount =
          digits.slice(0, -state.currency_minor_unit) +
          '.' +
          digits.slice(-state.currency_minor_unit) +
          ' ' +
          state.currency_code;
        assert((await table.innerText()).includes(amount));
        const stored = await page.evaluate(() =>
          Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.startsWith('family:costs-view:v1:')))
        );
        assert.deepEqual(Object.values(stored), storageBlocked ? [] : ['table']);
        for (const key of Object.keys(stored))
          assert(/^family:costs-view:v1:trek-offline-f1-[a-f0-9]{64}-u[1-9][0-9]*$/.test(key));
        assert.equal(await page.evaluate(() => localStorage.getItem('trek:costs-view')), 'table');
        if (!storageBlocked) {
          await page.reload();
          await page.getByRole('region', { name: c.tableRegion, exact: true }).waitFor({ timeout: 60000 });
          assert.equal(await page.getByRole('searchbox').inputValue(), '');
        }
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const details = table.getByRole('button', { name: c.details + state.name, exact: true });
        await details.scrollIntoViewIfNeeded();
        await details.click();
        const dialog = page.getByRole('dialog', { name: c.title, exact: true });
        await dialog.waitFor();
        const exact = dialog.locator('dd > bdi').filter({ hasText: amount });
        assert.equal(await exact.getAttribute('dir'), 'ltr');
        assert.equal(await exact.innerText(), amount);
        const convertedCode = dialog.locator('bdi > span.whitespace-nowrap');
        assert.equal(await convertedCode.count(), 1);
        assert.equal(
          await convertedCode.evaluate((el) => {
            const r = document.createRange();
            r.selectNodeContents(el);
            return r.getClientRects().length;
          }),
          1
        );

        assert(!(await dialog.innerText()).includes('costs.exact.'));
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(
            document
              .getAnimations()
              .filter((a) => a.effect?.getTiming().iterations !== Infinity)
              .map((a) => a.finished.catch(() => {}))
          );
        });
        if (!storageBlocked) await page.screenshot({ path: output + '/' + tag + '-detail.png', fullPage: false });
        const close = dialog.getByRole('button', { name: c.close, exact: true }).last();
        await close.scrollIntoViewIfNeeded();
        const box = await close.boundingBox();
        assert(box && box.y >= 0 && box.y + box.height <= viewport.height + 1);
        await close.click();
        await dialog.waitFor({ state: 'detached' });
        if (!storageBlocked) await page.screenshot({ path: output + '/' + tag + '-table.png', fullPage: false });
        const beforeEnd = await page.evaluate(() =>
          JSON.stringify(
            Object.fromEntries(Object.entries(localStorage).filter(([k]) => k.startsWith('family:costs-view:v1:')))
          )
        );
        await page.getByRole('button', { name: c.list, exact: true }).evaluate((button) => {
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
          beforeEnd
        );
        assert.equal(downloads, 0);
        checks.push({
          profile,
          language,
          sample,
          storage_blocked: storageBlocked,
          actual_Costs_entry: true,
          scoped_display_only_storage: true,
          legacy_global_key_not_adopted_or_deleted: true,
          remount_restores_view_without_search: !storageBlocked,
          quota_failure_keeps_mount_usable: storageBlocked,
          exact_amount_and_ltr_isolation: true,
          signed_summary_balance_ltr_isolated: true,
          converted_currency_code_not_split: true,
          translated_read_controls_and_details: true,
          canonical_civil_day_preserved_in_Honolulu: true,
          private_end_same_tick_write_refused: true,
          close_reachable: true,
          fits_viewport: true,
        });
      } catch (error) {
        await page.screenshot({ path: output + '/' + tag + '-failure.png', fullPage: false }).catch(() => {});
        await writeFile(output + '/' + tag + '-failure.txt', await page.locator('body').innerText());
        throw error;
      } finally {
        await context.close();
      }
    }
  }
  assert.equal(errors.length, 0, JSON.stringify(errors));
  assert.equal(blocked.length, 0, JSON.stringify(blocked));
  assert.equal(checks.length, 14);
  const proof = {
    complete: true,
    synthetic_source_owner: true,
    receipt_provider_modeled: true,
    real_services: false,
    actual_whole_App: false,
    durable_business_write_qualified: false,
    compiled_artifact: false,
    checks,
    errors,
    blocked,
  };
  await writeFile(output + '/browser-proof.json', JSON.stringify(proof, null, 2) + '\n');
  console.log(JSON.stringify({ complete: true, output, cases: checks.length, profiles: 2, languages: 3 }));
} finally {
  await browser?.close();
  await server?.close();
}

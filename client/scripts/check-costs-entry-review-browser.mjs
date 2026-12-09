import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
// Actual renderer/source ownership and SDK parsers; all business host ports are
// modeled. No real Auth, RPC, durable host, whole-App or competing-tab admission.
const output = resolve(process.argv[2]);
await mkdir(output, { recursive: true, mode: 0o700 });
const results = [],
  browser = await chromium.launch({ channel: 'chrome', headless: true });
const labels = {
  en: {
    title: 'Expense proposals',
    create: 'New expense proposal 1',
    remove: 'Remove expense proposal 2',
    approve: 'Approve proposal',
    reject: 'Reject proposal',
    note: 'Decision note (optional)',
    approved: 'Expense proposal approved. Current expenses have been refreshed.',
    rejected: 'Expense proposal rejected. Current expenses have been refreshed.',
    close: 'Close',
    details: 'Expense proposal details',
  },
  es: {
    title: 'Propuestas de gastos',
    create: 'Propuesta de nuevo gasto 1',
    remove: 'Propuesta de eliminar gasto 2',
    approve: 'Aprobar propuesta',
    reject: 'Rechazar propuesta',
    note: 'Nota de decisión (opcional)',
    approved: 'Propuesta de gasto aprobada. Se actualizaron los gastos actuales.',
    rejected: 'Propuesta de gasto rechazada. Se actualizaron los gastos actuales.',
    close: 'Cerrar',
    details: 'Detalles de la propuesta de gasto',
  },
  ar: {
    title: 'مقترحات المصروفات',
    create: 'مقترح نفقة جديدة 1',
    remove: 'مقترح حذف نفقة 2',
    approve: 'الموافقة على المقترح',
    reject: 'رفض المقترح',
    note: 'ملاحظة القرار (اختيارية)',
    approved: 'تمت الموافقة على مقترح النفقة وتحديث المصروفات الحالية.',
    rejected: 'تم رفض مقترح النفقة وتحديث المصروفات الحالية.',
    close: 'إغلاق',
    details: 'تفاصيل مقترح النفقة',
  },
};
const cases = [
  ['en', 'approved', false],
  ['en', 'approved', true],
  ['en', 'rejected', false],
  ['en', 'rejected', true],
  ['en', 'lost', false],
  ['en', 'pause', false],
  ['en', 'parent', false],
  ['es', 'approved', false],
  ['es', 'approved', true],
  ['ar', 'approved', false],
  ['ar', 'approved', true],
];
try {
  for (const [device, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
    ['phone', { width: 390, height: 844 }],
  ])
    for (const [language, mode, deletion] of cases) {
      const context = await browser.newContext({ viewport, serviceWorkers: 'block' }),
        page = await context.newPage(),
        errors = [],
        external = [],
        t = labels[language];
      page.setDefaultTimeout(15000);
      page.on('pageerror', (e) => errors.push(e.message));
      await page.route('**/*', (route) => {
        if (new URL(route.request().url()).origin === 'http://127.0.0.1:5798') return route.continue();
        external.push(route.request().url());
        return route.abort();
      });
      try {
        await page.goto(
          'http://127.0.0.1:5798/tests/browser/costs-entry-review.html?' +
            new URLSearchParams({ lang: language, mode, surface: device })
        );
        const metrics = () => page.evaluate(() => window.__costsEntryReview.metrics());
        await page.getByRole('button', { name: t.title, exact: true }).waitFor();
        assert.equal((await metrics()).opens, 0);
        if (mode === 'parent') {
          const entry = page.getByRole('button', { name: t.title, exact: true }),
            counts = page.getByRole('button', { name: /^Planning counts/ }).first(),
            proposals = page.getByRole('button', { name: /^Planning proposals/ }).first(),
            add = page.getByRole('button', { name: 'Add expense', exact: true });
          await counts.click();
          await page.getByRole('region', { name: 'Planning counts', exact: true }).waitFor();
          assert(await entry.isDisabled());
          assert.equal((await metrics()).opens, 0);
          await counts.click();
          await proposals.click();
          await page.getByRole('region', { name: 'Planning proposals', exact: true }).waitFor();
          assert(await entry.isDisabled());
          await proposals.click();
          await entry.click();
          const dialog = page.getByRole('dialog');
          await dialog.waitFor();
          await dialog.getByText('No pending expense proposals.', { exact: true }).waitFor();
          assert(await add.isDisabled());
          assert(await counts.isDisabled());
          assert(await proposals.isDisabled());
          await dialog.getByRole('button', { name: t.close, exact: true }).click();
          assert(await add.isEnabled());
          assert.equal((await metrics()).opens, 1);
        } else {
          await page.getByRole('button', { name: t.title, exact: true }).click();
          const dialog = page.getByRole('dialog');
          await dialog.getByRole('button', { name: deletion ? t.remove : t.create, exact: true }).click();
          const details = dialog.getByRole('region', { name: t.details, exact: true });
          await details.waitFor();
          for (const amount of await details.getByText('10.01 EUR', { exact: true }).all()) {
            assert.equal(await amount.evaluate((e) => e.tagName), 'BDI');
            assert.equal(await amount.getAttribute('dir'), 'ltr');
          }
          const box = await dialog.boundingBox();
          assert(box.x >= 0 && box.x + box.width <= viewport.width + 1);
          assert(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
          assert.equal(await page.locator('html').getAttribute('dir'), language === 'ar' ? 'rtl' : 'ltr');
          await page.screenshot({
            path: resolve(output, device + '-' + language + '-' + mode + '-' + (deletion ? 'delete' : 'save') + '.png'),
            fullPage: true,
          });
          await dialog.getByRole('button', { name: mode === 'rejected' ? t.reject : t.approve, exact: true }).click();
          if (mode === 'lost') {
            await dialog.getByRole('alert').waitFor();
            assert.equal(await dialog.getByText('Opaque backend diagnostic', { exact: true }).count(), 0);
            assert(await dialog.getByRole('button', { name: t.approve, exact: true }).isDisabled());
          } else {
            if (mode === 'pause') {
              await page.waitForFunction(() => window.__costsEntryReview.metrics().commands === 1);
              await page.evaluate(() => window.__costsEntryReview.pause());
              assert(await dialog.getByRole('button', { name: t.close, exact: true }).isDisabled());
              await page.evaluate(() => window.__costsEntryReview.release());
            }
            await dialog.getByText(mode === 'rejected' ? t.rejected : t.approved, { exact: true }).waitFor();
            assert(await dialog.getByRole('button', { name: t.approve, exact: true }).isDisabled());
          }
          assert.equal((await metrics()).commands, 1);
          await dialog.getByRole('button', { name: t.close, exact: true }).click();
          assert.equal(await dialog.count(), 0);
        }
        assert.deepEqual(errors, []);
        assert.deepEqual(external, []);
        results.push({ device, language, mode, deletion, passed: true, metrics: await metrics() });
        console.log(JSON.stringify(results.at(-1)));
      } catch (error) {
        await page.screenshot({
          path: resolve(output, device + '-' + language + '-' + mode + '-' + deletion + '-failure.png'),
          fullPage: true,
        });
        await writeFile(
          resolve(output, 'failure.json'),
          JSON.stringify(
            {
              error: String(error),
              errors,
              external,
              device,
              language,
              mode,
              deletion,
              body: await page.locator('body').innerText(),
            },
            null,
            2
          )
        );
        throw error;
      } finally {
        await context.close();
      }
    }
  await writeFile(
    resolve(output, 'browser-results.json'),
    JSON.stringify(
      {
        complete: true,
        cases: results.length,
        results,
        actual_renderer_source_owned_IndexedDB: true,
        actual_domain_parsers: true,
        modeled_host_ports: true,
        real_Auth_RPC: false,
        durable_host: false,
        whole_App: false,
        competing_tabs: false,
        hosted_changes: false,
      },
      null,
      2
    ) + '\n'
  );
} finally {
  await browser.close();
}

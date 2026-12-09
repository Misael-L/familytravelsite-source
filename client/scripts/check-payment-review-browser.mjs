import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
// Renderer/source ownership and strict SDK parsers only; modeled financial host.
const output = resolve(process.argv[2]);
await mkdir(output, { recursive: true, mode: 0o700 });
const results = [],
  browser = await chromium.launch({ channel: 'chrome', headless: true });
const labels = {
  en: {
    details: 'Proposal details',
    approve: 'Review approval',
    reject: 'Review rejection',
    withdraw: 'Review withdrawal',
    confirmApprove: 'Confirm approval',
    confirmReject: 'Confirm rejection',
    confirmWithdraw: 'Confirm withdrawal',
    approved: 'Proposal approved.',
    rejected: 'Proposal rejected.',
    withdrawn: 'Proposal withdrawn.',
    close: 'Close',
    held: 'Close this panel before starting another proposal decision. Retained requests remain in Trip recovery.',
    ended: 'This proposal review ended. Reopen it in the current Trip.',
  },
  es: {
    details: 'Detalles de la propuesta',
    approve: 'Revisar aprobación',
    reject: 'Revisar rechazo',
    withdraw: 'Revisar retirada',
    confirmApprove: 'Confirmar aprobación',
    confirmReject: 'Confirmar rechazo',
    confirmWithdraw: 'Confirmar retirada',
    approved: 'Propuesta aprobada.',
    rejected: 'Propuesta rechazada.',
    withdrawn: 'Propuesta retirada.',
    close: 'Cerrar',
  },
  ar: {
    details: 'تفاصيل المقترح',
    approve: 'مراجعة الموافقة',
    reject: 'مراجعة الرفض',
    withdraw: 'مراجعة السحب',
    confirmApprove: 'تأكيد الموافقة',
    confirmReject: 'تأكيد الرفض',
    confirmWithdraw: 'تأكيد السحب',
    approved: 'تمت الموافقة على المقترح.',
    rejected: 'تم رفض المقترح.',
    withdrawn: 'تم سحب المقترح.',
    close: 'إغلاق',
  },
};
const cases = [
  ...['payment', 'settlement'].flatMap((kind) =>
    ['approve', 'reject', 'withdraw', 'unknown', 'cancelled', 'superseded', 'fail'].map((mode) => ['en', kind, mode])
  ),
  ['en', 'payment', 'pause'],
  ['en', 'payment', 'expire'],
  ['en', 'payment', 'language'],
  ...['es', 'ar'].flatMap((lang) => ['payment', 'settlement'].map((kind) => [lang, kind, 'approve'])),
];
try {
  for (const [device, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
    ['phone', { width: 390, height: 844 }],
  ])
    for (const [language, kind, mode] of cases) {
      const context = await browser.newContext({ viewport, serviceWorkers: 'block' }),
        page = await context.newPage(),
        errors = [],
        external = [];
      const t = labels[language];
      page.setDefaultTimeout(15000);
      page.on('pageerror', (e) => errors.push(e.message));
      await page.route('**/*', (route) => {
        if (new URL(route.request().url()).origin === 'http://127.0.0.1:5799') return route.continue();
        external.push(route.request().url());
        return route.abort();
      });
      try {
        await page.goto(
          'http://127.0.0.1:5799/tests/browser/payment-review.html?' +
            new URLSearchParams({ lang: language, kind, mode }),
          { waitUntil: 'domcontentloaded', timeout: 45000 }
        );
        await page.getByRole('button', { name: 'Open fixture', exact: true }).click();
        const dialog = page.getByRole('dialog');
        await dialog.getByRole('button', { name: /1 · / }).click();
        const details = dialog.getByRole('region', { name: t.details, exact: true });
        await details.waitFor();
        assert.equal(await page.locator('html').getAttribute('dir'), language === 'ar' ? 'rtl' : 'ltr');
        assert((await details.locator('bdi[dir="ltr"]').count()) > 0);
        assert(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
        const box = await dialog.boundingBox();
        assert(box.x >= 0 && box.x + box.width <= viewport.width + 1);
        const metrics = () => page.evaluate(() => window.__paymentReview.metrics());
        assert.equal((await metrics()).commands, 0);
        await page.screenshot({
          path: resolve(output, device + '-' + language + '-' + kind + '-' + mode + '.png'),
          fullPage: true,
        });
        const action = mode === 'reject' ? 'reject' : mode === 'withdraw' ? 'withdraw' : 'approve';
        await dialog.getByRole('button', { name: t[action], exact: true }).click();
        const confirm = dialog.getByRole('button', {
          name: t['confirm' + action[0].toUpperCase() + action.slice(1)],
          exact: true,
        });
        await confirm.waitFor();
        assert.equal((await metrics()).commands, 0);
        if (mode === 'expire') {
          await page.evaluate(() => window.__paymentReview.expire());
          await page.getByText(t.ended, { exact: true }).waitFor();
          assert.equal((await metrics()).commands, 0);
        } else {
          await confirm.click();
          if (mode === 'pause' || mode === 'language') {
            await page.waitForFunction(() => window.__paymentReview.metrics().commands === 1);
            assert(await dialog.getByRole('button', { name: t.close, exact: true }).last().isDisabled());
            if (mode === 'pause') await page.evaluate(() => window.__paymentReview.pause());
            else await page.evaluate(() => window.__paymentReview.language('es'));
            await page.evaluate(() => window.__paymentReview.release());
          }
          if (mode === 'unknown' || mode === 'fail') {
            await dialog.getByText(t.held, { exact: true }).waitFor();
            assert.equal(await dialog.getByText('Modeled reply lost.', { exact: true }).count(), 0);
          } else if (mode === 'cancelled' || mode === 'superseded')
            await dialog
              .getByText(
                mode === 'cancelled'
                  ? 'The original decision was cancelled.'
                  : 'The original decision was superseded. Reload proposals for the current result.',
                { exact: true }
              )
              .waitFor();
          else
            await dialog
              .getByText(
                (mode === 'language' ? labels.es : t)[
                  action === 'reject' ? 'rejected' : action === 'withdraw' ? 'withdrawn' : 'approved'
                ],
                { exact: true }
              )
              .waitFor();
          assert.equal((await metrics()).commands, 1);
          assert.equal((await metrics()).attempts, 1);
          assert.equal(await dialog.getByRole('button', { name: /^(Confirm|Confirmar|تأكيد)/ }).count(), 0);
          await dialog
            .getByRole('button', { name: mode === 'language' ? labels.es.close : t.close, exact: true })
            .last()
            .click();
          assert.equal(await dialog.count(), 0);
        }
        assert.deepEqual(errors, []);
        assert.deepEqual(external, []);
        results.push({ device, language, kind, mode, passed: true, metrics: await metrics() });
        console.log(JSON.stringify(results.at(-1)));
      } catch (error) {
        await page.screenshot({ path: resolve(output, 'failure.png'), fullPage: true });
        await writeFile(
          resolve(output, 'failure.json'),
          JSON.stringify(
            {
              error: String(error),
              device,
              language,
              kind,
              mode,
              errors,
              external,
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

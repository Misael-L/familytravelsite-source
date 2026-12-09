/** Actual shared payment form, strict originals and owned source DB; modeled workspace/results. */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
const output = process.argv[2]
  ? resolve(process.argv[2])
  : await mkdtemp('/private/tmp/family-payment-controls-renderer-');
await mkdir(output, { recursive: true, mode: 0o700 });
const checks = [],
  errors = [],
  blocked = [];
const env = {
  VITE_DATA_PLANE: 'supabase',
  VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
  VITE_SUPABASE_ANON_KEY: 'synthetic-no-auth-no-network',
  VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
  VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_PAYMENT_RETRY_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
  VITE_FAMILY_COSTS_PAYMENT_CONTROLS_QUALIFICATION: 'local-exact-v1',
};
const labels = {
  en: {
    amount: 'Payment amount',
    currency: 'Currency',
    rate: 'Exchange rate',
    note: 'Note',
    review: 'Review payment',
    reviewUndo: 'Review undo',
    region: 'Payment review',
    confirm: 'Record payment',
    undo: 'Confirm undo',
    submit: 'Submit proposal',
    held: 'The original payment request is held. Check it through Trip recovery.',
    ended: 'This payment form ended. Reopen it in the current Trip.',
    tooLong: 'Shorten the note; it exceeds the saved text limit.',
  },
  es: {
    amount: 'Importe del pago',
    currency: 'Moneda',
    rate: 'Tipo de cambio',
    note: 'Nota',
    review: 'Revisar pago',
    reviewUndo: 'Revisar anulación',
    region: 'Revisión del pago',
    confirm: 'Registrar pago',
    undo: 'Confirmar anulación',
    submit: 'Enviar propuesta',
    held: 'La solicitud de pago original está retenida. Consúltala en la recuperación del viaje.',
    ended: 'Este formulario de pago terminó. Ábrelo de nuevo en el viaje actual.',
    tooLong: 'Acorta la nota; supera el límite del texto guardado.',
  },
  ar: {
    amount: 'مبلغ الدفعة',
    currency: 'العملة',
    rate: 'سعر الصرف',
    note: 'ملاحظة',
    review: 'مراجعة الدفعة',
    reviewUndo: 'مراجعة التراجع',
    region: 'مراجعة الدفع',
    confirm: 'تسجيل الدفعة',
    undo: 'تأكيد التراجع',
    submit: 'إرسال المقترح',
    held: 'طلب الدفع الأصلي معلق. تحقّق منه عبر استرداد الرحلة.',
    ended: 'انتهى نموذج الدفع. أعد فتحه في الرحلة الحالية.',
    tooLong: 'اختصر الملاحظة؛ فقد تجاوزت حد النص المحفوظ.',
  },
};
const cases = [
  ...[
    'manual_wide',
    'manual_foreign_three',
    'edit_preserve',
    'undo',
    'quick',
    'all',
    'unknown',
    'oversized',
    'propose',
    'proposal_refresh',
    'review_failure',
    'submit_failure',
    'pause',
  ].map((mode) => ['en', mode]),
  ...['es', 'ar'].flatMap((lang) => ['manual_wide', 'quick', 'oversized'].map((mode) => [lang, mode])),
];
let server, browser;
try {
  server = await createServer({
    root: process.cwd(),
    configFile: resolve('vite.family-copy.config.ts'),
    envDir: false,
    define: Object.fromEntries(Object.entries(env).map(([k, v]) => ['import.meta.env.' + k, JSON.stringify(v)])),
    server: { host: '127.0.0.1', port: 0, hmr: false },
    clearScreen: false,
  });
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const [profile, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
    ['phone', { width: 390, height: 844 }],
  ])
    for (const [lang, mode] of cases) {
      const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
      let page;
      try {
        await context.route('**/*', (route) => {
          const u = new URL(route.request().url());
          if (u.origin !== origin || /^\/api(?:\/|$)/.test(u.pathname)) {
            blocked.push(u.origin + u.pathname);
            return route.abort();
          }
          return route.continue();
        });
        page = await context.newPage();
        page.setDefaultTimeout(15000);
        page.on('pageerror', (e) => errors.push({ profile, lang, mode, message: String(e) }));
        await page.goto(
          origin + '/tests/browser/family-costs-payments/index.html?' + new URLSearchParams({ mode, lang }),
          { waitUntil: 'domcontentloaded', timeout: 60000 }
        );
        const dialog = page.getByRole('dialog'),
          t = labels[lang],
          reviewButton = dialog.getByRole('button', { name: mode === 'undo' ? t.reviewUndo : t.review, exact: true });
        await reviewButton.waitFor();
        if (
          [
            'manual_wide',
            'manual_foreign_three',
            'unknown',
            'propose',
            'proposal_refresh',
            'review_failure',
            'submit_failure',
            'pause',
          ].includes(mode)
        )
          await page
            .getByLabel(t.amount, { exact: true })
            .fill(mode === 'manual_wide' ? '90071992547409.93' : mode === 'manual_foreign_three' ? '1.001' : '5.00');
        if (mode === 'manual_foreign_three') {
          await page.getByLabel(t.currency, { exact: true }).selectOption('KWD');
          assert.equal(await page.getByLabel(t.rate, { exact: true }).inputValue(), '');
          await page.getByLabel(t.rate, { exact: true }).fill('1.25');
        }
        if (mode === 'oversized') {
          await page.getByLabel(t.note, { exact: true }).fill('€'.repeat(6667));
          assert(await reviewButton.isDisabled());
          await page.getByText(t.tooLong, { exact: true }).waitFor();
          assert.equal((await page.evaluate(() => globalThis.paymentFixture.model())).reviews.length, 0);
          await page.getByLabel(t.note, { exact: true }).fill('Corrected synthetic note');
          assert(await reviewButton.isEnabled());
        } else if (mode !== 'undo') await page.getByLabel(t.note, { exact: true }).fill('Synthetic payment note');
        assert.equal((await page.evaluate(() => globalThis.paymentFixture.model())).attempts.length, 0);
        await reviewButton.click();
        if (mode === 'review_failure') {
          await page.getByText('The payment review could not open.', { exact: true }).waitFor();
          assert.equal(await page.getByText('Opaque preparation diagnostic', { exact: true }).count(), 0);
          assert.equal((await page.evaluate(() => globalThis.paymentFixture.model())).attempts.length, 0);
          assert.equal(await page.getByRole('button', { name: t.confirm, exact: true }).count(), 0);
        } else {
          const review = page.getByRole('region', { name: t.region, exact: true });
          await review.waitFor();
          assert.equal((await page.evaluate(() => globalThis.paymentFixture.model())).attempts.length, 0);
          if (mode === 'manual_wide')
            for (const exact of await review.getByText('90071992547409.93 USD', { exact: true }).all()) {
              assert.equal(await exact.evaluate((e) => e.tagName), 'BDI');
              assert.equal(await exact.getAttribute('dir'), 'ltr');
            }
          if (mode === 'manual_foreign_three') {
            assert((await review.innerText()).includes('1.001 KWD'));
            assert((await review.innerText()).includes('Converted total: 1.25 USD'));
          }
          assert.equal(await page.locator('html').getAttribute('dir'), lang === 'ar' ? 'rtl' : 'ltr');
          assert(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
          const confirm = page.getByRole('button', {
            name: mode === 'undo' ? t.undo : mode === 'propose' || mode === 'proposal_refresh' ? t.submit : t.confirm,
            exact: true,
          });
          await confirm.scrollIntoViewIfNeeded();
          const box = await confirm.boundingBox();
          assert(box && box.y >= 0 && box.y + box.height <= viewport.height + 1);
          await page.screenshot({ path: resolve(output, profile + '-' + lang + '-' + mode + '.png') });
          await confirm.click();
          if (mode === 'pause') {
            await page.waitForFunction(() => globalThis.paymentFixture.model().attempts.length === 1);
            assert.equal(await page.getByRole('button', { name: t.confirm, exact: true }).count(), 0);
            await page.evaluate(() => globalThis.paymentFixture.release());
          }
          if (mode === 'unknown') {
            await page.getByText(t.held, { exact: true }).waitFor();
            assert.equal(await page.getByRole('button', { name: t.confirm, exact: true }).count(), 0);
            await page.evaluate(() => globalThis.paymentFixture.end());
            await page.getByText(t.ended, { exact: true }).waitFor();
          } else if (mode === 'proposal_refresh') {
            await page.getByText('Proposal saved. Reopen the Trip to refresh its status.', { exact: true }).waitFor();
            assert.equal(
              await page.getByText('Payment saved. Reopen the Trip to refresh Costs.', { exact: true }).count(),
              0
            );
          } else if (mode === 'submit_failure') {
            await page
              .getByText('Payment not confirmed. Check the original request through Trip recovery.', { exact: true })
              .waitFor();
            assert.equal(await page.getByText('Modeled reply unavailable.', { exact: true }).count(), 0);
            await page.evaluate(() => globalThis.paymentFixture.language('es'));
            await page
              .getByText('Pago sin confirmar. Consulta la solicitud original en la recuperación del viaje.', {
                exact: true,
              })
              .waitFor();
          } else await page.getByText('Saved fixture', { exact: true }).waitFor();
          const model = await page.evaluate(() => globalThis.paymentFixture.model());
          assert.equal(model.attempts.length, 1);
          const original = model.attempts[0];
          if (mode === 'manual_wide') assert.equal(original.command.desired.amount, '90071992547409.93');
          if (mode === 'edit_preserve') assert.equal(original.command.desired.fx_selection.mode, 'preserve');
          if (mode === 'undo') assert.equal(original.command.action, 'delete');
          if (mode === 'propose' || mode === 'proposal_refresh')
            assert.equal(original.format, 'family.payment-governance-original.v1');
        }
        checks.push({ profile, lang, mode, passed: true, modeled_host: true });
        console.log(JSON.stringify(checks.at(-1)));
      } catch (error) {
        if (page) await page.screenshot({ path: resolve(output, 'failure.png'), fullPage: true });
        throw error;
      } finally {
        await context.close();
      }
    }
  assert.deepEqual(errors, []);
  assert.deepEqual(blocked, []);
  await writeFile(
    resolve(output, 'browser-proof.json'),
    JSON.stringify(
      {
        format: 'family.payment-form-renderer.v2',
        complete: true,
        cases: checks.length,
        checks,
        errors,
        blocked,
        synthetic_source_owner: true,
        workspace_modeled: true,
        status_results_modeled: true,
        real_services: false,
        actual_whole_App: false,
        actual_Costs_entry_in_browser: false,
        durable_business_write_qualified: false,
        hosted_changes: false,
      },
      null,
      2
    ) + '\n'
  );
} catch (error) {
  await writeFile(
    resolve(output, 'failure.json'),
    JSON.stringify({ message: String(error), errors, blocked }, null, 2) + '\n'
  );
  throw error;
} finally {
  await browser?.close();
  await server?.close();
  await writeFile(
    resolve(output, 'cleanup.json'),
    JSON.stringify(
      {
        complete: true,
        browser_closed: true,
        owned_server_closed: !server?.httpServer?.listening,
        hosted_changes: false,
      },
      null,
      2
    ) + '\n'
  );
}

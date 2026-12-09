/** Shared panel renderer only: modeled ports, no Auth/RPC, durable writes or complete-App acceptance. */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
const output = process.argv[2];
if (!output) throw Error('Explicit output directory required');
await mkdir(output, { recursive: true });
const words = {
  en: {
    title: 'Saved work recovery',
    check: 'Check original save',
    retry: 'Retry original save',
    retryCancel: 'Retry original cancellation',
    cancel: 'Cancel original booking save…',
    confirm: 'Confirm cancellation',
    keep: 'Keep original save',
    unknown:
      'The original save is still unresolved. It has been retained unchanged. Retry sends that same original command.',
    unknownCancel:
      'The cancellation is unresolved. The original remains retained; retry repeats the same cancellation.',
    error: 'This recovery action could not be confirmed. Inspect or export the saved original before trying again.',
    committed: 'The original save is confirmed. Loading the current Trip…',
    proposed: 'The proposal is saved for review. Loading the current Trip…',
    rejected: 'The proposal was rejected. Loading the current Trip…',
    superseded: 'This review attempt did not decide the proposal. Loading its current state…',
    export: 'Export retained work',
  },
  es: {
    title: 'Recuperación del trabajo guardado',
    check: 'Consultar guardado original',
    retry: 'Reintentar guardado original',
    retryCancel: 'Reintentar cancelación original',
    cancel: 'Cancelar guardado original de la reserva…',
    confirm: 'Confirmar cancelación',
    keep: 'Conservar guardado original',
    unknown:
      'El guardado original sigue sin resolverse y se conserva sin cambios. Reintentar envía el mismo comando original.',
    unknownCancel:
      'La cancelación sigue sin resolverse. El original se conserva; reintentar repite la misma cancelación.',
    error:
      'No se pudo confirmar esta acción de recuperación. Inspecciona o exporta el original guardado antes de volver a intentarlo.',
    committed: 'El guardado original está confirmado. Cargando el viaje actual…',
    proposed: 'La propuesta se ha guardado para revisión. Cargando el viaje actual…',
    rejected: 'Se rechazó la propuesta. Cargando el viaje actual…',
    superseded: 'Este intento de revisión no decidió la propuesta. Cargando su estado actual…',
    export: 'Exportar cambios conservados',
  },
  ar: {
    title: 'استعادة العمل المحفوظ',
    check: 'التحقق من الحفظ الأصلي',
    retry: 'إعادة محاولة الحفظ الأصلي',
    retryCancel: 'إعادة محاولة الإلغاء الأصلي',
    cancel: 'إلغاء حفظ الحجز الأصلي…',
    confirm: 'تأكيد الإلغاء',
    keep: 'الإبقاء على الحفظ الأصلي',
    unknown: 'لم يُحسم الحفظ الأصلي بعد. تم الاحتفاظ به دون تغيير. ترسل إعادة المحاولة الأمر الأصلي نفسه.',
    unknownCancel: 'لم يُحسم الإلغاء بعد. ما زال الأصل محفوظًا؛ تكرر إعادة المحاولة الإلغاء نفسه.',
    error: 'تعذّر تأكيد إجراء الاستعادة هذا. افحص الأصل المحفوظ أو صدّره قبل المحاولة مجددًا.',
    committed: 'تم تأكيد الحفظ الأصلي. جارٍ تحميل الرحلة الحالية…',
    proposed: 'تم حفظ المقترح للمراجعة. جارٍ تحميل الرحلة الحالية…',
    rejected: 'رُفض المقترح. جارٍ تحميل الرحلة الحالية…',
    superseded: 'لم تحسم محاولة المراجعة هذه المقترح. جارٍ تحميل حالته الحالية…',
    export: 'تصدير التعديلات المحفوظة',
  },
};
const checks = [],
  errors = [],
  blocked = [];
let browser, server;
try {
  server = await createServer({
    root: process.cwd(),
    configFile: resolve('vite.family-copy.config.ts'),
    envDir: false,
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
    const context = await browser.newContext({ viewport });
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
    try {
      for (const lang of ['en', 'es', 'ar'])
        for (const mode of [
          'unknown',
          'cancellation_unknown',
          'confirm_keep',
          'confirm_cancel',
          'failure',
          'offline',
          'retired',
          'committed',
          'proposed',
          'rejected',
          'superseded',
        ]) {
          const w = words[lang];
          await page.goto(origin + '/tests/browser/family-recovery-panel/index.html?lang=' + lang + '&mode=' + mode);
          const panel = page.getByRole('region', { name: w.title, exact: true });
          await panel.waitFor({ timeout: 60000 });
          const check = panel.getByRole('button', { name: w.check, exact: true });
          await check.waitFor();
          let model = await page.evaluate(() => globalThis.panelFixture.model());
          assert.equal(model.inspections, 1);
          assert(model.original_unchanged);
          if (mode === 'unknown' || mode === 'cancellation_unknown') {
            const retry = panel.getByRole('button', {
              name: mode === 'unknown' ? w.retry : w.retryCancel,
              exact: true,
            });
            await retry.evaluate((el) => {
              el.click();
              el.click();
            });
            await page.waitForFunction(() => globalThis.panelFixture.model().retries === 1);
            await page.evaluate(() => globalThis.panelFixture.finish());
            await panel.getByText(mode === 'unknown' ? w.unknown : w.unknownCancel, { exact: true }).waitFor();
            const switched = lang === 'es' ? 'ar' : 'es';
            await page.evaluate((value) => globalThis.panelFixture.language(value), switched);
            await page
              .getByText(mode === 'unknown' ? words[switched].unknown : words[switched].unknownCancel, { exact: true })
              .waitFor();
            model = await page.evaluate(() => globalThis.panelFixture.model());
            assert.equal(model.retries, 1);
            assert.equal(model.inspections, 1);
          } else if (mode === 'confirm_keep' || mode === 'confirm_cancel') {
            await panel.getByRole('button', { name: w.cancel, exact: true }).click();
            const confirmation = panel.getByRole('group');
            await confirmation.waitFor();
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
            await page.screenshot({
              path: output + '/' + profile + '-' + lang + '-' + mode + '-prepared.png',
              fullPage: true,
            });
            assert.equal((await page.evaluate(() => globalThis.panelFixture.model())).cancels, 0);
            if (mode === 'confirm_keep') {
              await confirmation.getByRole('button', { name: w.keep, exact: true }).click();
              assert.equal(await panel.getByRole('group').count(), 0);
            } else {
              await confirmation.getByRole('button', { name: w.confirm, exact: true }).click();
              await page.waitForFunction(() => globalThis.panelFixture.model().cancels === 1);
              await page.getByText(/./).first().waitFor();
              assert.equal((await page.evaluate(() => globalThis.panelFixture.model())).refreshes, 1);
            }
          } else if (mode === 'failure') {
            await check.click();
            await panel.getByText(w.error, { exact: true }).waitFor();
            assert(!(await panel.innerText()).includes('Opaque private RPC diagnostic'));
          } else if (mode === 'offline') {
            assert(await check.isDisabled());
            assert(await panel.getByRole('button', { name: w.cancel, exact: true }).isDisabled());
            await panel.getByRole('button', { name: w.export, exact: true }).click();
            await page.waitForFunction(() => globalThis.panelFixture.model().exports === 1);
          } else if (mode === 'retired') {
            await page.evaluate(() => globalThis.panelFixture.end());
            await check.click();
          } else {
            await check.click();
            await page.getByText(w[mode], { exact: true }).waitFor();
            await page.waitForFunction(() => globalThis.panelFixture.model().refreshes === 1);
          }
          model = await page.evaluate(() => globalThis.panelFixture.model());
          assert(model.original_unchanged);
          assert.equal(model.cancels, mode === 'confirm_cancel' ? 1 : 0);
          assert.equal(model.retries, ['unknown', 'cancellation_unknown'].includes(mode) ? 1 : 0);
          if (mode === 'retired' || mode === 'offline') assert.equal(model.checks, 0);
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          assert(!(await page.locator('body').innerText()).includes('family.recovery.'));
          if (['unknown', 'confirm_keep', 'confirm_cancel'].includes(mode))
            await page.screenshot({ path: output + '/' + profile + '-' + lang + '-' + mode + '.png', fullPage: true });
          checks.push({
            profile,
            lang,
            mode,
            actual_shared_panel: true,
            modeled_ports: true,
            original_unchanged: true,
            locale_changes_do_not_dispatch: true,
            viewport_fits: true,
            canonical_refresh_completion_qualified: false,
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
        format: 'family.shared-retained-recovery-renderer.v1',
        complete: true,
        cases: checks.length,
        checks,
        errors,
        blocked,
        actual_whole_App: false,
        actual_Auth_RPC: false,
        durable_business_write_qualified: false,
      },
      null,
      2
    ) + '\n'
  );
  console.log(JSON.stringify({ complete: true, cases: checks.length, output }));
} catch (error) {
  await writeFile(
    output + '/failure.json',
    JSON.stringify({ message: String(error), errors, blocked }, null, 2) + '\n'
  );
  throw error;
} finally {
  await browser?.close();
  await server?.close();
  await writeFile(
    output + '/cleanup.json',
    JSON.stringify({ complete: true, browser_closed: true, owned_server_closed: true }) + '\n'
  );
}

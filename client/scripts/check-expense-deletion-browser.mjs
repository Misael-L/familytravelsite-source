/** Actual Costs entries and deletion dialog, synthetic owner, modeled status-only workspace. No business write qualification. */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
const output = process.argv[2] ?? (await mkdtemp('/private/tmp/family-expense-deletion-renderer-')),
  checks = [],
  errors = [],
  blocked = [];
const env = {
  VITE_DATA_PLANE: 'supabase',
  VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
  VITE_SUPABASE_ANON_KEY: 'synthetic-no-auth-no-network',
  VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
  VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
  VITE_FAMILY_COSTS_READ_CONTROLS_QUALIFICATION: 'local-exact-v1',
  VITE_FAMILY_COSTS_EXPENSE_DELETE_QUALIFICATION: 'local-exact-v1',
};
await mkdir(output, { recursive: true });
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
    try {
      for (const mode of ['direct_list', 'propose_table', 'unknown_details', 'private_end', 'wide', 'three']) {
        await page.goto(origin + '/tests/browser/family-costs-deletion/index.html?mode=' + mode);
        const row = page.getByRole('button', { name: 'Remove Exact original', exact: true });
        await row.waitFor({ timeout: 60000 });
        if (mode === 'propose_table') await page.getByRole('button', { name: 'Table', exact: true }).click();
        if (mode === 'unknown_details') {
          await page.getByRole('button', { name: 'Details for Exact original', exact: true }).click();
          await page.getByRole('button', { name: 'Remove expense', exact: true }).click();
        } else await row.click();
        const review = page.getByRole('button', { name: 'Review removal', exact: true });
        await review.waitFor();
        let model = await page.evaluate(() => globalThis.deletionFixture.model());
        assert.equal(model.attempts.length, 0);
        if (mode === 'private_end') {
          await page.evaluate(() => globalThis.deletionFixture.end());
          await page.getByText('This expense form ended. Reopen it in the current Trip.', { exact: true }).waitFor();
          model = await page.evaluate(() => globalThis.deletionFixture.model());
          assert.equal(model.attempts.length, 0);
          checks.push({
            profile,
            mode,
            actual_Costs_entry: true,
            private_end_refused_before_review: true,
            modeled_attempts: 0,
          });
          continue;
        }
        const dialog = page.getByRole('dialog');
        if (mode === 'wide') assert((await dialog.innerText()).includes('90071992547409.93 EUR'));
        if (mode === 'three') assert((await dialog.innerText()).includes('1.001 KWD'));
        assert((await dialog.innerText()).includes('Original receipt files stay available in Files.'));
        assert((await dialog.innerText()).includes('Recorded payments stay saved.'));
        await review.click();
        const confirm = page.getByRole('button', {
          name: mode === 'propose_table' ? 'Submit removal proposal' : 'Remove expense',
          exact: true,
        });
        await confirm.waitFor();
        model = await page.evaluate(() => globalThis.deletionFixture.model());
        assert.equal(model.attempts.length, 0);
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(
            document
              .getAnimations()
              .filter((a) => a.effect?.getTiming().iterations !== Infinity)
              .map((a) => a.finished.catch(() => {}))
          );
        });
        await confirm.scrollIntoViewIfNeeded();
        const box = await confirm.boundingBox();
        assert(box && box.y >= 0 && box.y + box.height <= viewport.height + 1);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (['wide', 'three', 'propose_table'].includes(mode))
          await page.screenshot({ path: output + '/' + profile + '-' + mode + '-review.png' });
        await confirm.click();
        if (mode === 'unknown_details') {
          await page
            .getByText('Removal not confirmed. Check the original request through Trip recovery.', { exact: true })
            .waitFor();
          assert.equal(await page.getByRole('button', { name: 'Remove expense', exact: true }).count(), 0);
        } else await dialog.waitFor({ state: 'detached' });
        model = await page.evaluate(() => globalThis.deletionFixture.model());
        assert.equal(model.attempts.length, 1);
        assert.equal(model.attempts[0].command.action, 'delete');
        assert.equal(model.attempts[0].command.publication, mode === 'propose_table' ? 'propose' : 'direct');
        assert.equal(model.real_services, false);
        assert.equal(model.durable_business_writes, false);
        checks.push({
          profile,
          mode,
          actual_Costs_entry: true,
          review_before_dispatch: true,
          exact_saved_amount_and_FX: true,
          confirm_reachable: true,
          fits_viewport: true,
          modeled_attempts: 1,
        });
      }
      const words = {
        es: {
          remove: 'Quitar gasto',
          row: 'Quitar Exact original',
          review: 'Revisar eliminación',
          proposal: 'Enviar propuesta de eliminación',
          draft: 'Borrador de gasto sin enviar',
          check: 'Consultar borrador conservado',
          cancel: 'Cancelar borrador…',
          keep: 'Conservar borrador',
          confirm: 'Confirmar cancelación del borrador',
          upload: 'Continuar subida de recibos',
          prepare: 'Preparar guardado del gasto',
        },
        ar: {
          remove: 'إزالة المصروف',
          row: 'إزالة Exact original',
          review: 'مراجعة الحذف',
          proposal: 'إرسال مقترح الحذف',
          draft: 'مسودة مصروف غير مرسلة',
          check: 'التحقق من المسودة المحفوظة',
          cancel: 'إلغاء المسودة…',
          keep: 'الاحتفاظ بالمسودة',
          confirm: 'تأكيد إلغاء المسودة',
          upload: 'متابعة رفع الإيصالات',
          prepare: 'تحضير حفظ المصروف',
        },
      };
      for (const lang of ['es', 'ar']) {
        const w = words[lang];
        for (const mode of ['wide', 'three', 'propose_table']) {
          await page.goto(origin + '/tests/browser/family-costs-deletion/index.html?lang=' + lang + '&mode=' + mode);
          const row = page.getByRole('button', { name: w.row, exact: true });
          await row.waitFor({ timeout: 60000 });
          await row.click();
          const dialog = page.getByRole('dialog');
          await page.getByRole('button', { name: w.review, exact: true }).click();
          const confirm = page.getByRole('button', {
            name: mode === 'propose_table' ? w.proposal : w.remove,
            exact: true,
          });
          await confirm.waitFor();
          const text = await dialog.innerText();
          assert(!text.includes('costs.'));
          if (mode === 'wide') assert(text.includes('90071992547409.93 EUR'));
          if (mode === 'three') assert(text.includes('1.001 KWD'));
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          assert.equal(await dialog.locator('bdi[dir=ltr]').count(), 2);
          await confirm.scrollIntoViewIfNeeded();
          const box = await confirm.boundingBox();
          assert(box && box.y >= 0 && box.y + box.height <= viewport.height + 1);
          await page.screenshot({ path: output + '/' + profile + '-' + lang + '-' + mode + '.png' });
          await confirm.click();
          await dialog.waitFor({ state: 'detached' });
          const m = await page.evaluate(() => globalThis.deletionFixture.model());
          assert.equal(m.attempts.length, 1);
          assert.equal(m.attempts[0].command.publication, mode === 'propose_table' ? 'propose' : 'direct');
          checks.push({
            profile,
            lang,
            mode,
            actual_Costs_entry: true,
            review_before_dispatch: true,
            exact_values: true,
            modeled_attempts: 1,
          });
        }
        for (const mode of ['draft_cancel', 'draft_offline', 'draft_readonly', 'draft_prepare', 'draft_upload']) {
          await page.goto(origin + '/tests/browser/family-costs-deletion/index.html?lang=' + lang + '&mode=' + mode);
          const region = page.getByRole('region', { name: w.draft, exact: true });
          await region.waitFor({ timeout: 60000 });
          assert((await region.innerText()).includes('90071992547409.93 EUR'));
          await region.getByRole('button', { name: w.check, exact: true }).click();
          assert.equal((await page.evaluate(() => globalThis.draftFixture.model())).checked, 1);
          const next = region.getByRole('button', {
            name: mode === 'draft_prepare' ? w.prepare : w.upload,
            exact: true,
          });
          if (mode === 'draft_offline' || mode === 'draft_readonly') assert(await next.isDisabled());
          if (mode === 'draft_readonly')
            assert(await region.getByRole('button', { name: w.cancel, exact: true }).isDisabled());
          if (mode === 'draft_cancel') {
            await region.getByRole('button', { name: w.cancel, exact: true }).click();
            assert.equal((await page.evaluate(() => globalThis.draftFixture.model())).withdrawn, 0);
            await region.getByRole('button', { name: w.keep, exact: true }).click();
            assert.equal(await region.getByRole('button', { name: w.confirm, exact: true }).count(), 0);
            await region.getByRole('button', { name: w.cancel, exact: true }).click();
            await region.getByRole('button', { name: w.confirm, exact: true }).click();
            await region.waitFor({ state: 'detached' });
          } else if (mode === 'draft_prepare') {
            await next.click();
            await region.waitFor({ state: 'detached' });
          } else if (mode === 'draft_upload') {
            await next.click();
            await region.getByRole('button', { name: w.prepare, exact: true }).waitFor();
          }
          const m = await page.evaluate(() => globalThis.draftFixture.model());
          assert.equal(m.submitted, 0);
          assert.equal(m.authenticated_requests, 0);
          assert.equal(m.withdrawn, mode === 'draft_cancel' ? 1 : 0);
          assert.equal(m.prepared, mode === 'draft_prepare' ? 1 : 0);
          assert.equal(m.continued, mode === 'draft_upload' ? 1 : 0);
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          await page.screenshot({ path: output + '/' + profile + '-' + lang + '-' + mode + '.png' });
          checks.push({
            profile,
            lang,
            mode,
            actual_recovery_container: true,
            modeled_draft_port: true,
            exact_values: true,
            separate_cancellation_and_preparation: true,
            submitted: 0,
            authenticated_requests: 0,
          });
        }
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
        format: 'family.expense-deletion-and-draft-renderer.v2',
        complete: true,
        checks,
        errors,
        blocked,
        synthetic_source_owner: true,
        workspace_modeled: true,
        status_results_modeled: true,
        includes_actual_Costs_entries: true,
        includes_actual_recovery_container: true,
        deletion_cases: checks.filter((c) => c.actual_Costs_entry).length,
        draft_cases: checks.filter((c) => c.actual_recovery_container).length,
        real_services: false,
        actual_whole_App: false,
        durable_business_write_qualified: false,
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
  throw error;
} finally {
  await browser?.close();
  await server?.close();
  await writeFile(
    output + '/cleanup.json',
    JSON.stringify({ complete: true, browser_closed: true, owned_server_closed: true }) + '\n'
  );
}

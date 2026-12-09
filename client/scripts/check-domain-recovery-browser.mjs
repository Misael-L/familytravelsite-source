/** Actual domain recovery UI with modeled ports; no Auth/RPC or durable-write qualification. */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { createServer } from 'vite';
const output = process.argv[2];
if (!output) throw Error('Explicit output directory required');
await mkdir(output, { recursive: true });
async function strings(path) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(await readFile(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } })
      .outputText,
    { exports }
  );
  return exports.default;
}
const catalogues = {};
for (const lang of ['en', 'es', 'ar']) {
  catalogues[lang] = {
    ...(await strings('../family-shared/src/i18n/' + lang + '/common.ts')),
    ...(await strings('../shared/src/i18n/' + lang + '/common.ts')),
    ...(await strings('../shared/src/i18n/' + lang + '/budget.ts')),
  };
}
const financialCases = {
  fx_cancel: ['fx', 'cancelledSubject'],
  bundle_cancel: ['bundle', 'cancelledSubject'],
  receipt_cancel: ['receipt', 'cancelledSubject'],
  expense_review_approved: ['expenseReview', 'reviewApproved'],
  fx_review_dialog: ['fxReview', 'cancelledSubject'],
  payment_proposed: ['payment', 'paymentProposed'],
  payment_approved: ['payment', 'paymentApproved'],
  payment_rejected: ['payment', 'paymentRejected'],
  payment_withdrawn: ['payment', 'paymentWithdrawn'],
  payment_superseded: ['payment', 'paymentSuperseded'],
  settlement_cancel: ['settlement', 'paymentCancelled'],
};
const packCases = [
  'pack_bag_cancel',
  'pack_bag_committed',
  'pack_restore_cancel',
  'pack_parent',
  'pack_parent_unknown',
  'pack_replacement',
];
const checks = [],
  errors = [],
  blocked = [];
let server, browser;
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
    page.on('pageerror', (error) => errors.push({ profile, message: String(error) }));
    try {
      for (const lang of ['en', 'es', 'ar'])
        for (const mode of [...Object.keys(financialCases), ...packCases]) {
          let active = lang;
          const tr = (key, params = {}) => {
              let result = catalogues[active][key] ?? key;
              for (const [k, v] of Object.entries(params)) result = result.replaceAll('{' + k + '}', () => String(v));
              return result;
            },
            domain = (part, params) => tr('family.recovery.domain.' + part, params),
            base = (part) => tr('family.recovery.' + part),
            subjectText = (subject) =>
              ['expense', 'receipt', 'payment', 'settlement'].includes(subject)
                ? tr(
                    {
                      expense: 'costs.exact.expense',
                      receipt: 'costs.receipts.one',
                      payment: 'costs.payment',
                      settlement: 'budget.settlement',
                    }[subject]
                  )
                : domain(subject);
          await page.goto(origin + '/tests/browser/family-domain-recovery/index.html?lang=' + lang + '&mode=' + mode);
          await page.getByRole('region', { name: base('title'), exact: true }).waitFor({ timeout: 60000 });
          if (mode in financialCases) {
            const [subject, result] = financialCases[mode],
              label = domain(mode === 'fx_review_dialog' ? 'cancelSubject' : 'checkSubject', {
                subject: subjectText(subject),
              });
            await page.getByRole('button', { name: label, exact: true }).click();
            if (mode === 'fx_review_dialog') {
              const group = page.getByRole('group');
              await group.waitFor();
              assert.equal((await page.evaluate(() => globalThis.domainFixture.model())).cancels, 0);
              await page.screenshot({
                path: output + '/' + profile + '-' + lang + '-' + mode + '-prepared.png',
                fullPage: true,
              });
              active = lang === 'es' ? 'ar' : 'es';
              await page.evaluate((value) => globalThis.domainFixture.language(value), active);
              await page.getByText(domain('reviewHelp'), { exact: true }).waitFor();
              assert.equal((await page.evaluate(() => globalThis.domainFixture.model())).prepares, 1);
              await page.getByRole('button', { name: base('confirm'), exact: true }).click();
            }
            const expected =
              result === 'paymentSuperseded' ? domain(result) : domain(result, { subject: subjectText(subject) });
            await page.getByText(expected, { exact: true }).waitFor();
            assert(!(await page.locator('body').innerText()).includes('{subject}'));
            if (result.includes('cancelled') || result === 'paymentCancelled')
              assert(
                !(await page.locator('body').innerText()).includes(
                  domain('confirmedSubject', { subject: subjectText(subject) })
                )
              );
          } else {
            const metrics = () => page.evaluate(() => globalThis.domainFixture.model());
            if (mode.startsWith('pack_bag') || mode === 'pack_restore_cancel') {
              const label = domain(mode === 'pack_restore_cancel' ? 'cancelBagRestore' : 'cancelBagChange');
              await page.getByRole('button', { name: label, exact: true }).click();
              await page.getByRole('alertdialog').waitFor();
              assert.equal((await metrics()).cancels, 0);
              await page.getByRole('button', { name: domain('keep'), exact: true }).click();
              assert.equal((await metrics()).cancels, 0);
              await page.getByRole('button', { name: label, exact: true }).click();
            } else if (mode.startsWith('pack_parent')) {
              await page.getByRole('button', { name: domain('findParent'), exact: true }).click();
              await page.getByRole('button', { name: new RegExp('^' + domain('parentRestore')) }).click();
              await page.getByRole('alertdialog').waitFor();
              assert.equal((await metrics()).parent_sends, 0);
            } else {
              await page.getByRole('button', { name: domain('prepareNewList'), exact: true }).click();
              await page.getByRole('alertdialog').waitFor();
              assert.equal((await metrics()).replacement_sends, 0);
            }
            await page.screenshot({
              path: output + '/' + profile + '-' + lang + '-' + mode + '-prepared.png',
              fullPage: true,
            });
            active = lang === 'es' ? 'ar' : 'es';
            await page.evaluate((value) => globalThis.domainFixture.language(value), active);
            await page.getByRole('button', { name: domain('keep'), exact: true }).waitFor();
            await page.getByRole('button', { name: tr('common.confirm'), exact: true }).click();
            if (mode === 'pack_replacement')
              await page.waitForFunction(() => globalThis.domainFixture.model().replacement_sends === 1);
            else
              await page
                .getByText(
                  domain(
                    mode === 'pack_bag_cancel'
                      ? 'bagCancelled'
                      : mode === 'pack_bag_committed'
                        ? 'bagCommitted'
                        : mode === 'pack_restore_cancel'
                          ? 'restoreCancelled'
                          : mode === 'pack_parent_unknown'
                            ? 'parentUnknown'
                            : 'parentRestored'
                  ),
                  { exact: true }
                )
                .waitFor();
          }
          const m = await page.evaluate(() => globalThis.domainFixture.model());
          assert(m.original_unchanged);
          assert.equal(m.retries, 0);
          assert.equal(
            m.cancels,
            ['pack_bag_cancel', 'pack_bag_committed', 'pack_restore_cancel', 'fx_review_dialog'].includes(mode) ? 1 : 0
          );
          assert.equal(m.parent_sends, mode.startsWith('pack_parent') ? 1 : 0);
          assert.equal(m.replacement_sends, mode === 'pack_replacement' ? 1 : 0);
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          assert(!(await page.locator('body').innerText()).includes('family.recovery.'));
          checks.push({
            profile,
            lang,
            mode,
            final_language: active,
            actual_domain_recovery_UI: true,
            modeled_ports_and_result_messages: true,
            original_unchanged: true,
            locale_change_did_not_dispatch: true,
            horizontal_bounds_checked: true,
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
        format: 'family.financial-packing-recovery-renderer.v1',
        complete: true,
        cases: checks.length,
        checks,
        errors,
        blocked,
        actual_Auth_RPC: false,
        actual_whole_App: false,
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

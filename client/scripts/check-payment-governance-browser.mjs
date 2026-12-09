/** Actual Costs reviewer/shared author form; synthetic owner and modeled status-only workspace. No business-write acceptance. */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
const output = await mkdtemp('/private/tmp/family-payment-governance-renderer-'),
  checks = [],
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
  VITE_FAMILY_COSTS_PAYMENT_GOVERNANCE_QUALIFICATION: 'local-exact-v1',
};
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
    try {
      for (const mode of [
        'payment_approve',
        'payment_reject',
        'payment_withdraw',
        'settlement_approve',
        'settlement_reject',
        'settlement_withdraw',
        'unknown',
        'private_end',
        'propose_manual',
        'propose_all',
      ]) {
        const authoring = mode.startsWith('propose_');
        await page.goto(origin + '/tests/browser/family-payment-governance/index.html?mode=' + mode);
        let confirmName;
        if (authoring) {
          await page.getByLabel('Payment action', { exact: true }).waitFor({ timeout: 60000 });
          assert.equal(await page.getByLabel('Payment action', { exact: true }).inputValue(), 'propose');
          if (mode === 'propose_manual')
            await page.getByLabel('Payment amount', { exact: true }).fill('90071992547409.93');
          await page.getByRole('button', { name: 'Review payment', exact: true }).click();
          await page.getByRole('region', { name: 'Payment review', exact: true }).waitFor();
          confirmName = 'Submit proposal';
          if (mode === 'propose_manual')
            assert((await page.getByRole('dialog').innerText()).includes('90071992547409.93 USD'));
        } else {
          await page.getByRole('button', { name: 'Payment proposals', exact: true }).waitFor({ timeout: 60000 });
          await page.getByRole('button', { name: 'Payment proposals', exact: true }).click();
          await page.getByRole('button', { name: /proposal 1/ }).click();
          await page.getByRole('region', { name: 'Proposal details', exact: true }).waitFor();
          const action = mode.endsWith('withdraw') ? 'withdraw' : mode.endsWith('reject') ? 'reject' : 'approve';
          if (action === 'withdraw') {
            assert.equal(await page.getByRole('button', { name: 'Review approval', exact: true }).count(), 0);
            assert.equal(await page.getByRole('button', { name: 'Review rejection', exact: true }).count(), 0);
          } else await page.getByLabel('Decision note', { exact: true }).fill('Checked all recorded amounts');
          await page
            .getByRole('button', {
              name:
                action === 'withdraw'
                  ? 'Review withdrawal'
                  : action === 'reject'
                    ? 'Review rejection'
                    : 'Review approval',
              exact: true,
            })
            .click();
          confirmName =
            action === 'withdraw'
              ? 'Confirm withdrawal'
              : action === 'reject'
                ? 'Confirm rejection'
                : 'Confirm approval';
        }
        const confirm = page.getByRole('button', { name: confirmName, exact: true });
        await confirm.waitFor();
        let model = await page.evaluate(() => globalThis.governanceFixture.model());
        assert.equal(model.attempts.length, 0);
        if (mode === 'private_end') {
          await page.evaluate(() => globalThis.governanceFixture.end());
          await page.getByText('This proposal review ended. Reopen it in the current Trip.', { exact: true }).waitFor();
          model = await page.evaluate(() => globalThis.governanceFixture.model());
          assert.equal(model.attempts.length, 0);
          checks.push({
            profile,
            mode,
            actual_Costs_entry: true,
            private_end_after_review_refused: true,
            modeled_attempts: 0,
          });
          continue;
        }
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
        if (['payment_approve', 'settlement_approve', 'propose_manual', 'propose_all'].includes(mode))
          await page.screenshot({ path: output + '/' + profile + '-' + mode + '-review.png' });
        await confirm.click();
        const message = authoring
          ? 'Proposal submitted'
          : mode === 'unknown'
            ? 'Decision not confirmed. Check the original request through Trip recovery.'
            : mode.endsWith('withdraw')
              ? 'Proposal withdrawn.'
              : mode.endsWith('reject')
                ? 'Proposal rejected.'
                : 'Proposal approved.';
        await page.getByText(message, { exact: true }).waitFor();
        model = await page.evaluate(() => globalThis.governanceFixture.model());
        assert.equal(model.attempts.length, 1);
        assert.equal(model.real_services, false);
        assert.equal(model.durable_business_write_qualified, false);
        assert.equal(
          model.attempts[0].command.kind,
          authoring ? 'propose' : mode.endsWith('withdraw') ? 'withdraw' : 'review'
        );
        assert.equal(await page.getByRole('button', { name: confirmName, exact: true }).count(), 0);
        checks.push({
          profile,
          mode,
          actual_Costs_entry: !authoring,
          separate_review_and_confirmation: true,
          modeled_attempts: 1,
          confirm_reachable: true,
          fits_viewport: true,
          known_result_or_held_explicit: true,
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
        format: 'family.payment-governance-renderer.v1',
        complete: true,
        checks,
        errors,
        blocked,
        synthetic_source_owner: true,
        workspace_modeled: true,
        status_results_modeled: true,
        actual_whole_App: false,
        real_services: false,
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
}

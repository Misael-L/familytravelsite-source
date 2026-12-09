/** Actual Costs controls; modeled workspace only. No Auth, network or durable business writes. */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
const output = process.argv[2] ?? (await mkdtemp('/private/tmp/family-planning-removal-renderer-')),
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
  VITE_FAMILY_EXPENSE_PLANNING_DELETE_QUALIFICATION: 'local-journal-v2',
  VITE_FAMILY_EXPENSE_PLANNING_DELETE_WORKSPACE_QUALIFICATION: 'local-workspace-v2',
  VITE_FAMILY_COSTS_PLANNING_REMOVAL_QUALIFICATION: 'local-controls-v2',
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
    for (const mode of [
      'direct_list',
      'propose_table',
      'unknown_details',
      'private_end',
      'approve',
      'reject',
      'withdraw',
    ]) {
      await page.goto(origin + '/tests/browser/family-costs-planning-removal/index.html?mode=' + mode);
      await page
        .getByRole('button', { name: 'Remove Synthetic typed removal 0', exact: true })
        .waitFor({ timeout: 60000 });
      const reviewMode = ['approve', 'reject', 'withdraw'].includes(mode);
      if (reviewMode) {
        await page.getByRole('button', { name: 'Expense proposals', exact: true }).click();
        await page.getByRole('button', { name: 'Remove expense proposal 1', exact: true }).click();
      } else {
        if (mode === 'propose_table') await page.getByRole('button', { name: 'Table', exact: true }).click();
        if (mode === 'unknown_details') {
          await page.getByRole('button', { name: 'Details for Synthetic typed removal 0', exact: true }).click();
          await page.getByRole('button', { name: 'Remove expense', exact: true }).click();
        } else await page.getByRole('button', { name: 'Remove Synthetic typed removal 0', exact: true }).click();
      }
      if (mode === 'private_end') {
        await page.getByRole('button', { name: 'Review removal', exact: true }).waitFor();
        await page.evaluate(() => globalThis.deletionFixture.end());
        await page.getByText('This expense form ended. Reopen it in the current Trip.', { exact: true }).waitFor();
        const state = await page.evaluate(() => globalThis.deletionFixture.model());
        assert.equal(state.attempts.length, 0);
        checks.push({ profile, mode, private_end_refused: true });
        continue;
      }
      const dialog = page.getByRole('dialog');
      const planning = dialog.getByRole('region', { name: 'Planning counts', exact: true });
      await planning.waitFor();
      assert.match(await planning.innerText(), /2/);
      assert.match(await planning.innerText(), /3/);
      let state = await page.evaluate(() => globalThis.deletionFixture.model());
      assert.equal(state.attempts.length + state.reviews.length, 0);
      if (!reviewMode) await page.getByRole('button', { name: 'Review removal', exact: true }).click();
      const name = reviewMode
        ? mode === 'withdraw'
          ? 'Withdraw proposal'
          : mode === 'approve'
            ? 'Approve proposal'
            : 'Reject proposal'
        : mode === 'propose_table'
          ? 'Submit removal proposal'
          : 'Remove expense';
      const confirm = dialog.getByRole('button', { name, exact: true });
      await confirm.waitFor();
      await confirm.scrollIntoViewIfNeeded();
      const box = await confirm.boundingBox();
      assert(box && box.y >= 0 && box.y + box.height <= viewport.height + 1);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all(
          document
            .getAnimations()
            .filter((a) => a.effect?.getTiming().iterations !== Infinity)
            .map((a) => a.finished.catch(() => {}))
        );
      });
      const close = dialog.locator('footer').getByRole('button', { name: 'Close', exact: true });
      const closeBox = await close.boundingBox();
      assert(closeBox && closeBox.x >= 0 && closeBox.x + closeBox.width <= viewport.width);
      await page.screenshot({ path: output + '/' + profile + '-' + mode + '.png' });
      await confirm.click();
      if (mode === 'unknown_details') {
        await page
          .getByText('Removal not confirmed. Check the original request through Trip recovery.', { exact: true })
          .waitFor();
        assert.equal(await dialog.getByRole('button', { name: 'Remove expense', exact: true }).count(), 0);
      } else if (reviewMode)
        await page
          .getByText(
            mode === 'withdraw'
              ? 'Withdrawn'
              : mode === 'approve'
                ? 'Expense proposal approved. Current expenses have been refreshed.'
                : 'Expense proposal rejected. Current expenses have been refreshed.',
            { exact: true }
          )
          .waitFor();
      else await dialog.waitFor({ state: 'detached' });
      state = await page.evaluate(() => globalThis.deletionFixture.model());
      assert.equal(state.attempts.length + state.reviews.length, 1);
      if (reviewMode) assert.equal(state.reviews[0].args.decision, mode);
      else {
        assert.equal(state.attempts[0].format, 'family.expense-fx-delete-intent.v2');
        assert.equal(state.attempts[0].command.publication, mode === 'propose_table' ? 'propose' : 'direct');
        assert.equal(state.attempts[0].command.context.planning.desired.day_count, 3);
      }
      checks.push({
        profile,
        mode,
        actual_Costs_controls: true,
        saved_planning_visible: true,
        confirm_reachable: true,
        fits_viewport: true,
        one_modeled_attempt: true,
      });
    }
    await context.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(blocked, []);
  await writeFile(
    output + '/proof.json',
    JSON.stringify(
      {
        complete: true,
        checks,
        errors,
        blocked,
        real_services: false,
        durable_business_writes: false,
        exact_compiled_App: false,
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

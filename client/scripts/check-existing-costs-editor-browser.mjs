/** Actual shared editor in an isolated renderer. Workspace/actor are modeled; no Auth/RPC or durable business writes. */
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
const output = await mkdtemp('/private/tmp/family-costs-edit-renderer-'),
  wire = JSON.parse(await readFile('../family-backend/tests/settlementBatchesSqlFixture.json', 'utf8'));
const decimal = (s, u) => {
  const n = s.startsWith('-'),
    d = (n ? s.slice(1) : s).padStart(u + 1, '0');
  return (n ? '-' : '') + (u ? d.slice(0, -u) + '.' + d.slice(-u) : d);
};
let server, browser;
const checks = [],
  errors = [],
  blocked = [];
try {
  server = await createServer({
    root: process.cwd(),
    configFile: resolve('vite.config.js'),
    envDir: false,
    define: Object.fromEntries(
      Object.entries({
        VITE_DATA_PLANE: 'supabase',
        VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
        VITE_SUPABASE_ANON_KEY: 'synthetic-renderer-no-auth-no-network',
        VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
        VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
        VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
        VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
        VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
        VITE_FAMILY_COSTS_EXPENSE_EDIT_QUALIFICATION: 'local-exact-v1',
      }).map(([key, value]) => ['import.meta.env.' + key, JSON.stringify(value)])
    ),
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
      for (const [sample, mode] of [
        ['after_quick', 'save'],
        ['wide_minor', 'save'],
        ['three_decimal', 'save'],
        ['after_quick', 'replace'],
        ['after_quick', 'propose'],
        ['after_quick', 'unknown'],
      ]) {
        await page.goto(origin + '/tests/browser/family-costs-edit/index.html?sample=' + sample + '&mode=' + mode);
        const dialog = page.getByRole('dialog', { name: 'Edit expense', exact: true });
        await dialog.waitFor({ timeout: 60000 });
        await page.evaluate(async () => {
          await document.fonts.ready;
          await Promise.all(
            document
              .getAnimations()
              .filter((a) => a.effect?.getTiming().iterations !== Infinity)
              .map((a) => a.finished.catch(() => {}))
          );
        });
        const entry = wire.cohorts[sample].snapshot.expenses.entries[sample === 'after_quick' ? 1 : 0],
          expected = decimal(entry.state.total_minor, entry.state.currency_minor_unit);
        assert.equal(await page.getByLabel('Total amount', { exact: true }).inputValue(), expected);
        assert.equal(await page.getByLabel('Add receipt files', { exact: true }).count(), 0);
        if (mode === 'replace') {
          await page.getByLabel('Record a new conversion', { exact: true }).check();
          assert(await page.getByRole('button', { name: 'Save changes', exact: true }).isDisabled());
          await page.getByLabel('Exchange rate', { exact: true }).fill('2');
          assert((await page.getByLabel('Conversion preview').innerText()).includes('24.68 USD'));
        } else assert((await dialog.innerText()).includes('Keep the recorded conversion.'));
        await page.getByLabel('Note', { exact: true }).fill('Synthetic edited note');
        if (['wide_minor', 'three_decimal'].includes(sample))
          await page.screenshot({ path: output + '/' + profile + '-' + sample + '.png', fullPage: true });
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const save = page.getByRole('button', {
          name: mode === 'propose' ? 'Propose changes' : 'Save changes',
          exact: true,
        });
        await save.scrollIntoViewIfNeeded();
        const box = await save.boundingBox();
        assert(box && box.y >= 0 && box.y + box.height <= viewport.height + 1, 'Save control must stay reachable');
        await page.getByLabel('Save as').scrollIntoViewIfNeeded();
        if (['wide_minor', 'three_decimal'].includes(sample))
          await page.screenshot({ path: output + '/' + profile + '-' + sample + '-bottom.png', fullPage: true });
        await page
          .getByRole('button', { name: mode === 'propose' ? 'Propose changes' : 'Save changes', exact: true })
          .click();
        if (mode === 'unknown') {
          await page
            .getByText('The save is held. Check its original result through Trip recovery.', { exact: true })
            .waitFor();
          assert(await page.getByRole('button', { name: 'Save changes', exact: true }).isDisabled());
        } else await page.getByText(mode === 'propose' ? 'Proposal saved' : 'Changes saved', { exact: true }).waitFor();
        const model = await page.evaluate(() => globalThis.costsEditFixture.model());
        assert.equal(model.attempts.length, 1);
        assert.equal(model.inputs.length, 1);
        assert.equal(model.inputs[0].desired.total, expected);
        assert.equal(model.inputs[0].desired.note, 'Synthetic edited note');
        assert.equal(model.inputs[0].selection.mode, mode === 'replace' ? 'replace' : 'preserve');
        assert.equal(model.inputs[0].publication, mode === 'propose' ? 'propose' : 'direct');
        checks.push({
          profile,
          sample,
          mode,
          exact_amount: true,
          one_modeled_dispatch: true,
          explicit_FX_choice: true,
          original_held_if_unknown: true,
          fits_viewport: true,
          save_and_last_field_reachable: true,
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
        format: 'family.existing-costs-editor-renderer.v1',
        complete: true,
        checks,
        errors,
        blocked,
        synthetic_source_owner: true,
        workspace_modeled: true,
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
  await writeFile(output + '/failure.json', JSON.stringify({ message: String(error), errors, blocked }, null, 2));
  throw error;
} finally {
  await browser?.close();
  await server?.close();
}

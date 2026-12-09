import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
// UI qualification only. Source-owned IndexedDB and strict DTO parsers are real;
// workspace/result responses are modeled, without Auth/RPC/journal acceptance.
const output = resolve(process.argv[2]);
await mkdir(output, { recursive: true, mode: 0o700 });
const checks = [],
  errors = [],
  external = [];
const labels = {
  en: {
    save: 'Save expense',
    edit: 'Save changes',
    propose: 'Propose expense',
    proposeEdit: 'Propose changes',
    saveAs: 'Save as',
    name: 'Expense name',
    total: 'Total amount',
    preview: 'Conversion preview',
    held: 'The save is held. Check its original result through Trip recovery.',
    unconfirmed: 'Expense save not confirmed. Check the original request through Trip recovery.',
    refresh: 'The expense proposal was saved. Reopen the Trip to refresh its status.',
    ended: 'This expense form ended. Reopen it in the current Trip.',
  },
  es: {
    save: 'Guardar gasto',
    edit: 'Guardar cambios',
    propose: 'Proponer gasto',
    proposeEdit: 'Proponer cambios',
    saveAs: 'Guardar como',
    name: 'Nombre del gasto',
    total: 'Importe total',
    preview: 'Vista previa de conversión',
    held: 'El guardado está retenido. Consulta el resultado original en la recuperación del viaje.',
  },
  ar: {
    save: 'حفظ المصروف',
    edit: 'حفظ التغييرات',
    propose: 'اقتراح مصروف',
    proposeEdit: 'اقتراح تغييرات',
    saveAs: 'الحفظ باسم',
    name: 'اسم المصروف',
    total: 'المبلغ الإجمالي',
    preview: 'معاينة التحويل',
  },
};
const cases = [
  ...['plain', 'fx', 'edit'].flatMap((kind) =>
    ['save', 'proposal', 'refresh', 'unknown'].map((mode) => ['en', kind, mode])
  ),
  ...['fail', 'pause', 'private', 'longFile', 'custom', 'ticket'].map((mode) => ['en', 'fx', mode]),
  ...['es', 'ar'].flatMap((lang) => ['plain', 'fx', 'edit'].map((kind) => [lang, kind, 'save'])),
];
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
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const [device, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
    ['phone', { width: 390, height: 844 }],
  ])
    for (const [lang, kind, mode] of cases) {
      const context = await browser.newContext({ viewport, serviceWorkers: 'block' }),
        page = await context.newPage(),
        t = labels[lang];
      page.setDefaultTimeout(15000);
      page.on('pageerror', (e) => errors.push({ device, lang, kind, mode, message: e.message }));
      await context.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
        external.push(url.origin + url.pathname);
        return route.abort();
      });
      try {
        await page.goto(origin + '/tests/browser/expense-forms.html?' + new URLSearchParams({ lang, kind, mode }), {
          waitUntil: 'domcontentloaded',
          timeout: 60000,
        });
        const dialog = page.getByRole('dialog'),
          metrics = () => page.evaluate(() => window.__expenseForms.metrics());
        await dialog.getByLabel(t.name, { exact: true }).waitFor();
        assert.equal(await page.locator('html').getAttribute('dir'), lang === 'ar' ? 'rtl' : 'ltr');
        const total = dialog.getByLabel(t.total, { exact: true }),
          initial = await total.inputValue();
        assert.equal(await total.getAttribute('dir'), 'ltr');
        if (kind === 'plain') assert.equal(initial, '90071992547409.93');
        else
          for (const amount of await dialog.getByLabel(t.preview, { exact: true }).locator('bdi').all())
            assert.equal(await amount.getAttribute('dir'), 'ltr');
        if (mode === 'custom' || mode === 'ticket') {
          await dialog
            .getByRole('group', { name: 'Who paid', exact: true })
            .getByLabel('Alex', { exact: true })
            .check();
          await dialog.getByRole('button', { name: 'Use total', exact: true }).click();
          await dialog.getByLabel('Split', { exact: true }).selectOption(mode === 'custom' ? 'custom' : 'ticket');
          if (mode === 'custom') await dialog.getByLabel('Share for Alex', { exact: true }).fill('10.01');
          else {
            await dialog.getByRole('button', { name: 'Add receipt item', exact: true }).click();
            await dialog.getByLabel('Item 1 name', { exact: true }).fill('Tea');
            await dialog.getByLabel('Item 1 amount', { exact: true }).fill('10.01');
            await dialog.getByLabel('Alex, item 1', { exact: true }).check();
          }
        }
        if (mode === 'longFile')
          await dialog.getByLabel('Add receipt files', { exact: true }).setInputFiles({
            name: 'receipt-' + 'a'.repeat(210) + '.pdf',
            mimeType: 'application/pdf',
            buffer: Buffer.from('%PDF-1.4\nSynthetic fixture only\n%%EOF'),
          });
        if (mode === 'proposal' || mode === 'refresh')
          await dialog.getByLabel(t.saveAs, { exact: true }).selectOption('propose');
        const save = dialog.getByRole('button', {
          name:
            mode === 'proposal' || mode === 'refresh'
              ? kind === 'edit'
                ? t.proposeEdit
                : t.propose
              : kind === 'edit'
                ? t.edit
                : t.save,
          exact: true,
        });
        await save.scrollIntoViewIfNeeded();
        assert(await save.isEnabled());
        assert(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const box = await save.boundingBox();
        assert(box && box.y >= 0 && box.y + box.height <= viewport.height + 1);
        assert.equal((await metrics()).commands, 0);
        await page.screenshot({ path: resolve(output, device + '-' + lang + '-' + kind + '-' + mode + '.png') });
        await save.click();
        if (mode === 'pause' || mode === 'private') {
          await page.waitForFunction(async () => (await window.__expenseForms.metrics()).commands === 1);
          if (mode === 'private') {
            await page.evaluate(() => window.__expenseForms.expire());
            await page.getByText(t.ended, { exact: true }).waitFor();
          } else {
            await page.evaluate(() => window.__expenseForms.pause());
            assert(await total.isDisabled());
            assert.equal(await total.inputValue(), initial);
          }
          await page.evaluate(() => window.__expenseForms.release());
        }
        if (mode === 'private') {
          await page.getByText(t.ended, { exact: true }).waitFor();
          assert.equal((await metrics()).callbacks, 0);
        } else if (mode === 'unknown' || mode === 'fail' || mode === 'refresh') {
          await dialog
            .getByText(mode === 'unknown' ? t.held : mode === 'fail' ? t.unconfirmed : t.refresh, { exact: true })
            .waitFor();
          assert(await save.isDisabled());
          assert.equal(await total.inputValue(), initial);
          assert.equal(await dialog.getByText('Opaque save diagnostic', { exact: true }).count(), 0);
          if (mode === 'fail') {
            await page.evaluate(() => window.__expenseForms.language('es'));
            await dialog
              .getByText(
                'Guardado del gasto sin confirmar. Consulta la solicitud original en la recuperación del viaje.',
                { exact: true }
              )
              .waitFor();
          }
        } else await page.getByText('Saved fixture', { exact: true }).waitFor();
        const m = await metrics();
        assert.equal(m.commands, 1);
        assert.equal(m.inputs[0].desired.total, initial);
        if (mode === 'proposal' || mode === 'refresh') assert.equal(m.inputs[0].publication, 'propose');
        if (mode === 'ticket') {
          assert.equal(m.inputs[0].desired.items[0].amount, '10.01');
          assert.equal(m.inputs[0].desired.items[0].person_ids.length, 1);
        }
        if (mode === 'custom')
          assert.equal(m.inputs[0].desired.shares.find((p) => p.amount === '10.01').amount, '10.01');
        if (mode === 'longFile') assert.equal(m.inputs[0].files[0].text, '%PDF-1.4\nSynthetic fixture only\n%%EOF');
        checks.push({
          device,
          lang,
          kind,
          mode,
          passed: true,
          opens: m.opens,
          commands: m.commands,
          callbacks: m.callbacks,
        });
        console.log(JSON.stringify(checks.at(-1)));
      } catch (error) {
        await page.screenshot({ path: resolve(output, 'failure.png'), fullPage: true });
        await writeFile(
          resolve(output, 'failure.json'),
          JSON.stringify(
            {
              message: String(error),
              device,
              lang,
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
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  await writeFile(
    resolve(output, 'browser-proof.json'),
    JSON.stringify(
      {
        complete: true,
        cases: checks.length,
        checks,
        errors,
        external,
        actual_renderer_source_owned_IndexedDB: true,
        actual_domain_input_parsers: true,
        modeled_host_ports: true,
        actual_Auth_RPC: false,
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

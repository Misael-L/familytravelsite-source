import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
const out = resolve(process.argv[2]);
assert(out.startsWith('/private/tmp/'));
await mkdir(out, { recursive: true, mode: 0o700 });
const provider = resolve('client/tests/browser/removal-export-provider.ts');
const server = await createServer({
  root: resolve('client'),
  configFile: resolve('client/vite.config.js'),
  clearScreen: false,
  plugins: [
    {
      name: 'owned-removal-export-provider',
      enforce: 'pre',
      resolveId(id, importer) {
        if (importer?.endsWith('/expenseRemovalExportRpc.ts') && ['./client', './env', './stayRpc'].includes(id))
          return provider;
      },
    },
  ],
  define: { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('http://127.0.0.1:58071') },
  server: { host: '127.0.0.1', port: 0 },
});
await server.listen();
const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
let browser;
const results = [];
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const [device, viewport] of [
    ['desktop', { width: 1440, height: 900 }],
    ['phone', { width: 390, height: 844 }],
  ]) {
    for (const kind of ['success', 'digest', 'truncated', 'user', 'session', 'source', 'host', 'revocation']) {
      const c = await browser.newContext({ viewport, acceptDownloads: true, serviceWorkers: 'block' }),
        p = await c.newPage(),
        downloads = [],
        errors = [],
        external = [];
      p.on('download', (d) => downloads.push(d));
      p.on('pageerror', (e) => errors.push(String(e)));
      await c.route('**/*', async (r) => {
        const u = new URL(r.request().url());
        if (u.origin === origin) return r.continue();
        if (
          u.origin !== 'http://127.0.0.1:58071' ||
          !u.pathname.startsWith('/storage/v1/object/sign/family-exports/')
        ) {
          external.push(u.origin);
          return r.abort();
        }
        let body = await p.evaluate(() => window.__removalExport.text);
        if (kind === 'digest') body = body.slice(0, -1) + 'x';
        if (kind === 'truncated') body = body.slice(0, -5);
        if (['user', 'session', 'source', 'host', 'revocation'].includes(kind))
          await p.evaluate((k) => window.__removalExport.change(k), kind);
        return r.fulfill({
          status: 200,
          body,
          headers: { 'content-type': 'application/json', 'access-control-allow-origin': origin },
        });
      });
      await p.goto(origin + '/tests/browser/removal-export.html');
      await p.waitForFunction(() => !!window.__removalExport);
      await p.getByRole('button', { name: 'Download retained Family export' }).click();
      const result = await p.evaluate(() => window.__removalExport.result());
      assert.equal(result.ok, kind === 'success', JSON.stringify({ device, kind, result }));
      if (kind === 'success') {
        if (!downloads.length) await p.waitForEvent('download');
        assert.equal(downloads.length, 1);
        const path = resolve(out, device + '.json');
        await downloads[0].saveAs(path);
        const bytes = await readFile(path),
          expected = await p.evaluate(() => ({
            text: window.__removalExport.text,
            digest: window.__removalExport.digest,
          }));
        assert.equal(bytes.toString(), expected.text);
        assert.equal(createHash('sha256').update(bytes).digest('hex'), expected.digest);
        await p.waitForFunction(() => !document.querySelector('a[download]'));
      } else assert.equal(downloads.length, 0);
      assert.deepEqual(errors, []);
      assert.deepEqual(external, []);
      if (device === 'phone' && kind === 'success') await p.screenshot({ path: resolve(out, 'phone.png') });
      results.push({ device, case: kind, passed: true });
      await c.close();
    }
  }
  await writeFile(
    resolve(out, 'proof.json'),
    JSON.stringify(
      {
        format: 'family.removal-export-browser.v1',
        complete: true,
        checks: results,
        count: results.length,
        modeled_transport: true,
        real_browser_download: true,
        ordinary_App_acceptance: false,
        hosted_calls: false,
      },
      null,
      2
    ) + '\n'
  );
  process.stdout.write(JSON.stringify({ passed: results.length }) + '\n');
} finally {
  await browser?.close();
  await server.close();
}

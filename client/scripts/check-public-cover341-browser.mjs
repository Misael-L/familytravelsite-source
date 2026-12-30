/** Real guest modules and compiled Edge/SQL; only owned network addresses/images. */
import { expect as baseExpect } from '@playwright/test';
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { hash, launchOwnedBrowser, save } from './helpers/compiledHistoryApp303.mjs';
const expect = baseExpect.configure({ timeout: 30000 });
const file = path.resolve(process.argv[2]);
assert(file.startsWith('/private/tmp/family-public-cover341-') && path.basename(file) === 'browser-input-private.json');
const input = JSON.parse(await readFile(file, 'utf8')),
  out = path.dirname(file),
  calls = [],
  images = [],
  errors = [],
  routing = [],
  checks = [];
assert.equal(input.api, 'http://127.0.0.1:58071');
const bundle = await build({
  entryPoints: ['client/scripts/fixtures/public-cover341.tsx'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  jsx: 'automatic',
  define: {
    'import.meta.env': JSON.stringify({
      VITE_SUPABASE_URL: input.api,
      VITE_FAMILY_PUBLIC_TRIP_READ_QUALIFICATION: 'local-credited-v2',
    }),
    'process.env.NODE_ENV': '"production"',
  },
  metafile: true,
});
assert(bundle.outputFiles.length === 1);
const js = bundle.outputFiles[0].contents;
await writeFile(path.join(out, 'guest.js'), js);
await save(out, 'guest-build-proof.json', {
  sha256: hash(js),
  inputs: bundle.metafile.inputs,
  entry_only: true,
  whole_App: false,
  SDK_replaced: false,
});
const html =
  '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/guest.js"></script></body></html>';
const server = createServer((req, res) => {
  const body = req.url === '/guest.js' ? js : Buffer.from(html);
  res.writeHead(200, {
    'content-type': req.url === '/guest.js' ? 'application/javascript' : 'text/html',
    'cache-control': 'no-store',
  });
  res.end(body);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const site = 'http://127.0.0.1:' + server.address().port;
let browser, owner;
try {
  ({ browser, owner } = await launchOwnedBrowser(input, out));
  for (const profile of ['desktop', 'phone']) {
    const context = await browser.newContext({
      viewport: profile === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      isMobile: profile === 'phone',
      hasTouch: profile === 'phone',
      serviceWorkers: 'block',
    });
    await context.route('**/*', async (route) => {
      try {
        const req = route.request(),
          u = new URL(req.url());
        if (u.origin === site) return route.continue();
        if (req.url() === input.api + '/functions/v1/public-trip') {
          const headers = req.headers();
          assert(!headers.authorization && !headers.cookie);
          calls.push({ profile, method: req.method(), path: u.pathname, referrer: headers.referer ?? null });
          const r = await route.fetch({
            url: 'http://127.0.0.1:' + input.edge_port + '/functions/v1/public-trip',
            maxRedirects: 0,
          });
          return route.fulfill({ response: r });
        }
        assert.equal(req.url(), input.image_url);
        assert(!req.headers().referer && !req.headers().authorization && !req.headers().cookie);
        images.push({ profile, url: req.url() });
        return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.from(input.image, 'base64') });
      } catch (error) {
        routing.push(String(error));
        await route.abort();
      }
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    for (const c of input.cases) {
      const imageCount = images.length;
      await page.goto(site + '/' + c.name + '#' + c.token);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(c.title);
      if (c.photo) {
        await expect(page.getByRole('img')).toHaveAttribute('src', input.image_url);
        await expect.poll(() => page.getByRole('img').evaluate((i) => i.complete && i.naturalWidth === 1)).toBe(true);
        await expect(page.getByRole('link', { name: 'Synthetic Créatrice 東京' })).toHaveAttribute(
          'href',
          'https://unsplash.com/@synthetic_creator?utm_source=familytravelsite&utm_medium=referral'
        );
        await expect(page.getByRole('link', { name: 'Unsplash' })).toHaveAttribute(
          'href',
          'https://unsplash.com/photos/SyntheticPhoto1?utm_source=familytravelsite&utm_medium=referral'
        );
        assert.equal(images.length, imageCount + 1);
        await page.screenshot({ path: path.join(out, profile + '-credited.png') });
      } else {
        await expect(page.getByRole('img')).toHaveCount(0);
        await expect(page.getByRole('link')).toHaveCount(0);
        assert.equal(images.length, imageCount);
      }
      assert(!page.url().includes(c.token));
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      assert.deepEqual(
        await page.evaluate(async () => ({
          local: localStorage.length,
          session: sessionStorage.length,
          db: (await indexedDB.databases()).length,
          caches: (await caches.keys()).length,
        })),
        { local: 0, session: 0, db: 0, caches: 0 }
      );
      assert.deepEqual(await context.cookies(), []);
      checks.push({ profile, case: c.name, passed: true });
      console.log(JSON.stringify(checks.at(-1)));
    }
    await context.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(routing, []);
  assert.equal(calls.length, 6);
  assert.equal(images.length, 2);
  await save(out, 'browser-proof.json', {
    complete: true,
    checks,
    calls,
    images,
    errors,
    routing,
    guest_modules: true,
    whole_App: false,
    business_function_patches: 0,
    provider_image_fixture: true,
    public_address_translation_only: true,
  });
} finally {
  if (browser) await browser.close();
  if (owner) await owner.close();
  await new Promise((r) => server.close(r));
}

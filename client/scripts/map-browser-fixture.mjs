// Loopback-only qualification. Website bootstrap callers must provide a guarded
// local fixture build; the browser helper blocks every external request.
import assert from 'node:assert/strict';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const site = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../client/package.json', import.meta.url));

export async function buildMapFixture({ output, qualifiedDist, entry, fileName }) {
  await mkdir(output, { mode: 0o700 });
  const headers = await readFile(resolve(qualifiedDist, '_headers'), 'utf8');
  const policy = headers.match(/^  Content-Security-Policy: (.+)$/m)?.[1];
  assert.ok(policy && !policy.includes("'unsafe-eval'"));
  const { default: react } = await import(require.resolve('@vitejs/plugin-react'));
  const chunks = new Map();
  const inventory = () => ({
    name: 'local-map-fixture-inventory',
    // Vite generates worker bundles without calling their writeBundle hook.
    // Capture both environments here so worker source is not only a URL stub.
    generateBundle(_options, bundle) {
      for (const value of Object.values(bundle)) {
        if (value.type !== 'chunk') continue;
        chunks.set(value.fileName, {
          file: value.fileName,
          entry: value.isEntry,
          modules: Object.keys(value.modules),
        });
      }
    },
  });
  await build({
    configFile: false,
    root: resolve(site, 'client'),
    envDir: false,
    publicDir: false,
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    css: { postcss: { plugins: [] } },
    plugins: [react(), inventory()],
    worker: { format: 'es', plugins: () => [inventory()] },
    build: {
      outDir: resolve(output, 'dist'),
      emptyOutDir: false,
      cssCodeSplit: false,
      lib: { entry: resolve(site, entry), formats: ['es'], fileName: () => fileName },
      rolldownOptions: { output: { assetFileNames: 'assets/[name][extname]' } },
    },
  });
  const moduleMap = [...chunks.values()].sort((a, b) => a.file.localeCompare(b.file));
  const modules = [...new Set(moduleMap.flatMap((chunk) => chunk.modules))];
  await writeFile(resolve(output, 'chunks.json'), JSON.stringify(moduleMap, null, 2));
  return { policy, modules, moduleMap };
}

export async function serveMapFixture({ output, policy, fileName, respond, html }) {
  const server = createServer(async (request, response) => {
    try {
      const name = new URL(request.url, 'http://127.0.0.1').pathname;
      if (name === '/') {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': policy });
        response.end(
          html ??
            `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/assets/client.css"><div id="root"></div><script type="module" src="/${fileName}"></script>`
        );
        return;
      }
      if (await respond?.(name, response)) return;
      const path = resolve(output, 'dist', '.' + decodeURIComponent(name));
      assert.ok(path.startsWith(resolve(output, 'dist') + sep) && (await stat(path)).isFile());
      const type =
        {
          '.css': 'text/css',
          '.js': 'text/javascript',
          '.mjs': 'text/javascript',
          '.wasm': 'application/wasm',
          '.woff2': 'font/woff2',
          '.ttf': 'font/ttf',
          '.png': 'image/png',
          '.svg': 'image/svg+xml',
          '.json': 'application/json',
        }[extname(path)] ?? 'application/octet-stream';
      response.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
      response.end(await readFile(path));
    } catch {
      response.writeHead(404);
      response.end();
    }
  });
  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', done);
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return { origin: `http://127.0.0.1:${address.port}`, close: () => new Promise((done) => server.close(done)) };
}

export async function openMapProbe(browser, origin, phone, { serviceWorkers = 'allow', respondExternal } = {}) {
  const context = await browser.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 900 },
    isMobile: phone,
    hasTouch: phone,
    serviceWorkers,
  });
  const external = [],
    errors = [],
    violations = [];
  await context.route('**/*', async (route) => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    // A caller may supply generated provider fixtures, never a network fallback.
    const fixture = await respondExternal?.(route.request().url());
    if (fixture) return route.fulfill(fixture);
    external.push(route.request().url());
    return route.abort('internetdisconnected');
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.stack || error.message));
  await page.exposeFunction('recordViolation', (directive) => violations.push(directive));
  await page.addInitScript(() =>
    document.addEventListener('securitypolicyviolation', (event) => {
      void window.recordViolation(event.effectiveDirective);
    })
  );
  await page.goto(origin);
  return { context, page, external, errors, violations };
}

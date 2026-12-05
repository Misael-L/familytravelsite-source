import { Buffer } from 'node:buffer';
/* global window, document */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
const root = fileURLToPath(new URL('../../../..', import.meta.url)),
  client = path.join(root, 'client'),
  out = process.argv[2];
assert.match(out ?? '', /^\/private\/tmp\/family-b03a2-durable-upload-20261204\/browser-[a-z0-9-]+$/);
await mkdir(out, { recursive: true, mode: 0o700 });
const require = createRequire(path.join(client, 'package.json')),
  { build, preview } = await import(require.resolve('vite')),
  { chromium, expect } = require('@playwright/test'),
  react = (await import(require.resolve('@vitejs/plugin-react'))).default;
const { rtlTextAlias, plyrSpriteAlias } = await import(path.join(client, 'rtlTextAlias.js'));
await writeFile(
  path.join(out, '.env.production'),
  'VITE_DATA_PLANE=supabase\nVITE_SUPABASE_URL=http://127.0.0.1:55331\nVITE_SUPABASE_ANON_KEY=local-fixture-only\n',
  { mode: 0o600 }
);
const sha = (v) => createHash('sha256').update(v).digest('hex');
async function inputs() {
  const files = [
    ...new Set(
      execFileSync(
        'git',
        [
          'ls-files',
          '--cached',
          '--others',
          '--exclude-standard',
          '-z',
          '--',
          'client/src',
          'client/public',
          'client/tests/browser/file-upload-recovery',
          'family-backend/src',
          'family-shared/src',
          'shared/src',
          'package-lock.json',
        ],
        { cwd: root }
      )
        .toString()
        .split('\0')
        .filter(Boolean)
    ),
  ].sort();
  const hash = createHash('sha256');
  for (const f of files) {
    hash.update(f + '\0');
    hash.update(await readFile(path.join(root, f)));
  }
  return hash.digest('hex');
}
const sourceInputs = await inputs();
async function artifact(dir, prefix = '') {
  const rows = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name),
      name = prefix + e.name;
    if (e.isDirectory()) rows.push(...(await artifact(f, name + '/')));
    else if (e.isFile()) {
      const bytes = await readFile(f);
      rows.push({ path: name, bytes: bytes.length, sha256: sha(bytes) });
    } else throw new Error('Unexpected fixture artifact entry');
  }
  return rows.sort((a, b) => a.path.localeCompare(b.path));
}
process.chdir(client);
await build({
  configFile: false,
  root: client,
  envDir: out,
  mode: 'production',
  plugins: [react()],
  resolve: {
    alias: [
      rtlTextAlias,
      plyrSpriteAlias,
      {
        find: /^@family\/backend\/supabase\/(.+)$/,
        replacement: path.join(root, 'family-backend/src/data/supabase/$1.ts'),
      },
    ],
  },
  define: {
    __TREK_UI_VERSION__: JSON.stringify(JSON.parse(await readFile(path.join(client, 'package.json'), 'utf8')).version),
    __FAMILY_MAPLIBRE_ONLY__: 'true',
    __FAMILY_MEXICO_PREVIEW_TRIP__: 'null',
    __FAMILY_HOSTED_DEVICE_RECOVERY__: 'false',
  },
  build: {
    target: 'esnext',
    outDir: path.join(out, 'dist'),
    emptyOutDir: false,
    rollupOptions: { input: path.join(client, 'tests/browser/file-upload-recovery/index.html') },
  },
});
const server = await preview({
    configFile: false,
    root: client,
    build: { outDir: path.join(out, 'dist') },
    preview: { host: '127.0.0.1', port: 0 },
  }),
  origin = server.resolvedUrls.local[0],
  browser = await chromium.launch({ headless: true, channel: 'chrome' });
const checks = [],
  failures = [];
try {
  for (const profile of [
    { name: 'desktop', width: 1440, height: 1000 },
    { name: 'phone', width: 390, height: 844 },
  ]) {
    for (const mode of ['normal', 'lost-upload', 'lost-registration', 'lost-refresh']) {
      const context = await browser.newContext({
          viewport: { width: profile.width, height: profile.height },
          deviceScaleFactor: profile.name === 'phone' ? 2 : 1,
        }),
        page = await context.newPage();
      page.on('pageerror', (error) => failures.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') failures.push(message.text());
      });
      await page.route('**/*', (route) => {
        if (new URL(route.request().url()).origin !== new URL(origin).origin) {
          failures.push('Unexpected external browser request');
          return route.abort();
        }
        return route.continue();
      });
      await page.goto(origin + 'tests/browser/file-upload-recovery/index.html');
      await page.waitForFunction(() => window.fileUploadBrowser?.ready);
      await page.evaluate((mode) => window.fileUploadBrowser.mode(mode), mode);
      const model = () => page.evaluate(() => window.fileUploadBrowser.model());
      await page
        .locator('input[type=file]')
        .setInputFiles({
          name: 'ticket.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from('%PDF-browser-original'),
        });
      await expect.poll(async () => (await model()).uploads).toBe(1);
      if (mode === 'normal') {
        await expect.poll(async () => (await model()).rows[0]?.state).toBe('confirmed');
        assert.equal((await model()).visible, 1);
        await expect(page.getByRole('button', { name: 'Retry original upload' })).toHaveCount(0);
        checks.push(profile.name + '/normal-native-upload-and-complete-view');
      } else {
        const original = (await model()).rows[0];
        const button = mode === 'lost-refresh' ? 'Refresh files' : 'Retry original upload';
        await expect(page.getByRole('button', { name: button })).toBeVisible();
        assert.ok(
          await page.getByRole('button', { name: button }).evaluate((el) => el.getBoundingClientRect().height >= 44)
        );
        await page.screenshot({ path: path.join(out, profile.name + '-' + mode + '.png') });
        await page.reload();
        await page.waitForFunction(() => window.fileUploadBrowser?.ready);
        await expect(page.getByRole('button', { name: button })).toBeVisible();
        assert.equal((await model()).uploads, 1);
        checks.push(profile.name + '/' + mode + '/cold-original-without-automatic-replay');
        await page.getByRole('button', { name: button }).click();
        await expect.poll(async () => (await model()).rows[0]?.state).toBe('confirmed');
        const after = await model();
        assert.equal(after.uploads, 1);
        assert.equal(after.registrations, 1);
        assert.equal(after.visible, 1);
        assert.equal(after.rows.length, 1);
        assert.equal(after.rows[0].id, original.id);
        assert.equal(after.rows[0].path, original.path);
        assert.equal(after.rows[0].sha256, original.sha256);
        assert.equal(after.remote[original.path].sha256, original.sha256);
        checks.push(profile.name + '/' + mode + '/explicit-original-recovery-no-second-upload');
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
      checks.push(profile.name + '/' + mode + '/viewport-fit');
      await context.close();
    }
  }
  assert.deepEqual(failures, []);
  assert.equal(await inputs(), sourceInputs);
  const manifest = await artifact(path.join(out, 'dist'));
  await writeFile(
    path.join(out, 'proof.json'),
    JSON.stringify(
      {
        format: 'family-file-upload-browser.v1',
        checks: checks.length,
        passed: checks,
        failures,
        real_browser_FormData_and_source_owned_IDB: true,
        real_Supabase_SDK: true,
        controlled_Storage_and_finalizer_transport: true,
        controlled_policy_and_planner_refresh: true,
        application_inputs_sha256: sourceInputs,
        artifact_files: manifest.length,
        artifact_manifest_sha256: sha(JSON.stringify(manifest)),
        hosted_changes: false,
        production_admission: false,
      },
      null,
      2
    ) + '\n'
  );
  console.log(JSON.stringify({ checks: checks.length, passed: true }));
} finally {
  await browser.close();
  server.httpServer.close();
}

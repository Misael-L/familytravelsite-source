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
assert.match(out ?? '', /^\/private\/tmp\/family-b03b2-native-files-20261204\/browser-[a-z0-9-]+$/);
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
          'client/tests/browser/file-command-recovery',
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
      {
        find: '@family/backend/supabase/stayRpc',
        replacement: path.join(client, 'tests/browser/file-command-recovery/sdk.ts'),
      },
      {
        find: './legacy/data/supabase/client',
        replacement: path.join(client, 'tests/browser/file-command-recovery/sdk.ts'),
      },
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
    minify: false,
    outDir: path.join(out, 'dist'),
    emptyOutDir: false,
    rollupOptions: { input: path.join(client, 'tests/browser/file-command-recovery/index.html') },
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
    for (const mode of ['normal', 'lost']) {
      const context = await browser.newContext({
          viewport: { width: profile.width, height: profile.height },
          deviceScaleFactor: profile.name === 'phone' ? 2 : 1,
        }),
        page = await context.newPage();
      page.setDefaultTimeout(15000);
      page.on('pageerror', (e) => {
        failures.push(e.message);
        console.log('fixture page error', e.message);
      });
      await page.route('**/*', (route) => {
        if (new URL(route.request().url()).origin !== new URL(origin).origin) {
          failures.push('Unexpected external request');
          return route.abort();
        }
        return route.continue();
      });
      await page.goto(origin + 'tests/browser/file-command-recovery/index.html');
      await page.waitForFunction(() => window.fileCommandBrowser?.ready, undefined, { timeout: 15000 });
      const model = () => page.evaluate(() => window.fileCommandBrowser.model());
      if (profile.name === 'desktop') {
        if (mode === 'normal') {
          await page.getByRole('button', { name: 'Star', exact: true }).click();
          await expect.poll(async () => (await model()).files[0].starred).toBe(1);
          checks.push('desktop/native-star');
        }
        await page.getByRole('button', { name: 'Assign', exact: true }).click();
      }
      await page.evaluate((mode) => window.fileCommandBrowser.mode(mode), mode);
      console.log('checking native input', profile.name, mode);
      const field = page.getByRole('dialog').locator('input').first();
      await field.fill('Keep this exact note');
      await field.press('Tab');
      if (mode === 'lost') {
        await expect.poll(async () => (await model()).queue.length).toBe(1);
        const before = await model();
        await page.evaluate(() => window.fileCommandBrowser.recover());
        const after = await model();
        assert.equal(after.executions, before.executions);
        assert.equal(after.queue.length, 0);
        checks.push(profile.name + '/lost-reply-retained-and-reconciled');
      }
      await expect.poll(async () => (await model()).files[0].description).toBe('Keep this exact note');
      checks.push(profile.name + '/' + mode + '/native-note');
      if (mode === 'normal') {
        if (profile.name === 'phone') await page.getByRole('button', { name: /Link/, exact: false }).click();
        await page.getByRole('button', { name: /Museum/ }).click();
        await expect.poll(async () => (await model()).files[0].linked_place_ids.length).toBe(1);
        await page.getByRole('button', { name: /Museum/ }).click();
        await expect.poll(async () => (await model()).files[0].linked_place_ids.length).toBe(0);
        checks.push(profile.name + '/native-link-and-unlink');
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
      checks.push(profile.name + '/' + mode + '/viewport-fit');
      await page.screenshot({ path: path.join(out, profile.name + '-' + mode + '.png'), fullPage: true });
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
        format: 'family-file-command-browser.v2',
        checks: checks.length,
        passed: checks,
        failures,
        real_Chrome_and_source_owned_IDB: true,
        controlled_RPC_Auth_and_refresh: true,
        actual_retained_file_command_port: true,
        application_inputs_sha256: sourceInputs,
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

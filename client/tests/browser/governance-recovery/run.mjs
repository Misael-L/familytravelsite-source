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
assert.match(out ?? '', /^\/private\/tmp\/family-b02g4c2-governance-20261204\/browser-[a-z0-9-]+$/);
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
          'client/tests/browser/governance-recovery',
          'client/tests/helpers/fixtures/governanceOriginalRecovery.json',
          'client/tests/browser/import-native-editor/client.ts',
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
const sdk = path.join(client, 'tests/browser/import-native-editor/client.ts');
process.chdir(client);
await build({
  configFile: false,
  root: client,
  envDir: out,
  mode: 'production',
  plugins: [
    {
      name: 'owned-governance-fixture-sdk',
      enforce: 'pre',
      async load(id) {
        if (/\/(?:legacy\/data\/supabase|family-backend\/(?:src|dist)\/data\/supabase)\/client\.(?:ts|js)$/.test(id))
          return readFile(sdk, 'utf8');
      },
    },
    react(),
  ],
  resolve: {
    alias: [
      { find: /^(?:.*\/legacy\/data\/supabase\/client|@family\/backend\/supabase\/client)$/, replacement: sdk },
      {
        find: '@family/backend/supabase/stayRpc',
        replacement: path.join(client, 'tests/browser/governance-recovery/auth.ts'),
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
    outDir: path.join(out, 'dist'),
    emptyOutDir: false,
    rollupOptions: { input: path.join(client, 'tests/browser/governance-recovery/index.html') },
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
const mark = (profile, name) => checks.push(profile + '/' + name);
try {
  for (const profile of [
    { name: 'desktop', width: 1440, height: 1000 },
    { name: 'phone', width: 390, height: 844 },
  ]) {
    for (const mode of ['lost', 'unknown', 'cancel']) {
      const context = await browser.newContext({
          viewport: { width: profile.width, height: profile.height },
          deviceScaleFactor: profile.name === 'phone' ? 2 : 1,
        }),
        page = await context.newPage();
      page.on('pageerror', (e) => failures.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') failures.push(m.text());
      });
      await page.route('**/*', (route) => {
        if (new URL(route.request().url()).origin !== new URL(origin).origin) {
          failures.push('Unexpected external browser request');
          return route.abort();
        }
        return route.continue();
      });
      const open = async () => {
        await page.goto(origin + 'tests/browser/governance-recovery/index.html');
        await page.waitForFunction(() => window.governanceBrowser?.ready);
      };
      const model = () => page.evaluate(() => window.governanceBrowser.model());
      await open();
      const original = await page.evaluate((mode) => window.governanceBrowser.seed(mode), mode);
      await expect(page.getByRole('button', { name: 'Check original governance result' })).toBeVisible();
      await page.reload();
      await page.waitForFunction(() => window.governanceBrowser?.ready);
      await expect(page.getByRole('button', { name: 'Check original governance result' })).toBeVisible();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
      mark(profile.name, mode + '/cold-controls-and-fit');
      if (mode === 'lost') {
        await page.getByRole('button', { name: 'Check original governance result' }).click();
        await expect(page.getByText('Current Trip loaded', { exact: true })).toBeVisible();
        const m = await model();
        assert.equal(m.saves, 1);
        assert.equal(m.rows.length, 0);
        assert.deepEqual(m.entries[0].row, original);
        mark(profile.name, 'lost/confirmed-original-full-completion');
      } else if (mode === 'unknown') {
        await page.evaluate(() => window.governanceBrowser.newSignIn());
        await page.reload();
        await page.waitForFunction(() => window.governanceBrowser?.ready);
        await page.getByRole('button', { name: 'Retry original governance attempt' }).click();
        await expect(page.getByText(/earlier sign-in/)).toBeVisible();
        assert.equal((await model()).saves, 0);
        mark(profile.name, 'unknown/new-sign-in-no-resubmit');
        await page.getByRole('button', { name: 'Cancel original governance attempt…' }).click();
        await expect(page.getByRole('group', { name: 'Confirm cancellation of original save' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Confirm cancellation' })).toBeEnabled();
        await page.screenshot({ path: path.join(out, profile.name + '-governance-cancel.png') });
        await page.getByRole('button', { name: 'Keep original save' }).click();
        assert.equal((await model()).cancels, 0);
        assert.equal((await model()).rows.length, 1);
        mark(profile.name, 'unknown/dismissal-preserves-original');
        await page.getByRole('button', { name: 'Cancel original governance attempt…' }).click();
        await page.getByRole('button', { name: 'Confirm cancellation' }).click();
        await expect(page.getByText('Current Trip loaded', { exact: true })).toBeVisible();
        const m = await model();
        assert.equal(m.saves, 0);
        assert.equal(m.cancels, 1);
        assert.deepEqual(m.entries[0].row, original);
        mark(profile.name, 'unknown/explicit-cancellation-and-archive');
      } else {
        await expect(page.getByRole('button', { name: 'Retry governance cancellation' })).toBeVisible();
        await page.getByRole('button', { name: 'Retry governance cancellation' }).click();
        await expect(page.getByText('Current Trip loaded', { exact: true })).toBeVisible();
        const m = await model();
        assert.equal(m.saves, 0);
        assert.equal(m.cancels, 1);
        assert.deepEqual(m.entries[0].row, original);
        mark(profile.name, 'cancel/archive-only-resume-without-submit');
      }
      await context.close();
    }
  }
  assert.deepEqual(failures, []);
  assert.equal(await inputs(), sourceInputs);
  const retainedArtifact = await artifact(path.join(out, 'dist'));
  await writeFile(
    path.join(out, 'proof.json'),
    JSON.stringify(
      {
        format: 'family-governance-recovery-browser.v1',
        checks: checks.length,
        passed: checks,
        failures,
        controlled_RPC_Auth: true,
        application_inputs_sha256: sourceInputs,
        artifact_files: retainedArtifact.length,
        artifact_manifest_sha256: sha(JSON.stringify(retainedArtifact)),
        real_source_owned_IndexedDB: true,
        hosted_changes: false,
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

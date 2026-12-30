/* global window, document */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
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
assert.match(out ?? '', /^\/private\/tmp\/family-new-trip-dialog22-browser-[a-z0-9-]+$/);
await mkdir(out, { recursive: true, mode: 0o700 });
const require = createRequire(path.join(client, 'package.json')),
  { build, preview } = await import(require.resolve('vite')),
  { chromium, expect } = require('@playwright/test'),
  react = (await import(require.resolve('@vitejs/plugin-react'))).default;
const { rtlTextAlias, plyrSpriteAlias } = await import(path.join(client, 'rtlTextAlias.js'));
const env = {
  VITE_DATA_PLANE: 'supabase',
  VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
  VITE_SUPABASE_ANON_KEY: 'synthetic-local-fixture',
  VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION: 'local-read-v1',
  VITE_FAMILY_NEW_TRIP_COMMAND_QUALIFICATION: 'local-original-v1',
  VITE_FAMILY_NEW_TRIP_EXPORT_QUALIFICATION: 'local-preserve-v23',
  VITE_FAMILY_NEW_TRIP_UPLOAD_QUALIFICATION: 'local-inspected-v1',
  VITE_FAMILY_NEW_TRIP_PHOTO_QUALIFICATION: 'local-verified-v1',
  VITE_FAMILY_NEW_TRIP_DIALOG_QUALIFICATION: 'local-retained-v1',
};
await writeFile(
  path.join(out, '.env.production'),
  Object.entries(env)
    .map(([k, v]) => k + '=' + v)
    .join('\n') + '\n',
  { mode: 0o600 }
);
const f = 'window.newTripBrowser',
  ids = { country: 'af339000-0000-4000-8000-000000000006', place: 'af339000-0000-4000-8000-000000000007' };
const overrides = {
  newTripRpc: `export const createNewTripPort=()=>${f}.port();`,
  newTripPhotoSelectionRpc: `export const createNewTripPhotoSelectionPort=(s,d)=>({select:p=>${f}.select(s,d,p)});`,
  catalogCountries: `export const searchCountries=async()=>[{id:'${ids.country}',name:'Japan',iso2:'JP'}];`,
  catalogPlaces: `export const searchCatalogPlaces=async()=>[{id:'${ids.place}',name:'Tokyo',countryId:'${ids.country}'}];export const listPlacesByIds=searchCatalogPlaces;`,
  familyRoster: `export const listFamilyPeople=async()=>[{personId:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',displayName:'Owner'}];export const listTravelerPresets=async()=>[];`,
  catalogSaves: 'export const listMyCatalogSavesInCountries=async()=>[];',
  tripCurrencies: 'export const listTripCurrencies=async()=>["EUR","JPY","USD"];',
  unsplash: `export const searchUnsplash=()=>${f}.search();`,
};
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
        'client/tests/browser/new-trip-dialog',
        'client/tests/helpers/newTripPhoto.ts',
        'client/tests/helpers/familyImportIdentity.ts',
        'client/tests/helpers/tripCoverSelection.ts',
        'client/tests/helpers/tripMetadataCommand.ts',
        'family-backend/src',
        'family-shared/src',
        'shared/src',
        'supabase/tests/new_trip_protocol338_corpus.mjs',
        'package-lock.json',
      ],
      { cwd: root }
    )
      .toString()
      .split('\0')
      .filter(Boolean)
  ),
].sort();
const inputHash = createHash('sha256');
for (const file of files) {
  inputHash.update(file + '\0');
  inputHash.update(await readFile(path.join(root, file)));
}
const inputs = inputHash.digest('hex');
process.chdir(client);
await build({
  configFile: false,
  root: client,
  envDir: out,
  mode: 'production',
  plugins: [
    {
      name: 'synthetic-new-trip-only',
      enforce: 'pre',
      resolveId(source, importer) {
        if (
          importer &&
          /(?:FamilyNewTripDialog|authenticatedNewTripWorkspace|useNewTripCatalogues)\.tsx?$/.test(importer)
        ) {
          const key = source.split('/').pop();
          if (overrides[key]) return '\0synthetic-new-trip:' + key;
        }
      },
      load(id) {
        if (id.startsWith('\0synthetic-new-trip:')) return overrides[id.split(':')[1]];
        if (/family-backend\/(?:src|dist)\/data\/supabase\/stayRpc\.(ts|js)$/.test(id))
          return `export const stayAuthIdentity=async()=>${f}.auth();export const stayRpc=async()=>{throw Error('Unexpected real RPC in synthetic fixture')};`;
      },
    },
    react(),
  ],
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
    __TREK_UI_VERSION__: '"5.1.4"',
    __FAMILY_MAPLIBRE_ONLY__: 'true',
    __FAMILY_MEXICO_PREVIEW_TRIP__: 'null',
    __FAMILY_HOSTED_DEVICE_RECOVERY__: 'false',
  },
  build: {
    target: 'esnext',
    outDir: path.join(out, 'dist'),
    emptyOutDir: false,
    rollupOptions: { input: path.join(client, 'tests/browser/new-trip-dialog/index.html') },
  },
});
const server = await preview({
    configFile: false,
    root: client,
    build: { outDir: path.join(out, 'dist') },
    preview: { host: '127.0.0.1', port: 0 },
  }),
  origin = server.resolvedUrls.local[0],
  browser = await chromium.launch({ headless: true, channel: 'chrome' }),
  checks = [],
  failures = [];
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPz0AAAAASUVORK5CYII=',
  'base64'
);
try {
  for (const profile of [
    { name: 'desktop', width: 1440, height: 1000 },
    { name: 'phone', width: 390, height: 844 },
  ]) {
    for (const mode of ['normal', 'photo', 'lost']) {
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
        const u = new URL(route.request().url());
        if (u.hostname === 'images.unsplash.com')
          return route.fulfill({ status: 200, contentType: 'image/png', body: png });
        if (u.origin !== new URL(origin).origin) {
          failures.push('Unexpected external request ' + u.origin);
          return route.abort();
        }
        return route.continue();
      });
      const mark = (name) => checks.push(profile.name + '/' + mode + '/' + name),
        model = () => page.evaluate(() => window.newTripBrowser.model());
      await page.goto(origin + 'tests/browser/new-trip-dialog/index.html');
      await page.waitForFunction(() => window.newTripBrowser?.ready);
      const title = page.getByRole('textbox', { name: /Title/ });
      await expect(title).toBeEnabled();
      await page.getByRole('dialog').evaluate(async (el) => {
        await Promise.all(el.getAnimations().map((a) => a.finished));
      });
      const footer = page.getByRole('contentinfo');
      await expect(footer).toBeVisible();
      assert.ok(
        await footer.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth;
        })
      );
      assert.ok(
        await footer
          .getByRole('button', { name: 'Close', exact: true })
          .evaluate((el) => el.getBoundingClientRect().width < 150)
      );
      await expect(page.getByRole('button', { name: /Add cover image/ })).toBeVisible();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
      if (profile.name === 'desktop')
        assert.ok(
          await page
            .getByText('Occasion', { exact: true })
            .evaluate((el) => el.closest('section').getBoundingClientRect().x > window.innerWidth / 2)
        );
      mark('compact-icons-drop-area-and-fit');
      if (mode === 'normal') await page.screenshot({ path: path.join(out, profile.name + '-basics.png') });
      await title.fill('Family proposal 東京');
      await page.getByLabel('Description', { exact: true }).fill('Exact saved description');
      await page.getByLabel('Number of days', { exact: false }).fill('9');
      if (mode === 'photo') {
        await page.getByLabel('Search destination photos').fill('Japan');
        await page.getByRole('button', { name: 'Search Unsplash' }).click();
        await page.getByRole('button', { name: /Use.*Synthetic Créatrice/ }).click();
        await expect(page.getByText('Synthetic Créatrice 東京', { exact: true })).toBeVisible();
      } else
        await page.locator('input[type=file]').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: png });
      await expect(title).toBeEnabled();
      await expect.poll(async () => (await model()).revisions.at(-1)?.draft.fields.day_count).toBe(9);
      await page.getByRole('button', { name: 'Close', exact: true }).first().click();
      await expect(title).toHaveCount(0);
      await page.reload();
      await page.waitForFunction(() => window.newTripBrowser?.ready);
      await expect(title).toHaveValue('Family proposal 東京');
      await expect(page.getByLabel('Description', { exact: true })).toHaveValue('Exact saved description');
      if (mode === 'photo') await expect(page.getByText('Synthetic Créatrice 東京', { exact: true })).toBeVisible();
      else await expect(page.locator('img[src^="blob:"]')).toBeVisible();
      assert.equal((await model()).creates, 0);
      mark('cold-text-duration-and-cover-restore-without-send');
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByRole('button', { name: 'Japan', exact: true }).click();
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(page.getByLabel('Search cities')).toBeVisible();
      await page.getByRole('button', { name: 'Tokyo', exact: true }).click();
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(page.getByRole('textbox', { name: 'Notes' })).toHaveValue('Exact saved description');
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      const propose = page.getByRole('button', { name: 'Propose trip', exact: true });
      await expect(propose).toBeEnabled();
      mark('catalogue-and-complete-five-step-review');
      await page.evaluate((mode) => window.newTripBrowser.mode(mode), mode);
      await propose.click();
      if (mode === 'lost') {
        await expect(page.getByRole('button', { name: 'Check outcome', exact: true })).toBeEnabled();
        assert.equal((await model()).creates, 1);
        await page.evaluate(() => window.newTripBrowser.newSignIn());
        await page.reload();
        await page.waitForFunction(() => window.newTripBrowser?.ready);
        await expect(page.getByText(/belongs to an earlier sign-in/)).toBeVisible();
        assert.equal((await model()).creates, 1);
        await page.getByRole('button', { name: 'Check outcome', exact: true }).click();
        await expect(page.getByRole('button', { name: 'Upload saved cover', exact: true })).toBeDisabled();
        await page.screenshot({ path: path.join(out, profile.name + '-original-review.png') });
        await page.getByRole('button', { name: 'Stop cover upload', exact: true }).click();
        await page.getByRole('button', { name: 'Return to trips', exact: true }).click();
        assert.equal((await model()).uploads, 0);
        mark('lost-reply-original-review-new-session-no-rebind');
      }
      await expect(page.getByRole('status').filter({ hasText: 'Trip created' })).toBeVisible();
      const result = await model();
      assert.equal(result.creates, 1);
      assert.equal(result.uploads, mode === 'normal' ? 1 : 0);
      assert.equal(result.drafts.filter((d) => !d.archived).length, 0);
      assert.equal(result.originals.length, 1);
      assert.equal(result.originals[0].original.command.fields.day_count, 9);
      assert.equal(result.originals[0].original.command.fields.start_date, null);
      mark('single-exact-submit-and-safe-completion');
      await context.close();
    }
  }
  assert.deepEqual(failures, []);
  const artifact = [];
  async function walk(dir, prefix = '') {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      if (e.isDirectory()) await walk(path.join(dir, e.name), prefix + e.name + '/');
      else {
        const b = await readFile(path.join(dir, e.name));
        artifact.push({ path: prefix + e.name, bytes: b.length, sha256: createHash('sha256').update(b).digest('hex') });
      }
    }
  }
  await walk(path.join(out, 'dist'));
  artifact.sort((a, b) => a.path.localeCompare(b.path));
  await writeFile(
    path.join(out, 'proof.json'),
    JSON.stringify(
      {
        format: 'family-new-trip-dialog-browser.v1',
        checks: checks.length,
        passed: checks,
        failures,
        controlled_Auth_catalogue_and_ports: true,
        real_source_owned_IndexedDB: true,
        application_inputs_sha256: inputs,
        artifact_manifest_sha256: createHash('sha256').update(JSON.stringify(artifact)).digest('hex'),
        artifact_files: artifact.length,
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

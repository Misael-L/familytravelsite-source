/* global document, innerWidth, fetch, window */
// Actual index/main/App and installed SDK; all service traffic is forwarded only to the nonce-owned fixture.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { inputs as appInputs } from '../booking-lifecycle-app/build.mjs';
import { runDocuments } from './documents.mjs';
import { runScopes, scopeHooks } from './scopes.mjs';
import { runSelections } from './selections.mjs';
const root = fileURLToPath(new URL('../../../..', import.meta.url)),
  client = path.join(root, 'client'),
  input = process.argv[2];
assert.match(
  input ?? '',
  /^\/private\/tmp\/family-b03d-files-20261204\/website-[a-z0-9-]+\/browser-fixture-private.json$/
);
assert.equal(await realpath(input), input);
assert.equal((await stat(input)).mode & 0o077, 0);
const f = JSON.parse(await readFile(input, 'utf8')),
  out = path.dirname(input);
assert.equal(f.format, 'family.files-website-fixture.v1');
assert.equal(f.schema, f.release249 === true ? 249 : 248);
const release249 = f.release249 === true;
if (release249) assert.equal(f.release_id, 'family-2026.12.04.2-rc.1');
assert.match(f.api, /^http:\/\/127\.0\.0\.1:59[0-9]{3}$/);
assert.match(f.nonce, /^[a-f0-9]{32}$/);
const hash = (v) => createHash('sha256').update(v).digest('hex');
const policy = JSON.parse(await readFile(path.join(client, 'corePrimaryProfiles.json'), 'utf8'));
assert.equal(hash(f.logical_api), policy.originSha256);
assert.equal(hash(f.logical_site), policy.productionSiteSha256);
const writerProfile = release249 ? policy.filesProduction : policy.filesCandidate;
const require = createRequire(path.join(client, 'package.json')),
  { build } = await import(require.resolve('vite')),
  { chromium, expect } = require('@playwright/test');
const inputs = () => appInputs(root);
const resolvedPdfEngines = [];
if (f.documents) {
  const dependencyLock = JSON.parse(await readFile(path.join(root,'package-lock.json'),'utf8'));
  for (const folder of ['client','family-backend']) {
    const resolver = createRequire(path.join(root,folder,'package.json'));
    const metadata = resolver.resolve('pdfjs-dist/package.json');
    const pkg = JSON.parse(await readFile(metadata,'utf8'));
    const locked = dependencyLock.packages[folder+'/node_modules/pdfjs-dist'];
    assert.equal(pkg.version,locked.version,'Every PDF consumer must resolve its reviewed locked engine');
    resolvedPdfEngines.push({ workspace:folder,version:pkg.version,
      engine_sha256:hash(await readFile(path.join(path.dirname(metadata),'build/pdf.mjs'))),
      worker_sha256:hash(await readFile(path.join(path.dirname(metadata),'build/pdf.worker.min.mjs'))) });
  }
  assert.equal(resolvedPdfEngines[0].version,'6.2.108');
  assert.deepEqual(resolvedPdfEngines.map((r) => r.engine_sha256),Array(2).fill(resolvedPdfEngines[0].engine_sha256));
}
const fixtureFiles = [
  fileURLToPath(import.meta.url),
  path.join(root, 'supabase/tests/file_website_candidate_http.py'),
  path.join(root, 'client/tests/browser/files-website/selections.mjs'),
  path.join(root, 'client/tests/browser/files-website/scopes.mjs'),
  path.join(root, 'client/tests/browser/files-website/documents.mjs'),
  path.join(root, 'client/tests/browser/family-offline-lifecycle/original-work-reader.mjs'),
  path.join(root, 'client/tests/helpers/readOriginalWorkPackage.ts'),
  ...['itinerary.pdf','route-notes.md','details.txt','ticket.pkpass'].map((name) => path.join(root, 'client/tests/browser/files-website/fixtures', name)),
];
const fixtureHashes = await Promise.all(fixtureFiles.map(async (p) => hash(await readFile(p))));
const frozen = await inputs();
for (const k of Object.keys(process.env)) if (k.startsWith('VITE_')) delete process.env[k];
Object.assign(process.env, {
  APP_VERSION: release249 ? f.release_id : 'family-2026.12.04.1-rc.1',
  FAMILY_RELEASE_BUILD: '1',
  FAMILY_SOURCE_COMMIT: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  FAMILY_MAP_DISTRIBUTION: 'maplibre-only-v1',
});
const dist = f.candidate_dist ?? path.join(out, 'dist');
if (f.candidate_dist) {
  assert.match(dist, /^\/private\/tmp\/family-b03d-files-20261204\/website-build-[a-z0-9-]+\/dist$/);
  assert.equal(await realpath(dist), dist);
  const prior = JSON.parse(await readFile(path.join(path.dirname(dist), 'build-proof.json'), 'utf8'));
  assert.equal(prior.application_inputs_sha256, frozen);
  assert.equal(prior.public_key_sha256, hash(f.public_key));
  if(f.documents) assert.deepEqual(prior.resolved_pdf_engines,resolvedPdfEngines);
} else {
  await writeFile(
    path.join(out, '.env.production'),
    'VITE_DATA_PLANE=supabase\nVITE_SUPABASE_URL=' +
      f.logical_api +
      '\nVITE_SUPABASE_ANON_KEY=' +
      f.public_key +
      '\nVITE_FAMILY_CORE_WRITER_PROFILE=' +
      writerProfile +
      '\n',
    { mode: 0o600 }
  );
  process.chdir(client);
  // Match the production prebuild: otherwise the manifest references five PNG
  // icons that a direct Vite invocation silently leaves out of the artifact.
  execFileSync(process.execPath, [path.join(client, 'scripts/generate-icons.mjs')], { cwd: client, stdio: 'inherit' });
  const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'));
  for (const folder of ['family-shared', 'shared']) {
    const installed = path.join(root, folder, 'node_modules/tsdown');
    const cache = release249
      ? (await stat(installed).then(() => true, () => false) ? installed : path.join(root, 'node_modules/tsdown'))
      : '/private/tmp/family-read233-header-validation-20261203/' + folder + '/node_modules/tsdown';
    const pkg = JSON.parse(await readFile(path.join(cache, 'package.json'), 'utf8'));
    const expected = lock.packages[folder + '/node_modules/tsdown'] ?? lock.packages['node_modules/tsdown'];
    assert.equal(pkg.version, expected.version, 'Use the already installed locked workspace builder');
    const bin = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin.tsdown;
    execFileSync(process.execPath, [path.join(cache, bin)], { cwd: path.join(root, folder), stdio: 'inherit' });
  }
  await build({
    configFile: path.join(client, 'vite.config.js'),
    root: client,
    envDir: out,
    mode: 'production',
    define: {
      'import.meta.env.VITE_DATA_PLANE': JSON.stringify('supabase'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(f.logical_api),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(f.public_key),
      'import.meta.env.VITE_FAMILY_CORE_WRITER_PROFILE': JSON.stringify(writerProfile),
      'import.meta.env.VITE_MAPBOX_ACCESS_TOKEN': JSON.stringify(''),
    },
    build: { outDir: dist, emptyOutDir: false },
  });
}
const receipt = JSON.parse(await readFile(path.join(dist, 'family-public-config.json'), 'utf8'));
assert.equal(receipt.writerProfile, writerProfile);
if (release249) assert.equal(receipt.version, f.release_id);
async function inventory(dir, prefix = '') {
  let rows = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    assert.ok(!e.isSymbolicLink());
    const n = prefix + e.name,
      p = path.join(dir, e.name);
    if (e.isDirectory()) rows.push(...(await inventory(p, n + '/')));
    else {
      const b = await readFile(p);
      rows.push({ path: n, bytes: b.length, sha256: hash(b) });
    }
  }
  return rows.sort((a, b) => a.path.localeCompare(b.path));
}
const manifest = await inventory(dist),
  artifactHash = hash(JSON.stringify(manifest));
const webmanifest = JSON.parse(await readFile(path.join(dist, 'manifest.webmanifest'), 'utf8'));
assert.ok(webmanifest.icons.length >= 6, 'Complete home-screen icon manifest required');
for (const icon of webmanifest.icons) {
  assert.ok(!icon.src.startsWith('/') && !icon.src.split('/').includes('..') && !icon.src.includes(':'), 'Local icon asset required');
  const body = await readFile(path.join(dist, icon.src));
  if (icon.type === 'image/png') {
    assert.equal(body.subarray(0,8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(body.readUInt32BE(16) + 'x' + body.readUInt32BE(20), icon.sizes);
  } else assert.equal(icon.type, 'image/svg+xml');
}
let pdfImporterPath = null;
if (f.documents) {
  const readers = manifest.filter((r) => /^assets\/pdfText-[a-zA-Z0-9_-]+\.js$/.test(r.path));
  assert.equal(readers.length,1);pdfImporterPath='/'+readers[0].path;
  for (const entry of manifest.filter((r) => /\.(?:js|mjs)$/.test(r.path))) {
    assert.ok(!(await readFile(path.join(dist,entry.path),'utf8')).includes('5.4.296'),'An unreviewed cached PDF engine entered the artifact');
  }
}
if (f.build_only) {
  await writeFile(
    path.join(out, 'build-proof.json'),
    JSON.stringify(
      {
        format: release249 ? 'family.files-production-build.v1' : 'family.files-local-build.v1',
        application_inputs_sha256: frozen,
        public_key_sha256: hash(f.public_key),
        artifact_manifest_sha256: artifactHash,
        ...(release249 ? {public_key: f.public_key, source_commit: receipt.sourceCommit, release_id: receipt.version, writer_profile: writerProfile, schema:249} : {synthetic_public_key: f.public_key}),
        resolved_pdf_engines: resolvedPdfEngines,
        execution_ready: false,
      },
      null,
      2
    ) + '\n'
  );
  process.exit(0);
}
if (f.candidate_dist) {
  const prior = JSON.parse(await readFile(path.join(path.dirname(dist), 'build-proof.json'), 'utf8'));
  assert.equal(prior.artifact_manifest_sha256, artifactHash);
}
const priorDist = '/private/tmp/family-booking-release-20261203-lifecycle-cfab67c45/candidate/build/client/dist';
async function priorInventory() {
  const rows = await inventory(priorDist);
  const sorted = rows.slice().sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const proof = { files: rows.length, bytes: rows.reduce((n,r) => n+r.bytes,0),
    manifest_sha256: hash(JSON.stringify(Object.fromEntries(sorted.map((r) => [r.path,r.sha256])))+'\n') };
  assert.deepEqual(proof, { files:3481, bytes:220283598, manifest_sha256:'4d39bc0c70b49dadd919b275e8231794bf7f9c3623a4871d04b92cb9cd4ee6ed' });
  return proof;
}
let priorProof = null, priorKey = null;
if (f.documents) {
  priorProof = await priorInventory();
  const config = JSON.parse(await readFile(path.join(priorDist,'family-public-config.json'),'utf8'));
  assert.equal(config.sourceCommit,'cfab67c45f38774cf26f58714ac426f78e7bd097');
  const entry = await readFile(path.join(priorDist,config.entry.path));
  assert.equal(hash(entry),config.entry.sha256);
  const keys = [...new Set((entry.toString().match(/sb_publishable_[A-Za-z0-9_-]+/g) ?? []).filter((v) => v.length > 30))];
  assert.equal(keys.length,1); priorKey = keys[0];
}
async function globalHeaders(folder) {
  const content = await readFile(path.join(folder, '_headers'),'utf8');
  assert.ok(content.startsWith('/*\n'));
  return Object.fromEntries(content.split('\n\n')[0].split('\n').slice(1).filter((line) => line.startsWith('  '))
    .map((line) => { const i=line.indexOf(':'); return [line.slice(2,i),line.slice(i+1).trim()]; }));
}
const siteHeaders = (f.documents || release249) ? await globalHeaders(dist) : {};
const priorHeaders = f.documents ? await globalHeaders(priorDist) : {};
const mime = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
};
function code(secret) {
  let bits = '';
  for (const c of secret.toUpperCase().replace(/=+$/, ''))
    bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((v) => parseInt(v, 2))),
    counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const v = createHmac('sha1', key).update(counter).digest(),
    offset = v[v.length - 1] & 15;
  return String((v.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}
const browser = await chromium.launch({ channel: 'chrome', headless: true }),
  checks = [],
  errors = [],
  outside = [],
  requests = [];
const selections = [];
const scopeObservations = [];
const documentObservations = [];
const requestFailures = [], interruptedUploads = [];
const record = (profile, label) => {
  checks.push({ profile, label });
  process.stdout.write(profile + ': ' + label + '\n');
};
try {
  for (const profile of ['desktop', 'phone']) {
    const phone = profile === 'phone',
      actor = f.actors[profile],
      context = await browser.newContext({
        viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        deviceScaleFactor: phone ? 2 : 1,
        isMobile: phone,
        hasTouch: phone,
        serviceWorkers: 'block',
      });
    let token = '',
      blockUpload = true,
      loseNextFileReply = false,
      loseNextSelectionReply = false;
    const scopes = scopeHooks();
    let priorClient = false;
    await context.route('**/*', async (route) => {
      const req = route.request(),
        u = new URL(req.url());
      if (u.origin === f.logical_site) {
        const served = priorClient ? priorDist : dist;
        let file = path.resolve(served, '.' + decodeURIComponent(u.pathname));
        assert.ok(file.startsWith(served + '/'));
        try {
          if (!(await stat(file)).isFile()) throw Error('route');
        } catch {
          if (req.resourceType() === 'document') file = path.join(served, 'index.html');
          else {
            outside.push('missing:' + u.pathname);
            return route.abort();
          }
        }
        assert.equal(await realpath(file), file);
        return route.fulfill({ headers: priorClient ? priorHeaders : siteHeaders, path: file, contentType: mime[path.extname(file)] ?? 'application/octet-stream' });
      }
      if (u.origin !== f.logical_api) {
        if (
          !/^https:\/\/(?:api\.frankfurter\.(?:app|dev)|(?:weather|api)\.open-meteo\.com|tiles\.openfreemap\.org|demotiles\.maplibre\.org|(?:[abc]\.)?tile\.openstreetmap\.org)$/.test(
            u.origin
          )
        )
          outside.push(u.origin + u.pathname);
        return route.abort();
      }
      if ((f.scopes || f.documents) && (await scopes.before(route, u))) return;
      const headers = { ...req.headers(), connection: 'close' };
      if (blockUpload && req.method() === 'POST' && u.pathname.startsWith('/storage/v1/object/trip-files/')) {
        blockUpload = false;
        interruptedUploads.push({profile,path:u.pathname});
        return route.abort('failed');
      }
      if (headers.apikey) {
        assert.equal(headers.apikey, priorClient ? priorKey : f.public_key);
        headers.apikey = f.anonymous_gateway_jwt;
      }
      if (headers.authorization === 'Bearer ' + (priorClient ? priorKey : f.public_key))
        headers.authorization = 'Bearer ' + f.anonymous_gateway_jwt;
      const response = await route.fetch({
        url: f.api + u.pathname + u.search,
        headers,
        maxRedirects: 0,
        maxRetries: 0,
      });
      if (u.pathname.startsWith('/storage/v1/object/sign/trip-files/') && req.method() === 'POST')
        assert.deepEqual(req.postDataJSON(), { expiresIn: 120 });
      if (u.pathname.startsWith('/storage/v1/object/sign/trip-files/') && req.method() === 'GET') {
        assert.equal(headers.authorization, undefined);
        assert.equal(headers.apikey, undefined);
      }
      requests.push({ profile, path: u.pathname, method: req.method(), status: response.status() });
      if (u.pathname === '/functions/v1/finalize-private-upload' && response.status() >= 400) {
        const refused = await response.json().catch(() => null);
        requests[requests.length - 1].error =
          typeof refused?.error === 'string' ? refused.error.slice(0, 120) : 'non-json';
      }
      if (u.pathname.startsWith('/auth/v1/')) {
        const body = await response.json().catch(() => null);
        if (body?.access_token) token = body.access_token;
      }
      if (loseNextFileReply && u.pathname.endsWith('/execute_family_trip_file_command_v2')) {
        assert.equal(response.status(), 200);
        loseNextFileReply = false;
        return route.abort('failed');
      }
      if (u.pathname.endsWith('/execute_family_trip_file_selection_v1') && response.status() === 200) {
        selections.push({ profile, command: req.postDataJSON().p_command, receipt: await response.json() });
        if (loseNextSelectionReply) {
          loseNextSelectionReply = false;
          return route.abort('failed');
        }
      }
      if (f.scopes) await scopes.after(u, req);
      return route.fulfill({
        response,
        headers: { ...response.headers(), 'access-control-allow-origin': f.logical_site },
      });
    });
    await context.routeWebSocket('**/*', (ws) => ws.close());
    const page = await context.newPage();
    page.setDefaultTimeout(25000);
    page.on('pageerror', (e) => errors.push({ profile, message: e.message }));
    page.on('requestfailed', (r) => {
      const url = new URL(r.url()); requestFailures.push({ profile, path:url.origin+url.pathname, error:r.failure()?.errorText });
    });
    if (f.documents) await page.addInitScript(() => {
      window.__documentPolicyViolations = [];
      document.addEventListener('securitypolicyviolation', (e) => {
        const blocked = e.blockedURI.split('?')[0];
        window.__documentPolicyViolations.push({ directive:e.effectiveDirective, blocked });
      });
    });
    const facts = async () => {
      assert.ok(token);
      const r = await context.request.post(f.api + '/rest/v1/rpc/get_family_trip_files_workspace_v1', {
        headers: { apikey: f.anonymous_gateway_jwt, Authorization: 'Bearer ' + token },
        data: { p_trip_id: actor.trip_id },
      });
      assert.equal(r.status(), 200);
      return r.json();
    };
    const section = async () => {
      const direct = page.getByRole('button', { name: 'Files', exact: true }).last(),
        more = page.getByRole('button', { name: 'More', exact: true });
      await expect
        .poll(async () => (await direct.isVisible()) || (await more.isVisible()), { timeout: 25000 })
        .toBe(true);
      if (await direct.isVisible()) await direct.click();
      else {
        await more.click();
        await page
          .getByRole('dialog')
          .getByRole('button', { name: /^Files(?:\s|\d|$)/ })
          .click();
      }
    };
    const openTrash = () => page.getByRole('button', { name: 'Trash', exact: true }).first().click();
    const closeSheet = async () => {
      const d = page.getByRole('dialog').filter({ visible: true });
      await d.last().getByRole('button', { name: 'Close', exact: true }).click();
    };
    const menu = async (name) => {
      const text = page.getByText(name, { exact: true }).first();
      if (phone)
        await text
          .locator('xpath=ancestor::div[./button[@aria-label]][1]')
          .getByRole('button', { name: 'More options', exact: true })
          .click();
      else await page.getByRole('button', { name: 'Assign', exact: true }).first().click();
    };
    try {
      const signIn = async (who = actor) => {
        await page.goto(f.logical_site + '/trips/' + actor.trip_id);
        await expect(page.locator('input[type=email]')).toBeVisible();
        await page.locator('input[type=email]').fill(who.email);
        await page.locator('input[type=password]').fill(who.password);
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        const factor = page.locator('input[autocomplete=one-time-code]');
        await expect(factor).toBeVisible();
        await factor.fill(code(who.secret));
        await page.locator('button[type=submit]').click();
        await expect(factor).toHaveCount(0, { timeout: 30000 });
        await expect(page).not.toHaveURL(/\/login/);
      };
      await signIn();
      record(profile, 'ordinary password and TOTP startup');
      if (!page.url().includes('/trips/')) await page.goto(f.logical_site + '/trips/' + actor.trip_id);
      if (f.documents) {
        await runDocuments({ page, f, actor, phone, profile, out, expect, record, facts, section, closeSheet,
          hooks: scopes, requests, observations: documentObservations, pdfImporterPath,
          interruptionCount: () => interruptedUploads.filter((r) => r.profile === profile).length,
          blockUpload: () => { blockUpload = true; },
          usePriorClient: async (enabled) => { priorClient = enabled; },
        });
        continue;
      }
      if (f.selections) {
        await runSelections({
          page,
          context,
          f,
          actor,
          phone,
          profile,
          out,
          expect,
          record,
          facts,
          section,
          closeSheet,
          selections,
          loseSelectionReply: () => {
            loseNextSelectionReply = true;
          },
          token: () => token,
        });
        if (f.scopes)
          await runScopes({
            page,
            context,
            f,
            actor,
            phone,
            profile,
            out,
            expect,
            record,
            facts,
            section,
            closeSheet,
            hooks: scopes,
            requests,
            selections,
            token: () => token,
            signIn,
            loseSelectionReply: () => {
              loseNextSelectionReply = true;
            },
            observations: scopeObservations,
          });
        continue;
      }
      await section();
      await expect.poll(async () => (await facts()).active.files.length).toBe(0);
      record(profile, 'complete empty active and Trash workspace');
      const name = 'Original ' + profile + (f.extended ? '.png' : '.pdf'),
        bytes = f.extended
          ? Buffer.from(
              'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==',
              'base64'
            )
          : Buffer.from('%PDF-1.4\n% synthetic original ' + profile + '\n%%EOF'),
        mimeType = f.extended ? 'image/png' : 'application/pdf';
      if (phone) {
        const chooser = page.waitForEvent('filechooser');
        await page.getByRole('button', { name: 'Upload', exact: true }).click();
        await (await chooser).setFiles({ name, mimeType, buffer: bytes });
      } else await page.locator('input[type=file]').first().setInputFiles({ name, mimeType, buffer: bytes });
      await expect(page.getByRole('region', { name: 'Uploads kept on this device' })).toBeVisible();
      await page.getByRole('button', { name: 'Retry original upload', exact: true }).click();
      await expect.poll(async () => (await facts()).active.files.length).toBe(1);
      await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
      record(profile, 'native upload recovery and real Edge finalization');
      await expect(page.getByRole('region', { name: 'Uploads kept on this device' })).toHaveCount(0);
      if (!phone && (await page.getByRole('dialog').filter({ visible: true }).count())) await closeSheet();
      await menu(name);
      const note = page.getByRole('dialog').filter({ visible: true }).last().locator('input').first();
      await note.fill('Exact retained note ' + profile);
      await note.press('Tab');
      await expect
        .poll(async () => (await facts()).active.files[0].context.state.description)
        .toBe('Exact retained note ' + profile);
      await closeSheet();
      record(profile, 'observed native metadata command');
      loseNextFileReply = true;
      await page.getByRole('button', { name: 'Star', exact: true }).first().click();
      await expect.poll(async () => (await facts()).active.files[0].context.state.starred).toBe(true);
      record(profile, 'native star commits with a deliberately lost reply');
      await page.reload();
      await expect(page.getByRole('button', { name: 'Check original file result', exact: true })).toBeVisible();
      const saved = requests.filter(
        (r) => r.profile === profile && r.path.endsWith('/execute_family_trip_file_command_v2')
      ).length;
      await page.getByRole('button', { name: 'Check original file result', exact: true }).click();
      await section();
      await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
      assert.equal(
        requests.filter((r) => r.profile === profile && r.path.endsWith('/execute_family_trip_file_command_v2')).length,
        saved
      );
      await expect(page.getByRole('button', { name: 'Unstar', exact: true }).first()).toBeVisible();
      record(profile, 'cold original outcome recovery without a second metadata execution');
      if (f.extended) {
        await menu(name);
        if (phone)
          await page
            .getByRole('dialog', { name, exact: true })
            .getByRole('button', { name: 'Link', exact: true })
            .click();
        const picker = page.getByRole('dialog').filter({ visible: true }).last();
        for (const [label, kind, target] of [
          ['Synthetic saved location', 'location', actor.location_id],
          ['Synthetic booking', 'reservation', actor.booking_id],
          ['Day 1', 'day', actor.day_id],
        ]) {
          const button = picker.getByRole('button', { name: label, exact: true });
          await expect(button).toBeEnabled();
          while (await page.locator('.nomad-toast-close').count())
            await page.locator('.nomad-toast-close').last().click();
          await button.click();
          await expect
            .poll(async () => {
              const messages = await page.locator('.nomad-toast span').allTextContents();
              assert.deepEqual(messages, [], 'Native attachment refusal: ' + messages.join(' | '));
              return (await facts()).active.files[0].context.state.links.some(
                (l) => l.kind === kind && l.target_id === target
              );
            })
            .toBe(true);
          if (kind === 'day') await expect(button).toHaveAttribute('aria-pressed', 'true');
          else await expect(button.locator('.lucide-check')).toHaveCount(1);
          await expect(button).toBeEnabled();
          record(profile, 'native ' + kind + ' attachment confirmed by SQL workspace');
        }
        await page.screenshot({ path: path.join(out, profile + '-attachments.png'), fullPage: true });
        await closeSheet();
        await page.reload();
        await section();
        await menu(name);
        if (phone)
          await page
            .getByRole('dialog', { name, exact: true })
            .getByRole('button', { name: 'Link', exact: true })
            .click();
        const reopened = page.getByRole('dialog').filter({ visible: true }).last();
        await expect(reopened.getByRole('button', { name: 'Day 1', exact: true })).toHaveAttribute(
          'aria-pressed',
          'true'
        );
        if(f.attachment_stress){
          assert.ok(release249 && f.extended);
          for(let cycle=0;cycle<8;cycle++){
            for(const [label,kind]of [['Synthetic saved location','location'],['Synthetic booking','reservation'],['Day 1','day']]){
              const button=reopened.getByRole('button',{name:label,exact:true});
              await expect(button).toBeEnabled();await button.click();
              await expect.poll(async()=>{
                const messages=await page.locator('.nomad-toast span').allTextContents();
                assert.deepEqual(messages,[],'Attachment round '+cycle+' '+kind+': '+messages.join(' | '));
                return(await facts()).active.files[0].context.state.links.some(l=>l.kind===kind);
              }).toBe(cycle%2===1);
              await expect(button).toBeEnabled();
            }
            record(profile,'all attachment kinds survive current-permission round '+(cycle+1));
          }
        }
        for (const [label, kind] of [
          ['Synthetic saved location', 'location'],
          ['Synthetic booking', 'reservation'],
          ['Day 1', 'day'],
        ]) {
          const button = reopened.getByRole('button', { name: label, exact: true });
          await expect(button).toBeEnabled();
          while (await page.locator('.nomad-toast-close').count())
            await page.locator('.nomad-toast-close').last().click();
          await button.click();
          await expect
            .poll(async () => {
              const messages = await page.locator('.nomad-toast span').allTextContents();
              assert.deepEqual(messages, [], 'Native attachment removal refusal: ' + messages.join(' | '));
              return (await facts()).active.files[0].context.state.links.some((l) => l.kind === kind);
            })
            .toBe(false);
          if (kind === 'day') await expect(button).toHaveAttribute('aria-pressed', 'false');
          else await expect(button.locator('.lucide-check')).toHaveCount(0);
          await expect(button).toBeEnabled();
        }
        await closeSheet();
        record(profile, 'cold reload retains and explicitly removes all three attachment kinds');
        await page.getByText(name, { exact: true }).first().click();
        const image = page.getByRole('img', { name, exact: true }).first();
        await expect(image).toBeVisible();
        await expect.poll(() => image.evaluate((img) => img.naturalWidth)).toBe(1);
        const preview = await image.getAttribute('src');
        assert.ok(preview.startsWith('blob:'));
        const before = await facts();
        const download = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Download', exact: true }).last().click();
        const saved = await download;
        assert.equal(saved.suggestedFilename(), name);
        assert.equal(await saved.failure(), null);
        assert.equal(hash(await readFile(await saved.path())), hash(bytes));
        assert.deepEqual(await facts(), before);
        record(profile, 'private raster preview and exact-byte native download without a metadata change');
        await page.screenshot({ path: path.join(out, profile + '-preview.png'), fullPage: true });
        await page.getByRole('button', { name: 'Close', exact: true }).last().click();
        await expect(image).toHaveCount(0);
        await expect
          .poll(() =>
            page.evaluate(async (url) => {
              try {
                await fetch(url);
                return false;
              } catch {
                return true;
              }
            }, preview)
          )
          .toBe(true);
        record(profile, 'closing the preview retires its browser URL');
      }
      const trashFile = async () => {
        if (phone) {
          await menu(name);
          await page
            .getByRole('dialog', { name, exact: true })
            .getByRole('button', { name: 'Delete', exact: true })
            .click();
          await page
            .getByRole('dialog', { name: 'Delete', exact: true })
            .getByRole('button', { name: 'Delete', exact: true })
            .click();
        } else {
          await page.getByRole('button', { name: 'Delete', exact: true }).first().click();
        }
        await expect.poll(async () => (await facts()).trash.files.length).toBe(1);
      };
      await trashFile();
      await openTrash();
      await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
      record(profile, 'native Trash retains the original');
      await page.getByRole('button', { name: 'Restore', exact: true }).first().click();
      await expect.poll(async () => (await facts()).active.files.length).toBe(1);
      record(profile, 'native Restore with one complete workspace');
      if (phone) await closeSheet();
      else await openTrash();
      await trashFile();
      await openTrash();
      if (!phone) page.once('dialog', (d) => d.accept());
      await page.getByRole('button', { name: 'Empty Trash', exact: true }).click();
      if (phone)
        await page
          .getByRole('dialog', { name: 'Empty Trash', exact: true })
          .getByRole('button', { name: 'Empty Trash', exact: true })
          .click();
      await expect.poll(async () => (await facts()).trash.files[0].state.phase).toBe('purge_queued');
      await expect(
        page.getByRole('status').filter({ hasText: 'Deletion requested; original retained' }).first()
      ).toBeVisible();
      record(profile, 'native Empty Trash reports queued deletion without removing bytes');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      record(profile, 'viewport fit');
      await page.screenshot({ path: path.join(out, profile + '-files.png'), fullPage: true });
    } catch (error) {
      await writeFile(
        path.join(out, profile + '-requests-private.json'),
        JSON.stringify({ requests, errors, outside }, null, 2),
        { mode: 0o600 }
      );
      await writeFile(path.join(out,profile+'-document-network-private.json'),JSON.stringify({requestFailures,interruptedUploads,violations:await page.evaluate(()=>window.__documentPolicyViolations??[])}),{mode:0o600});
      await writeFile(path.join(out,profile+'-page-errors-private.json'),JSON.stringify(errors),{mode:0o600});
      await page.screenshot({ path: path.join(out, profile + '-failure.png'), fullPage: true });
      await writeFile(path.join(out, profile + '-failure-private.txt'), await page.locator('body').innerText(), {
        mode: 0o600,
      });
      throw error;
    } finally {
      scopes.dispose();
      await context.unrouteAll({ behavior: 'wait' });
      await context.close();
    }
  }
  if (f.documents) assert.deepEqual(await priorInventory(), priorProof);
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
  assert.equal(await inputs(), frozen);
  assert.deepEqual(await Promise.all(fixtureFiles.map(async (p) => hash(await readFile(p)))), fixtureHashes);
  assert.equal(hash(JSON.stringify(await inventory(dist))), artifactHash);
  await writeFile(
    path.join(out, 'browser-proof.json'),
    JSON.stringify(
      {
        format: 'family.files-built-website.v1',
        passed: checks.length,
        failed: 0,
        checks,
        default_App_bootstrap_exercised: true,
        actual_SQL_Auth_Storage_Edge: true,
        profile: writerProfile,
        ...(release249 ? {release249:true,schema:249,source_commit:receipt.sourceCommit,release_id:receipt.version} : {}),
        extended_attachments_and_previews: f.extended === true,
        attachment_stress: f.attachment_stress === true,
        partial_selections_and_day_Undo: f.selections === true,
        scope_retirement_and_cancellation: f.scopes === true,
        scope_observations: scopeObservations,
        document_export_prior_clients: f.documents === true,
        document_observations: documentObservations,
        prior_artifact: priorProof,
        built_headers_applied: f.documents === true || release249,
        PWA_manifest_assets_verified: true,
        selections,
        synthetic_publishable_key: !release249,
        artifact_manifest_sha256: artifactHash,
        application_inputs_sha256: frozen,
        requests,
        harness_sha256: Object.fromEntries(fixtureFiles.map((file,i) => [path.relative(root,file),fixtureHashes[i]])),
        interrupted_uploads: interruptedUploads,
        resolved_pdf_engines: resolvedPdfEngines,
        built_pdf_text_reader: pdfImporterPath,
        hosted_changes: false,
        execution_ready: false,
      },
      null,
      2
    ) + '\n'
  );
} finally {
  await browser.close();
}

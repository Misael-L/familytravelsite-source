// Ordinary index/main/App, production profile and installed SDK; owned local services only.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { production210 } from '../booking-compatibility/production210.mjs';
import { compatibilityProbe } from '../booking-compatibility/lifecycle.mjs';
import { releaseArtifact } from '../booking-app/releaseArtifact.mjs';

const root = fileURLToPath(new URL('../../../..', import.meta.url)),
  client = path.join(root, 'client');
const input = process.argv[2];
assert.match(input ?? '', /^\/private\/tmp\/family-booking-production-[^/]+\/browser-fixture-private\.json$/);
assert.equal(await realpath(input), input);
assert.equal((await stat(input)).mode & 0o077, 0);
const f = JSON.parse(await readFile(input, 'utf8')),
  output = path.dirname(input);
const lifecycle = f.format === 'family-booking-lifecycle-baseline-fixture.v1';
assert.ok(lifecycle || f.format === 'family-booking-production-fixture.v1');
assert.equal(f.schema, lifecycle ? 233 : 231);
if (lifecycle) assert.ok(f.candidate_root);
assert.match(f.nonce, /^[a-f0-9]{32}$/);
assert.match(f.api, /^http:\/\/127\.0\.0\.1:59[89][0-9][0-9]$/);
const hash = (v) => createHash('sha256').update(v).digest('hex');
const prior = await production210(f.prior_artifact, f.logical_api);
f.anon_key = prior.publicKey;
const policy = JSON.parse(await readFile(path.join(client, 'corePrimaryProfiles.json'), 'utf8'));
const selectedProfile = lifecycle ? policy.lifecycleProduction : policy.bookingProduction;
const readName = lifecycle ? 'get_family_complete_planner_view_v8' : 'get_family_complete_planner_view_v6';
const releaseVersion='family-2026.12.01.1-rc.1';
for(const key of Object.keys(process.env))if(key.startsWith('VITE_'))delete process.env[key];
if (!f.candidate_root) Object.assign(process.env,{APP_VERSION:releaseVersion,FAMILY_RELEASE_BUILD:'1',FAMILY_SOURCE_COMMIT:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),FAMILY_MAP_DISTRIBUTION:'maplibre-only-v1'});
assert.equal(hash(f.logical_api), policy.originSha256);
assert.equal(hash(f.logical_site), policy.productionSiteSha256);
const require = createRequire(path.join(client, 'package.json'));
const { build } = await import(require.resolve('vite'));
const { chromium, expect } = require('@playwright/test');
const listedFiles = execFileSync(
  'git',
  [
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '-z',
    'client/src',
    'client/public',
    ':(glob)client/*.js',
    ':(glob)client/*.mjs',
    ':(glob)client/*.json',
    'client/index.html',
    'family-backend/src',
    'family-backend/package.json',
    'shared/src',
    'shared/package.json',
    'family-shared/src',
    'family-shared/package.json',
    'package.json',
    'package-lock.json',
  ],
  { cwd: root }
)
  .toString()
  .split('\0')
  .filter(Boolean);
const files = [...new Set(listedFiles)].sort();
const digest = createHash('sha256');
for (const file of files) {
  digest.update(file + '\0');
  digest.update(await readFile(path.join(root, file)));
}
const sourceSha = digest.digest('hex'),
  fixtureSources = {};
for (const file of [
  'client/tests/browser/booking-production/run.mjs',
  'supabase/tests/booking_production_profile.py',
  'client/tests/browser/booking-compatibility/production210.mjs',
  'client/tests/browser/booking-compatibility/lifecycle.mjs',
  'supabase/tests/booking_native_admission.py',
  'supabase/tests/booking_complete_browser.py',
])
  fixtureSources[file] = hash(await readFile(path.join(root, file)));
if (f.candidate_root) {
  if (lifecycle) {
    assert.match(f.candidate_root, /^\/private\/tmp\/family-booking-release-20261203-lifecycle-[a-f0-9]{9,40}$/);
    assert.equal(hash(await readFile(path.join(f.candidate_root, 'build-proof.json'))), f.candidate_proof_sha256);
  } else assert.equal(f.candidate_root, '/private/tmp/family-booking-release-20261201-bbc4150');
  for (const file of lifecycle ? ['supabase/tests/booking_lifecycle_baseline.py'] : ['supabase/tests/booking_frozen_artifact.py', 'supabase/tests/booking_frozen_artifact.test.py'])
    fixtureSources[file] = hash(await readFile(path.join(root, file)));
}
const released = f.candidate_root
  ? await releaseArtifact(f.candidate_root, sourceSha, f.anon_key, f.logical_api, selectedProfile)
  : null;
const expectedVersion = released ? released.proof.release_id : releaseVersion,
  sourceCommit = released ? released.proof.source_commit : process.env.FAMILY_SOURCE_COMMIT;
let dist;
if (released) {
  assert.equal(f.asset_base, 'http://127.0.0.1:5794');
  dist = released.dist;
} else {
  // Only public connection settings enter Vite. Passwords and TOTP state stay runtime-only.
  await writeFile(
    path.join(output, '.env.production'),
    'VITE_DATA_PLANE=supabase\nVITE_SUPABASE_URL=' +
      f.logical_api +
      '\nVITE_SUPABASE_ANON_KEY=' +
      f.anon_key +
      '\nVITE_FAMILY_CORE_WRITER_PROFILE=' +
      selectedProfile +
      '\n',
    { mode: 0o600 }
  );
  process.chdir(client);
  for (const workspace of ['@family/shared-compat', '@trek/shared'])
    execFileSync('npm', ['run', 'build', '--workspace=' + workspace], { cwd: root, stdio: 'inherit' });
  dist = path.join(output, 'actual-dist');
  await build({
    configFile: path.join(client, 'vite.config.js'),
    root: client,
    envDir: output,
    mode: 'production',
    define: {
      'import.meta.env.VITE_DATA_PLANE': JSON.stringify('supabase'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(f.logical_api),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(f.anon_key),
      'import.meta.env.VITE_FAMILY_CORE_WRITER_PROFILE': JSON.stringify(selectedProfile),
      'import.meta.env.VITE_MAPBOX_ACCESS_TOKEN': JSON.stringify(''),
    },
    build: { outDir: dist, emptyOutDir: false },
  });
}
const receipt=JSON.parse(await readFile(path.join(dist,'family-public-config.json'),'utf8'));
assert.equal(receipt.writerProfile,selectedProfile);assert.equal(receipt.version,expectedVersion);assert.equal(receipt.sourceCommit,sourceCommit);
const descriptor=JSON.parse(await readFile(path.join(dist,'family-build.json'),'utf8'));assert.equal(descriptor.version,expectedVersion);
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
const code = (secret) => {
  let bits = '';
  for (const c of secret.toUpperCase().replace(/=+$/, ''))
    bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((v) => parseInt(v, 2))),
    counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const v = createHmac('sha1', key).update(counter).digest(),
    offset = v.at(-1) & 15;
  return String((v.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
};
const checks = [],
  commandRequests = [],
  logouts = [],
  faults = [],
  statuses = [],
  errors = [],
  outside = [],
  providerRefusals = [],
  transportErrors = [],
  cancelledReads = [];
const record = (profile, label) => {
  checks.push({ profile, label, passed: true });
  process.stdout.write(profile + ': ' + label + '\n');
};
async function localWork(page) {
  return page.evaluate(async () => {
    const result = [];
    for (const { name } of await globalThis.indexedDB.databases()) {
      if (!name?.startsWith('trek-offline-f1-')) continue;
      const db = await new Promise((resolve, reject) => {
        const r = globalThis.indexedDB.open(name);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      try {
        const read = (table, key) =>
          new Promise((resolve, reject) => {
            const tx = db.transaction(table, 'readonly'),
              r = key === undefined ? tx.objectStore(table).getAll() : tx.objectStore(table).get(key);
            r.onsuccess = () => resolve(r.result);
            r.onerror = () => reject(r.error);
          });
        result.push({ name, rows: await read('mutationQueue'), journal: await read('syncMeta', -4) });
      } finally {
        db.close();
      }
    }
    return result;
  });
}
const rows = async (page) => (await localWork(page)).flatMap((v) => v.rows);
async function section(page, name) {
  const direct = page.getByRole('button', { name, exact: true });
  if (await direct.count()) return direct.first().click();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: new RegExp('^' + name + '(?:\\s|\\d|$)') })
    .click();
}
const titleField = (page) => page.getByPlaceholder('e.g. Lufthansa LH123, Hotel Adlon, ...');
async function bookings(page) {
  await expect(page.getByRole('button', { name: 'Plan', exact: true }).first()).toBeVisible({ timeout: 45000 });
  await section(page, 'Bookings');
}
async function openForm(page, title) {
  await page
    .getByRole('button', { name: /^(Manual Booking|New Reservation)$/ })
    .first()
    .click();
  await titleField(page).fill(title);
}
let browser, browserServer, runError;
try {
  if (released) {
    browserServer = await chromium.launchServer({
      headless: true,
      executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      args: ['--disable-background-networking', '--disable-component-update', '--disable-sync'],
      host: '127.0.0.1',
    });
    const pid = browserServer.process().pid;
    assert.ok(Number.isSafeInteger(pid) && pid > 1);
    const fields = execFileSync('/bin/ps', ['-o', 'pid=,ppid=,pgid=,uid=,lstart=', '-p', String(pid)],
      { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, timeout: 2000, maxBuffer: 1024 }).trim().split(/\s+/);
    assert.equal(fields.length, 9);
    for (const value of fields.slice(0, 4)) assert.match(value, /^[0-9]+$/);
    const [browserPid, parentPid, pgid, uid] = fields.slice(0, 4).map(Number);
    assert.equal(browserPid, pid);
    assert.equal(pgid, pid);
    assert.equal(parentPid, process.pid);
    assert.equal(uid, process.getuid());
    await writeFile(path.join(output, 'chromium-owner-private.json'), JSON.stringify({
      format: 'family-booking-chromium-owner.v1', nonce: f.nonce, parent_pid: parentPid,
      pid, pgid, uid, lstart: fields.slice(4).join(' '),
    }) + '\n', { mode: 0o600, flag: 'wx' });
    browser = await chromium.connect(browserServer.wsEndpoint());
  } else {
    browser = await chromium.launch({
      headless: true,
      executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    });
  }
  for (const profile of f.rollback_probe ? ['desktop'] : ['desktop', 'phone']) {
    const actor = f.actors[profile],
      phone = profile === 'phone';
    const context = await browser.newContext({
      viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      isMobile: phone,
      hasTouch: phone,
      locale: 'en-US',
      serviceWorkers: 'block',
    });
    let failure = null,
      creates = 0,
      saves = 0,
      reviews = 0,
      token,
      closing = false,
      variant = 'candidate',
      priorPage = null;
    await context.route('**/*', async (route) => {
      const request = route.request(),
        u = new URL(request.url());
      const requestVariant = priorPage && request.frame().page() === priorPage ? 'prior' : variant;
      if (u.origin === f.logical_site) {
        const folder = requestVariant === 'prior' ? prior.directory : dist;
        let file = path.resolve(folder, '.' + decodeURIComponent(u.pathname));
        assert.ok(file.startsWith(folder + '/'));
        try {
          if (!(await stat(file)).isFile()) throw new Error('Document route');
        } catch {
          if (request.resourceType() === 'document') file = path.join(folder, 'index.html');
          else {
            outside.push('missing-artifact:' + u.pathname);
            return route.abort();
          }
        }
        assert.equal(await realpath(file), file);
        if (requestVariant === 'candidate' && released) {
          assert.ok(['GET', 'HEAD'].includes(request.method()));
          const response = await route.fetch({
            url: f.asset_base + u.pathname + u.search,
            maxRedirects: 0,
            maxRetries: 0,
          });
          assert.equal(response.status(), 200);
          if (request.method() === 'GET') assert.equal(hash(await response.body()), hash(await readFile(file)));
          assert.equal(response.headers()['x-content-type-options'], 'nosniff');
          assert.ok(response.headers()['content-security-policy']?.includes("frame-ancestors 'none'"));
          return route.fulfill({ response });
        }
        return route.fulfill({ path: file, contentType: mime[path.extname(file)] ?? 'application/octet-stream' });
      }
      if (u.origin !== f.logical_api) {
        if (
          /^(?:https:\/\/)(?:api\.frankfurter\.(?:app|dev)|api\.open-meteo\.com|weather\.open-meteo\.com|tiles\.openfreemap\.org|demotiles\.maplibre\.org|tile\.openstreetmap\.org|[abc]\.tile\.openstreetmap\.org)$/.test(
            u.origin
          )
        )
          providerRefusals.push({ profile, origin: u.origin });
        else outside.push(u.origin + u.pathname);
        return route.abort();
      }
      const body = request.method() === 'POST' ? request.postDataJSON() : null;
      if (u.pathname.endsWith('/create_family_booking_v1')) {
        assert.deepEqual(
          body.p_command.booking.dates,
          { start_date: null, end_date: null },
          'Title-only App saves must preserve undated bookings'
        );
        creates++;
        if (failure === 'create-block') {
          failure = null;
          faults.push({ profile, kind: 'blocked-before-create' });
          return route.abort('failed');
        }
      }
      const saveRpc = /\/save_family_booking_unit_v[1-6]$/.test(u.pathname),
        reviewRpc = /\/review_family_booking_unit_v[1-6]$/.test(u.pathname);
      if (saveRpc) {
        saves++;
        if (failure === 'save-block') {
          failure = null;
          faults.push({ profile, kind: 'blocked-before-save' });
          return route.abort('failed');
        }
      }
      if (reviewRpc) {
        reviews++;
        if (failure === 'review-block') { failure=null;faults.push({profile,kind:'blocked-before-review'});return route.abort('failed'); }
      }
      if ((body?.p_command && (!/\/get_/.test(u.pathname) || body.p_cancel === true)) ||
          (u.pathname.startsWith('/rest/v1/') && !u.pathname.includes('/rpc/') && !['GET','HEAD','OPTIONS'].includes(request.method())))
        commandRequests.push({ profile, client: requestVariant, path: u.pathname, cancellation: body.p_cancel === true, body_sha256: hash(JSON.stringify(body ?? request.postData())) });
      // Model the local API gateway's publishable-key lookup. User JWTs from
      // actual GoTrue/TOTP are forwarded unchanged; only the public anonymous
      // API-key fallback is translated to this fixture's anonymous role token.
      const headers = { ...request.headers(), connection: 'close' };
      const publicKey = requestVariant === 'prior' ? prior.publicKey : f.anon_key;
      if (headers.apikey !== undefined) {
        assert.equal(headers.apikey, publicKey);
        headers.apikey = f.anonymous_gateway_jwt;
      } else assert.ok(['GET', 'HEAD', 'OPTIONS'].includes(request.method()));
      if (headers.authorization === 'Bearer ' + publicKey) headers.authorization = 'Bearer ' + f.anonymous_gateway_jwt;
      let response;
      try {
        response = await route.fetch({ url: f.api + u.pathname + u.search, headers, maxRedirects: 0, maxRetries: 0 });
      } catch (error) {
        const cancelled = request.failure()?.errorText ?? null;
        const detail = { profile, path: u.pathname, method: request.method(), cancelled, code: error.code ?? null };
        if (closing || /ERR_ABORTED|cancelled|Target.*closed|disposed/i.test(cancelled ?? ''))
          cancelledReads.push(detail);
        else transportErrors.push(detail);
        await route.abort().catch(() => {});
        return;
      }
      statuses.push({
        profile,
        client: requestVariant,
        path: u.pathname,
        method: request.method(),
        status: response.status(),
      });
      if (u.pathname === '/auth/v1/logout') {
        assert.equal(response.status(), 204);
        assert.equal(u.searchParams.get('scope') ?? 'global', 'global');
        logouts.push({profile,client:requestVariant,status:204,scope:'global'});
      }
      if (u.pathname.startsWith('/auth/v1/')) {
        const data = await response.json().catch(() => null);
        if (data?.access_token) token = data.access_token;
      }
      if (failure === 'create-drop' && u.pathname.endsWith('/create_family_booking_v1')) {
        assert.equal(response.status(), 200);
        failure = null;
        faults.push({ profile, kind: 'real-commit-reply-lost' });
        return route.abort('failed');
      }
      if (
        failure === 'cancel-drop' &&
        u.pathname.endsWith('/get_family_booking_creation_outcome_v1') &&
        body?.p_cancel === true
      ) {
        assert.equal(response.status(), 200);
        failure = null;
        faults.push({ profile, kind: 'real-cancellation-reply-lost' });
        return route.abort('failed');
      }
      if (failure === 'unit-cancel-drop' && body?.p_cancel === true && /\/get_family_booking_unit(?:_review)?_outcome_v[1-6]$/.test(u.pathname)) {
        assert.equal(response.status(), 200); failure = null; faults.push({profile,kind:'real-cancellation-reply-lost'}); return route.abort('failed');
      }
      if ((failure === 'save-drop' && saveRpc) || (failure === 'review-drop' && reviewRpc)) {
        assert.equal(response.status(), 200);
        failure = null;
        faults.push({ profile, kind: saveRpc ? 'real-booking-reply-lost' : 'real-review-reply-lost' });
        return route.abort('failed');
      }
      return route.fulfill({
        response,
        headers: { ...response.headers(), 'access-control-allow-origin': f.logical_site },
      });
    });
    await context.routeWebSocket('**/*', (ws) => ws.close());
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push({ profile, message: e.message }));
    const login = async (who = actor) => {
      await page.locator('input[type=email]').fill(who.email);
      await page.locator('input[type=password]').fill(who.password);
      await page.getByRole('button', { name: 'Sign In', exact: true }).click();
      const factor = page.locator('input[autocomplete=one-time-code]');
      await expect(factor).toBeVisible({ timeout: 30000 });
      await factor.fill(code(who.secret));
      await page.locator('button[type=submit]').click();
      await expect(factor).toHaveCount(0, { timeout: 30000 });
      await expect(page).not.toHaveURL(/\/login(?:[?#]|$)/, { timeout: 30000 });
      await expect(page.locator('input[type=email]')).toHaveCount(0, { timeout: 30000 });
    };
    const api = async (name, body) => {
      assert.ok(token);
      const result = await context.request.post(f.api + '/rest/v1/rpc/' + name, {
        headers: { apikey: f.anon_key, Authorization: 'Bearer ' + token },
        data: body,
      });
      assert.equal(result.status(), 200);
      return result.json();
    };
    const reloadTrip = () => page.goto(f.logical_site + '/trips/' + actor.trip_id);
    try {
      const facts = async () => {
        const value = await api(readName, { p_trip_id: actor.trip_id });
        if (!lifecycle) return value;
        assert.equal(value.format, 'family.complete-planner-view.v8');
        assert.equal(value.native_controls, true);
        assert.equal(value.complete.format, 'family.complete-planner-view.v6');
        assert.equal(value.revision, value.complete.revision);
        assert.deepEqual(value.scope, value.complete.scope);
        assert.deepEqual(value.lifecycle.map(x => x.reservation_id).sort(),
          value.complete.transport.booking_view.bookings.map(x => x.record.id).sort());
        assert.ok(value.lifecycle.every(x => x.trashed_at === null && x.trashed_by_person_id === null));
        return value.complete;
      };
      const recordOf = (v, id) => v.transport.booking_view.bookings.find((b) => b.record.id === id).record;
      const edit = async (name) => {
        const article = page.getByRole('article', { name, exact: true });
        const row = page.locator('[data-reservation-row-id]').filter({ has: page.getByText(name, { exact: true }) });
        await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
        await ((await article.count()) ? article : row).getByRole('button', { name: 'Edit', exact: true }).click();
        await expect(titleField(page)).toBeVisible();
        await expect(page.getByRole('button', { name: /^(Update|Submit proposal)$/, exact: true })).toBeEnabled();
      };
      const finish = async (label = 'Update') => {
        await page.getByRole('dialog').getByRole('button', { name: label, exact: true }).click();
        await expect(titleField(page)).toHaveCount(0, { timeout: 30000 });
      };
      const cd = () => page.getByRole('dialog', { name: 'Convert saved booking', exact: true });
      const conversion = async (name) => {
        await edit(name);
        await page.getByRole('button', { name: 'Convert saved booking…', exact: true }).click();
        await cd()
          .getByLabel('Reason for conversion', { exact: true })
          .fill('Family confirmed the revised booking category');
        await cd().getByLabel('Booking venue choice', { exact: true }).selectOption('set');
      };
      const clearOriginal = async (label) => {
        await page.getByRole('button', { name: label, exact: true }).click();
        await expect.poll(async () => (await rows(page)).length, { timeout: 30000 }).toBe(0);
        await bookings(page);
      };
      const {openWarm,closeWarm,oldProbe,armAndResolve}=compatibilityProbe({
        page,context,expect,actor,profile,site:f.logical_site,output,api:f.api,publicKey:f.anon_key,
        work:localWork,rows,record:label=>record(profile,label),login,trip:reloadTrip,bookings:()=>bookings(page),navigateBookings:bookings,
        getWarm:()=>priorPage,setWarm:p=>{priorPage=p;},setVariant:v=>{variant=v;},
        error:message=>errors.push({profile,client:'prior',message}),commands:()=>commandRequests.length,
        token:()=>token,logouts:()=>logouts.length,logoutEvents:()=>logouts,faults:()=>faults.length,
        setFault:v=>{failure=v;},
      });
      await page.goto(f.logical_site + '/login');
      await login();
      record(profile, 'normal App password and real TOTP sign-in selects the bound booking candidate');
      await reloadTrip();
      await bookings(page);
      await expect(page.getByText('Startup hotel', { exact: true }).first()).toBeVisible();
      assert.ok((await localWork(page)).some((d) => d.name.startsWith('trek-offline-f1-')));
      assert.ok(
        statuses.some(
          (s) => s.profile === profile && s.path.endsWith('/'+readName) && s.status === 200
        )
      );
      record(
        profile,
        'normal bootstrap loads coherent '+(lifecycle?'v8':'v6')+' facts into the source-owned database without a custom React root or planner install'
      );
      await openWarm(true);
      await openForm(page, 'Normal App created hotel');
      const native = page.getByRole('dialog').filter({ has: titleField(page) });
      if (phone) await native.getByRole('button', { name: 'Accommodation', exact: true }).click();
      else {
        await native.getByRole('button', { name: /^(Booking type|Type):/i }).click();
        await page.getByText('Accommodation', { exact: true }).last().click();
      }
      await expect(native.getByLabel('Hotel publication', { exact: true })).toBeVisible();
      await finish('Add');
      const created = (await facts()).transport.booking_view.bookings.find(
        (b) => b.record.title === 'Normal App created hotel'
      );
      assert.ok(created);
      assert.equal(created.record.type, 'hotel');
      assert.equal(created.dates.start_date, null);
      assert.equal(created.dates.end_date, null);
      assert.equal(creates, 0);
      record(profile, 'normal native creation uses the complete hotel writer and preserves unchosen dates');
      await edit('Startup hotel');
      await titleField(page).fill('Edited startup hotel');
      await finish();
      assert.equal(recordOf(await facts(), actor.hotel_id).title, 'Edited startup hotel');
      record(profile, 'actual native hotel detail edit uses the admitted v5 SDK path');
      const lostCount = faults.length;
      await edit('Edited startup hotel');
      await titleField(page).fill('Lost reply hotel');
      failure = 'save-drop';
      await page.getByRole('button', { name: 'Update', exact: true }).click();
      await expect.poll(() => faults.length).toBe(lostCount + 1);
      await expect(page.getByRole('button', { name: /^(Update|Submit proposal)$/, exact: true })).toBeEnabled();
      assert.equal((await rows(page))[0].schemaVersion, 15);
      let sent = saves;
      await oldProbe('schema15 pending hotel', {warm:true});
      await armAndResolve('schema15 committed hotel', 'Cancel original booking save…', true);
      assert.equal(saves, sent);
      assert.equal(recordOf(await facts(), actor.hotel_id).title, 'Lost reply hotel');
      record(profile, 'normal App cold recovery confirms a lost hotel reply without a second save');
      await conversion('Lost reply hotel');
      await cd().getByLabel('New booking type', { exact: true }).selectOption('event');
      await cd().getByLabel('Booking title', { exact: true }).fill('Startup converted event');
      const count = faults.length;
      failure = 'save-drop';
      await cd().getByRole('button', { name: 'Convert booking', exact: true }).click();
      await expect.poll(() => faults.length).toBe(count + 1);
      await expect(cd().getByRole('button', { name: 'Convert booking', exact: true })).toBeEnabled();
      assert.equal((await rows(page))[0].schemaVersion, 17);
      sent = saves;
      await openWarm(false);
      await oldProbe('schema17 pending conversion', {warm:true});
      await clearOriginal('Check retained booking save');
      assert.equal(saves, sent);
      assert.equal(recordOf(await facts(), actor.hotel_id).type, 'event');
      record(
        profile,
        'normal conversion entrypoint and schema17 cold recovery commit the exact outbound original once'
      );
      await conversion('Startup event');
      await cd().getByLabel('Booking title', { exact: true }).fill('Startup converted hotel');
      await cd().getByLabel('Saved place choice', { exact: true }).selectOption('create_manual');
      await cd().getByLabel('New lodging name', { exact: true }).fill('Startup independent lodging');
      await cd().getByLabel('New saved-place address', { exact: true }).fill('Shared lodging address');
      await cd().getByLabel('Reservation address', { exact: true }).fill('Independent booking address');
      await cd().getByLabel('Visit relationship', { exact: true }).selectOption('set');
      await cd().getByLabel('Booking visit', { exact: true }).selectOption('');
      await cd()
        .getByRole('checkbox', { name: 'Owner ' + profile, exact: true })
        .check();
      await page.screenshot({ path: path.join(output, profile + '-normal-conversion-editor.png') });
      await cd().getByRole('button', { name: 'Convert booking', exact: true }).click();
      await expect(cd()).toHaveCount(0, { timeout: 30000 });
      let v = await facts(),
        r = recordOf(v, actor.event_id);
      assert.equal(r.type, 'hotel');
      assert.ok(r.starts_at.includes('123456'));
      assert.equal(
        v.booking_venues.find((e) => e.reservation_id === actor.event_id).venue.address_text,
        'Independent booking address'
      );
      assert.deepEqual(v.booking_allocations.find((e) => e.reservation_id === actor.event_id).person_ids, [
        actor.person,
      ]);
      record(
        profile,
        'normal inbound conversion resolves actual Person identities and commits a new lodging and booking address while retaining precise clocks'
      );
      await edit('Startup converted hotel');
      await titleField(page).fill('Edited converted hotel');
      await finish();
      assert.equal(recordOf(await facts(), actor.event_id).starts_at, r.starts_at);
      record(profile, 'normal hotel editing after conversion preserves the classified clock aggregate');
      await closeWarm();
      const signOut = async () => {
        await page.evaluate(async () => {
          const res = await globalThis.fetch('/api/auth/logout', { method: 'POST' });
          if (!res.ok) throw new Error('Actual product logout failed');
        });
        await page.goto(f.logical_site + '/login');
      };
      await signOut();
      await login(actor.child);
      await reloadTrip();
      await bookings(page);
      const beforeProposal = recordOf(await facts(), actor.review_id);
      await expect(page.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
      await conversion('Review hotel');
      const proposer = cd();
      await proposer.getByLabel('New booking type', { exact: true }).selectOption('event');
      await proposer.getByLabel('Booking title', { exact: true }).fill('Reviewed startup event');
      await proposer.getByLabel('Booking address', { exact: true }).fill('Native proposed address');
      await proposer.getByLabel('Conversion publication', { exact: true }).selectOption('propose');
      await proposer.getByRole('button', { name: 'Submit conversion proposal', exact: true }).click();
      await expect(proposer).toHaveCount(0, { timeout: 30000 });
      assert.deepEqual(recordOf(await facts(), actor.review_id), beforeProposal);
      record(profile, 'normal real proposer opens native conversion controls and submits the whole proposal without publishing an overlay');
      await page.getByRole('button', { name: 'Family booking proposals', exact: true }).click();
      await page.getByRole('button', { name: 'View full proposal', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Approve full proposal', exact: true })).toHaveCount(0);
      record(profile, 'normal proposal author sees retained full intent and cannot approve their own proposal');
      await signOut();
      await login();
      assert.equal(recordOf(await facts(), actor.review_id).type, 'hotel');
      await reloadTrip();
      await bookings(page);
      await page.getByRole('button', { name: 'Family booking proposals', exact: true }).click();
      await page.getByRole('button', { name: 'View full proposal', exact: true }).click();
      await expect(page.getByLabel('Booking type conversion', { exact: true })).toContainText('hotel → event');
      await page.screenshot({ path: path.join(output, profile + '-normal-conversion-review.png') });
      record(
        profile,
        'normal native review displays the complete proposal authored through normal App controls'
      );
      await openWarm(false);
      const reviewsBefore = reviews,
        reviewFault = faults.length;
      failure = 'review-drop';
      await page.getByRole('button', { name: 'Approve full proposal', exact: true }).click();
      await expect.poll(() => faults.length).toBe(reviewFault + 1);
      await expect(page.getByRole('button', { name: 'Retry original review', exact: true })).toBeEnabled();
      assert.ok((await rows(page)).some((row) => row.schemaVersion === 18));
      assert.equal(reviews, reviewsBefore + 1);
      await oldProbe('schema18 pending review', {warm:true});
      await armAndResolve('schema18 committed review', 'Cancel original booking review…', true);
      assert.equal(reviews, reviewsBefore + 1);
      assert.equal(recordOf(await facts(), actor.review_id).type, 'event');
      record(
        profile,
        'normal schema18 review recovery resolves a lost approval after cold startup without another decision'
      );
      await conversion('Edited converted hotel');
      await cd().getByLabel('New booking type', { exact: true }).selectOption('event');
      const blocked = faults.length;
      failure = 'save-block';
      await cd().getByRole('button', { name: 'Convert booking', exact: true }).click();
      await expect.poll(() => faults.length).toBe(blocked + 1);
      await expect(cd().getByRole('button', { name: 'Convert booking', exact: true })).toBeEnabled();
      const original = (await rows(page))[0];
      assert.equal(original.schemaVersion, 17);
      sent = saves;
      await oldProbe('schema17 unsent earlier-session conversion', {warm:true,logout:true});
      await page.getByRole('button', { name: 'Retry original booking save', exact: true }).click();
      await expect(page.getByText(/earlier sign-in/).first()).toBeVisible();
      assert.equal(saves, sent);
      assert.deepEqual((await rows(page))[0], original);
      record(
        profile,
        'actual normal sign-out and later sign-in preserve the exact conversion and refuse redispatch from the earlier session'
      );
      await armAndResolve('schema17 cancelled unsent conversion', 'Cancel original booking save…', null);
      await expect.poll(async () => (await rows(page)).length).toBe(0);
      await bookings(page);
      assert.equal(saves, sent);
      assert.equal(recordOf(await facts(), actor.event_id).type, 'hotel');
      record(
        profile,
        'normal successor recovery cancels the earlier conversion without applying it or changing the published hotel'
      );
      await reloadTrip();
      await bookings(page);
      assert.equal((await rows(page)).length, 0);
      assert.equal(creates, 0);
      const archives = (await localWork(page))
        .map((d) => d.journal?.familyBookingCreationArchive)
        .filter((a) => a?.format === 'family.original-command-archive.v9');
      for (const a of archives) {
        assert.equal(Object.hasOwn(a, 'booking_lifecycle'), false);
        const retained = [...a.booking_units, ...a.booking_unit_reviews];
        assert.equal(new Set(retained.map((e) => e.row.body.command.scope.user_id)).size, 1);
      }
      const archive = archives.find((a) => a.booking_units.some((e) => e.id === original.id));
      assert.ok(archive);
      assert.ok(archive.booking_units.some((e) => e.row.schemaVersion === 15 && e.state === 'committed'));
      assert.ok(archive.booking_unit_reviews.some((e) => e.row.schemaVersion === 18 && e.state === 'committed'));
      const cancellation = archive.booking_units.find((e) => e.id === original.id);
      assert.equal(cancellation.state, 'cancelled');
      assert.deepEqual(cancellation.row, original);
      record(profile, 'cold normal startup retains terminal decisions and uses no legacy header creation writer');
      // A genuinely unsent hotel edit exercises schema15 cancellation, separately from an already committed edit.
      await openWarm(false);
      await edit('Edited converted hotel');
      await titleField(page).fill('Unsent hotel edit must not publish');
      let losses=faults.length;failure='save-block';
      await page.getByRole('button',{name:'Update',exact:true}).click();
      await expect.poll(()=>faults.length).toBe(losses+1);
      await expect(page.getByRole('button',{name:'Update',exact:true})).toBeEnabled();
      assert.equal((await rows(page))[0].schemaVersion,15);
      await oldProbe('schema15 unsent hotel',{warm:true,logout:true});
      await armAndResolve('schema15 cancelled unsent hotel','Cancel original booking save…',false);
      assert.equal(recordOf(await facts(),actor.event_id).title,'Edited converted hotel');
      record(profile,'old-client cancellation lifecycle never publishes the unsent schema15 hotel edit');

      // Actual native author UI creates another proposal; cancelling the unsent reviewer attempt must leave it pending.
      await closeWarm();await signOut();await login(actor.child);await reloadTrip();await bookings(page);
      await conversion('Reviewed startup event');
      await cd().getByLabel('New booking type',{exact:true}).selectOption('hotel');
      await cd().getByLabel('Visit relationship',{exact:true}).selectOption('set');
      await cd().getByLabel('Booking visit',{exact:true}).selectOption('');
      await cd().getByLabel('Booking title',{exact:true}).fill('Proposal whose review must be cancelled');
      await cd().getByLabel('Conversion publication',{exact:true}).selectOption('propose');
      await cd().getByRole('button',{name:'Submit conversion proposal',exact:true}).click();await expect(cd()).toHaveCount(0,{timeout:30000});
      await signOut();await login();await reloadTrip();await bookings(page);
      await page.getByRole('button',{name:'Family booking proposals',exact:true}).click();await page.getByRole('button',{name:'View full proposal',exact:true}).click();
      await openWarm(false);losses=faults.length;failure='review-block';
      await page.getByRole('button',{name:'Approve full proposal',exact:true}).click();await expect.poll(()=>faults.length).toBe(losses+1);
      await expect(page.getByRole('button',{name:'Retry original review',exact:true})).toBeEnabled();assert.equal((await rows(page))[0].schemaVersion,18);
      await oldProbe('schema18 unsent review',{warm:true,logout:true});
      await armAndResolve('schema18 cancelled unsent review','Cancel original booking review…',false);
      assert.equal(recordOf(await facts(),actor.review_id).type,'event');
      const pendingView=await api('get_family_booking_unit_review_view_v6',{p_trip_id:actor.trip_id});assert.equal(pendingView.proposals.length,1);
      record(profile,'cancelling the retained schema18 review attempt preserves the actual pending Family proposal and published booking');
      await page.getByRole('button',{name:'Family booking proposals',exact:true}).click();await page.getByRole('button',{name:'View full proposal',exact:true}).click();
      await page.getByRole('button',{name:'Reject full proposal',exact:true}).click();
      await expect.poll(async()=>(await rows(page)).length,{timeout:30000}).toBe(0);
      await expect.poll(async()=>(await api('get_family_booking_unit_review_view_v6',{p_trip_id:actor.trip_id})).proposals.length,{timeout:30000}).toBe(0);
      assert.equal(recordOf(await facts(),actor.review_id).type,'event');
      record(profile,'a later explicit native rejection uses a new reviewer original and does not execute the cancelled approval');
      await oldProbe('archive-only v9 history', {warm:true,logout:true,terminal:true});
      assert.equal((await rows(page)).length,0);
      await bookings(page);
      record(profile,'candidate cold startup after old archive-only cache clear and real sign-out preserves terminal history');
    } catch (error) {
      await writeFile(
        path.join(output, profile + '-work-failure-private.json'),
        JSON.stringify(await localWork(page)),
        { mode: 0o600 }
      );
      await writeFile(path.join(output, profile + '-failure-private.txt'), await page.locator('body').innerText(), {
        mode: 0o600,
      });
      await page.screenshot({ path: path.join(output, profile + '-failure.png') });
      throw error;
    } finally {
      closing = true;
      await context.close();
    }
  }
  assert.deepEqual((await production210(f.prior_artifact,f.logical_api)).proof,prior.proof);
  if (released) {
    assert.equal(checks.length, 186);
    assert.deepEqual(
      await releaseArtifact(f.candidate_root, sourceSha, f.anon_key, f.logical_api, selectedProfile),
      released
    );
  }
  assert.ok(commandRequests.every(r=>r.client === 'candidate'), 'Old clients must never dispatch newer originals');
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
  assert.deepEqual(transportErrors, []);
  const afterDigest = createHash('sha256');
  for (const file of files) {
    afterDigest.update(file + '\0');
    afterDigest.update(await readFile(path.join(root, file)));
  }
  assert.equal(afterDigest.digest('hex'), sourceSha);
  for (const [file, digest] of Object.entries(fixtureSources))
    assert.equal(hash(await readFile(path.join(root, file))), digest);
  const artifacts = {};
  async function manifest(dir, prefix = '') {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, e.name),
        key = path.join(prefix, e.name);
      if (e.isDirectory()) await manifest(file, key);
      else artifacts[key] = hash(await readFile(file));
    }
  }
  await manifest(dist);
  await writeFile(
    path.join(output, 'app-browser-proof.json'),
    JSON.stringify(
      {
        format: 'family-booking-production-proof.v1',
        passed: checks.length,
        failed: 0,
        skipped: 0,
        checks,
        faults,
        statuses,
        errors,
        outside,
        providerRefusals,
        transportErrors,
        cancelledReads,
        default_App_bootstrap_exercised: true,
        release_build:true,
        lifecycle_baseline:lifecycle,
        release_version:expectedVersion,
        release_source_commit:sourceCommit,
        ...(released ? { frozen_artifact: released.proof, frozen_artifact_manifest_revalidated: true,
          frozen_candidate_root: f.candidate_root, frozen_asset_base: f.asset_base, frozen_artifact_rebuilt: false } : {}),
        exact_public_receipt_and_descriptor:true,
        exact_production210_exercised: true,
        frozen_production: prior.proof,
        commandRequests,
        logouts,
        source_owned_database: true,
        production_origin_profile: true,
        production_profile: selectedProfile,
        actual_native_desktop_phone: true,
        real_Auth_PostgREST: true,
        SDK_or_successful_API_responses_synthesized: false,
        anonymous_gateway_key_translation: true,
        user_JWTs_forwarded_unchanged: true,
        service_worker_exercised: false,
        hosted_mutations: 0,
        production_activated: false,
        App_inputs_sha256: sourceSha,
        fixture_source_sha256: fixtureSources,
        compiled_artifact_sha256: artifacts,
      },
      null,
      2
    ) + '\n',
    { mode: 0o600 }
  );
} catch (error) {
  await writeFile(
    path.join(output, 'app-browser-failure-private.json'),
    JSON.stringify(
      {
        checks,
        faults,
        statuses,
        errors,
        outside,
        providerRefusals,
        transportErrors,
        cancelledReads,
        message: error.message,
      },
      null,
      2
    ) + '\n',
    { mode: 0o600 }
  );
  runError = error;
} finally {
  const closeErrors = [];
  for (const owned of [browser, browserServer]) {
    try { if (owned) await owned.close(); }
    catch (error) { closeErrors.push(error); }
  }
  if (closeErrors.length) runError = new AggregateError([...(runError ? [runError] : []), ...closeErrors], 'Owned browser cleanup failed');
}

if (runError) throw runError;

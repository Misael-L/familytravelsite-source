// Ordinary index/main/App, production profile and installed SDK; owned local services only.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { production210 } from '../booking-compatibility/production210.mjs';
import { decodeFixtureGraph, lifecycleJournal, lifecycleRow } from './seed.mjs';

const root = fileURLToPath(new URL('../../../..', import.meta.url)),
  client = path.join(root, 'client');
const input = process.argv[2];
assert.match(
  input ?? '',
  /^\/private\/tmp\/family-booking-lifecycle-compatibility-[^/]+\/browser-fixture-private\.json$/
);
assert.equal(await realpath(input), input);
assert.equal((await stat(input)).mode & 0o077, 0);
const f = JSON.parse(await readFile(input, 'utf8')),
  output = path.dirname(input);
assert.equal(f.format, 'family-booking-lifecycle-compatibility-input.v1');
assert.equal(f.schema, 233);
assert.match(f.nonce, /^[a-f0-9]{32}$/);
assert.match(f.api, /^http:\/\/127\.0\.0\.1:59[89][0-9][0-9]$/);
f.gateway = f.anon_key;
const hash = (v) => createHash('sha256').update(v).digest('hex');
const prior = await production210(f.prior_artifact, f.logical_api);
f.anon_key = prior.publicKey;
const policy = JSON.parse(await readFile(path.join(client, 'corePrimaryProfiles.json'), 'utf8'));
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
  'client/tests/browser/booking-lifecycle-compatibility/run.mjs',
  'client/tests/browser/booking-lifecycle-compatibility/seed.mjs',
  'supabase/tests/booking_lifecycle_compatibility.py',
  'client/tests/browser/booking-compatibility/production210.mjs',
])
  fixtureSources[file] = hash(await readFile(path.join(root, file)));
// Only public connection settings enter Vite. Passwords and TOTP state stay runtime-only.
await writeFile(
  path.join(output, '.env.production'),
  'VITE_DATA_PLANE=supabase\nVITE_SUPABASE_URL=' +
    f.logical_api +
    '\nVITE_SUPABASE_ANON_KEY=' +
    f.anon_key +
    '\nVITE_FAMILY_CORE_WRITER_PROFILE=' +
    policy.bookingProduction +
    '\n',
  { mode: 0o600 }
);
process.chdir(client);
for (const workspace of ['@family/shared-compat', '@trek/shared'])
  execFileSync('npm', ['run', 'build', '--workspace=' + workspace], { cwd: root, stdio: 'inherit' });
const dist = path.join(output, 'actual-dist');
await build({
  configFile: path.join(client, 'vite.config.js'),
  root: client,
  envDir: output,
  mode: 'production',
  define: {
    'import.meta.env.VITE_DATA_PLANE': JSON.stringify('supabase'),
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(f.logical_api),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(f.anon_key),
    'import.meta.env.VITE_FAMILY_CORE_WRITER_PROFILE': JSON.stringify(policy.bookingProduction),
    'import.meta.env.VITE_MAPBOX_ACCESS_TOKEN': JSON.stringify(''),
  },
  build: { outDir: dist, emptyOutDir: false },
});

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
  '.woff2': 'font/woff2',
};
const checks = [],
  errors = [],
  outside = [],
  providerRefusals = [],
  requests = [],
  exports = [];
const record = (profile, kind, label) => {
  checks.push({ profile, kind, label, passed: true });
  process.stdout.write(profile + '/' + kind + ': ' + label + '\n');
};
const code = (secret) => {
  let bits = '';
  for (const c of secret.toUpperCase().replace(/=+$/, ''))
    bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((v) => parseInt(v, 2))),
    t = Buffer.alloc(8);
  t.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', key).update(t).digest(),
    o = h.at(-1) & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0');
};
const viewKey = (user, trip) => {
  let h = 14695981039346656037n;
  for (const c of `${user}:trip:${trip}`) h = BigInt.asUintN(64, (h ^ BigInt(c.charCodeAt(0))) * 1099511628211n);
  return Number(h & ((1n << 53n) - 1n)) || 1;
};
async function work(page) {
  return page.evaluate(async () => {
    const result = [];
    for (const { name } of await indexedDB.databases()) {
      if (!name?.startsWith('trek-offline-f1-')) continue;
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      try {
        const get = (table, key) =>
          new Promise((res, rej) => {
            const r =
              key === undefined
                ? db.transaction(table).objectStore(table).getAll()
                : db.transaction(table).objectStore(table).get(key);
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
          });
        result.push({
          name,
          rows: await get('mutationQueue'),
          journal: await get('syncMeta', -4),
          owner: await get('syncMeta', 0),
        });
      } finally {
        db.close();
      }
    }
    return result.sort((a, b) => a.name.localeCompare(b.name));
  });
}
async function seed(page, row, journal, queued) {
  await page.evaluate(
    async ({ row, journal, queued, actor, source }) => {
      const name = localStorage.getItem('family-native-current.v1');
      if (!name?.startsWith('trek-offline-f1-')) throw Error('Actual App must select its source-owned database first');
      await navigator.locks.request('trek-mutation-flush:' + name, async () => {
        const db = await new Promise((res, rej) => {
          const r = indexedDB.open(name);
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
        try {
          await new Promise((res, rej) => {
            const tx = db.transaction(['mutationQueue', 'syncMeta'], 'readwrite'),
              table = tx.objectStore('syncMeta'),
              r = table.get(0);
            tx.oncomplete = res;
            tx.onerror = () => rej(tx.error);
            tx.onabort = () => rej(tx.error ?? Error('Owner or pre-existing work mismatch'));
            r.onsuccess = () => {
              const o = r.result?.sourceOwner;
              if (
                !o ||
                o.source !== source ||
                o.user_id !== actor.id ||
                o.family_id !== actor.family ||
                o.person_id !== actor.person
              ) {
                tx.abort();
                return;
              }
              const count = tx.objectStore('mutationQueue').count();
              count.onsuccess = () => {
                if (count.result) {
                  tx.abort();
                  return;
                }
                table.put(journal);
                if (queued) tx.objectStore('mutationQueue').put(row);
              };
            };
          });
        } finally {
          db.close();
        }
      });
    },
    { row, journal, queued, actor: f.actors.owner, source: f.logical_api }
  );
}
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  for (const profile of ['desktop', 'phone'])
    for (const kind of ['unknown', 'withdrawal', 'terminal', 'review']) {
      const actor = f.actors.owner,
        cfg = f.configs[profile][kind],
        variants = new Map();
      let token,
        logoutCount = 0;
      const context = await browser.newContext({
        viewport: profile === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
        isMobile: profile === 'phone',
        hasTouch: profile === 'phone',
        locale: 'en-US',
        serviceWorkers: 'block',
      });
      await context.routeWebSocket('**/*', (ws) => ws.close());
      await context.route('**/*', async (route) => {
        const request = route.request(),
          u = new URL(request.url());
        let variant = 'current';
        try {
          variant = variants.get(request.frame().page()) ?? 'current';
        } catch {
          // A browser-owned request without a page uses the current local artifact.
        }
        if (u.origin === f.logical_site) {
          const folder = variant === 'prior' ? prior.directory : dist;
          let file = path.resolve(folder, '.' + decodeURIComponent(u.pathname));
          assert.ok(file.startsWith(folder + '/'));
          try {
            if (!(await stat(file)).isFile()) throw Error('route');
          } catch {
            if (request.resourceType() === 'document') file = path.join(folder, 'index.html');
            else return route.abort();
          }
          assert.equal(await realpath(file), file);
          return route.fulfill({ path: file, contentType: mime[path.extname(file)] ?? 'application/octet-stream' });
        }
        if (u.origin !== f.logical_api) {
          if (
            /^(https:\/\/)(api\.frankfurter\.(app|dev)|api\.open-meteo\.com|weather\.open-meteo\.com|tiles\.openfreemap\.org|demotiles\.maplibre\.org|([abc]\.)?tile\.openstreetmap\.org)$/.test(
              u.origin
            )
          )
            providerRefusals.push(u.origin);
          else outside.push(u.origin + u.pathname);
          return route.abort();
        }
        const body = request.method() === 'POST' ? request.postDataJSON() : null;
        if (
          (body?.p_command && (!/\/get_/.test(u.pathname) || body.p_cancel === true)) ||
          (!u.pathname.includes('/rpc/') &&
            u.pathname.startsWith('/rest/v1/') &&
            !['GET', 'HEAD', 'OPTIONS'].includes(request.method()))
        )
          requests.push({ profile, kind, variant, path: u.pathname });
        const headers = { ...request.headers(), connection: 'close' };
        if (headers.apikey !== undefined) {
          assert.equal(headers.apikey, f.anon_key);
          headers.apikey = f.gateway;
        }
        if (headers.authorization === 'Bearer ' + f.anon_key) headers.authorization = 'Bearer ' + f.gateway;
        let response;
        try {
          response = await route.fetch({ url: f.api + u.pathname + u.search, headers, maxRedirects: 0, maxRetries: 0 });
        } catch {
          return route.abort().catch(() => {});
        }
        if (u.pathname.startsWith('/auth/v1/')) {
          const data = await response.json().catch(() => null);
          if (data?.access_token) token = data.access_token;
        }
        if (u.pathname === '/auth/v1/logout') {
          assert.equal(response.status(), 204);
          logoutCount++;
        }
        return route.fulfill({
          response,
          headers: { ...response.headers(), 'access-control-allow-origin': f.logical_site },
        });
      });
      const page = await context.newPage();
      variants.set(page, 'current');
      page.on('pageerror', (e) => errors.push({ profile, kind, message: e.message }));
      const login = async () => {
        await page.goto(f.logical_site + '/login');
        await page.locator('input[type=email]').fill(actor.email);
        await page.locator('input[type=password]').fill(actor.password);
        await page.getByRole('button', { name: 'Sign In', exact: true }).click();
        const factor = page.locator('input[autocomplete=one-time-code]');
        await expect(factor).toBeVisible({ timeout: 30000 });
        await factor.fill(code(actor.secret));
        await page.locator('button[type=submit]').click();
        await expect(factor).toHaveCount(0, { timeout: 30000 });
      };
      const api = async (name, body, bearer = token) => {
        const response = await context.request.post(f.api + '/rest/v1/rpc/' + name, {
          headers: { apikey: f.gateway, Authorization: 'Bearer ' + bearer },
          data: body,
        });
        assert.equal(response.status(), 200, 'Owned API ' + name);
        return response.json();
      };
      const graph = async () => {
        const r = await fetch(f.control + '/graph', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + f.control_token, 'content-type': 'application/json' },
          body: JSON.stringify({ profile, kind }),
        });
        assert.equal(r.status, 200);
        return (await r.json()).sha256;
      };
      const go = async () => page.goto(f.logical_site + '/trips/' + cfg.trip_id);
      await login();
      await go();
      await expect(page.getByRole('button', { name: 'Plan', exact: true }).first()).toBeVisible({ timeout: 45000 });
      await expect(page.getByRole('button', { name: 'Booking Trash & review', exact: true })).toHaveCount(0);
      record(
        profile,
        kind,
        'unmodified current-source normal App signs in through real MFA without admitting lifecycle controls'
      );
      const warm = await context.newPage();
      variants.set(warm, 'prior');
      warm.on('pageerror', (e) => errors.push({ profile, kind, variant: 'prior', message: e.message }));
      await warm.goto(f.logical_site + '/trips/' + cfg.trip_id);
      await expect(warm.getByRole('button', { name: 'Plan', exact: true }).first()).toBeVisible({ timeout: 45000 });
      record(profile, kind, 'exact pinned production210 App opens normally before future-format work exists');
      const ctx = await api('get_family_booking_lifecycle_context_v1', {
        p_trip_id: cfg.trip_id,
        p_reservation_id: cfg.booking_id,
      });
      assert.deepEqual(ctx.admission, { dispatch: false, native_controls: false });
      let command = {
        format: 'family.booking-lifecycle.v1',
        operation_id: crypto.randomUUID(),
        reservation_id: cfg.booking_id,
        scope: ctx.scope,
        observation: ctx.observation,
        action: 'trash',
        publication: kind === 'unknown' ? 'direct' : 'propose',
      };
      let proof = null,
        proposal,
        queued = kind === 'unknown' || kind === 'review',
        entryState = 'pending';
      if (kind === 'withdrawal' || kind === 'terminal') {
        await api('save_family_booking_lifecycle_v1', { p_command: command });
        proof = await api('get_family_booking_lifecycle_outcome_v1', { p_command: command, p_cancel: false });
        assert.equal(proof.status, 'proposed');
        if (kind === 'withdrawal') {
          await api('get_family_booking_lifecycle_outcome_v1', { p_command: command, p_cancel: true });
          proof = { format: 'family.booking-lifecycle-cancellation.v1', previous_outcome: proof };
        } else entryState = 'committed';
      }
      if (kind === 'review') {
        const proposer = f.actors.proposer;
        const pc = await api(
          'get_family_booking_lifecycle_context_v1',
          { p_trip_id: cfg.trip_id, p_reservation_id: cfg.booking_id },
          proposer.token
        );
        const original = {
          ...command,
          operation_id: crypto.randomUUID(),
          scope: pc.scope,
          observation: pc.observation,
        };
        const ack = await api('save_family_booking_lifecycle_v1', { p_command: original }, proposer.token);
        const queue = await api('get_family_booking_lifecycle_proposals_v1', { p_trip_id: cfg.trip_id });
        const { can_review, ...descriptor } = queue.proposals.find((p) => p.id === ack.proposal_id);
        assert.equal(can_review, true);
        proposal = descriptor;
        command = {
          format: 'family.booking-lifecycle-review.v1',
          operation_id: crypto.randomUUID(),
          scope: ctx.scope,
          proposal_id: proposal.id,
          command_sha256: proposal.command_sha256,
          accept: false,
          note: '  Exact retained compatibility note  ',
        };
      }
      const row = lifecycleRow(command, f.logical_api, viewKey(actor.id, cfg.trip_id), proposal),
        journal = lifecycleJournal(row, entryState, proof);
      if (kind === 'unknown' || kind === 'review') journal.familyBookingCreationArchive.booking_lifecycle = [];
      await seed(page, row, journal, queued);
      const saved = await work(page),
        beforeGraph = await graph(),
        beforeRequests = requests.length;
      assert.equal(saved.length, 1);
      assert.deepEqual(saved[0].journal, journal);
      assert.equal(saved[0].rows.length, queued ? 1 : 0);
      record(
        profile,
        kind,
        'valid synthetic original is placed only in the actual App-selected source-owned IndexedDB database'
      );
      await warm.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await context.setOffline(true);
      await context.setOffline(false);
      await page.waitForTimeout(400);
      assert.deepEqual(await work(page), saved);
      assert.equal(requests.length, beforeRequests);
      record(
        profile,
        kind,
        'warm older App and real reconnect preserve exact queue journal and actor marker without replay'
      );
      const exportWork = async (variant) => {
        const pending = page.waitForEvent('download');
        await page.getByRole('button', { name: 'Export retained work', exact: true }).first().click();
        const download = await pending;
        const file = path.join(output, profile + '-' + kind + '-' + variant + '-export-private.json');
        await download.saveAs(file);
        const v = JSON.parse(await readFile(file, 'utf8'));
        if (v.format === 'family.original-work.v3') {
          assert.equal(hash(v.payload), v.sha256);
          const payload = JSON.parse(v.payload),
            data = decodeFixtureGraph(payload.graph);
          assert.equal(payload.automatic_replay, false);
          assert.equal(payload.database, saved[0].name);
          assert.deepEqual(payload.source_owner, saved[0].owner.sourceOwner);
          assert.deepEqual(
            data.queue,
            saved[0].rows.map((row) => ({ key: row.id, row }))
          );
          assert.deepEqual(data.booking_creation_terminal_originals, saved[0].journal);
        } else {
          assert.equal(v.format, 'family.retained-work.v1');
          assert.equal(v.automatic_replay, false);
          assert.equal(v.database, saved[0].name);
          assert.deepEqual(v.rows, saved[0].rows);
          assert.deepEqual(v.booking_creation_terminal_originals, saved[0].journal);
        }
        exports.push({ profile, kind, variant, format: v.format, sha256: hash(await readFile(file)) });
        record(profile, kind, variant + ' actual product export retains exact opaque rows and v10 journal');
      };
      for (const variant of ['current', 'prior']) {
        variants.set(page, variant);
        await go();
        if (variant === 'current' && kind === 'terminal') {
          await expect(page.getByRole('button', { name: 'Plan', exact: true }).first()).toBeVisible({ timeout: 45000 });
        } else {
          await expect(page.getByRole('button', { name: 'Export retained work', exact: true }).first()).toBeVisible({
            timeout: 45000,
          });
        }
        assert.deepEqual(await work(page), saved);
        assert.equal(requests.length, beforeRequests);
        record(
          profile,
          kind,
          variant === 'current' && kind === 'terminal'
            ? 'current App loads normally with known terminal history and preserves it without replay'
            : variant + ' cold App startup holds future work without dispatching or rewriting it'
        );
        if (variant === 'current' && kind === 'terminal') {
          await page.goto(f.logical_site + '/settings?tab=offline');
          await expect(page.getByRole('button', { name: 'Export retained work', exact: true }).first()).toBeVisible({
            timeout: 45000,
          });
        }
        await exportWork(variant);
        await page.goto(f.logical_site + '/settings?tab=offline');
        await expect(page.getByRole('button', { name: 'Export retained work', exact: true }).first()).toBeVisible({
          timeout: 45000,
        });
        const clear = page.getByRole('button', { name: 'Clear cache', exact: true });
        if ((await clear.count()) && (await clear.first().isEnabled())) {
          await clear.first().click();
          if ((await clear.count()) > 1) await clear.last().click();
        }
        assert.deepEqual(await work(page), saved);
        assert.equal(requests.length, beforeRequests);
        record(profile, kind, variant + ' cache controls preserve original bytes and terminal history');
      }
      await warm.close();
      const earlier = token;
      await api('get_family_complete_planner_view_v6', { p_trip_id: cfg.trip_id });
      await page.evaluate(async () => {
        const r = await fetch('/api/auth/logout', { method: 'POST' });
        if (!r.ok) throw Error('Actual product sign-out failed');
      });
      await expect.poll(() => logoutCount).toBe(1);
      assert.deepEqual(await work(page), saved);
      const revoked = await context.request.post(f.api + '/rest/v1/rpc/get_family_complete_planner_view_v6', {
        headers: { apikey: f.gateway, Authorization: 'Bearer ' + earlier },
        data: { p_trip_id: cfg.trip_id },
      });
      assert.equal(revoked.status(), 403);
      record(
        profile,
        kind,
        'old product global sign-out actually revokes its previously valid token and preserves retained work'
      );
      variants.set(page, 'current');
      await login();
      await go();
      await expect(
        page.getByRole('button', { name: kind === 'terminal' ? 'Plan' : 'Export retained work', exact: true }).first()
      ).toBeVisible({ timeout: 45000 });
      assert.deepEqual(await work(page), saved);
      assert.equal(requests.length, beforeRequests);
      assert.equal(await graph(), beforeGraph);
      record(profile, kind, 'successor MFA returns to the same source-owned originals with no Trip graph changes');
      await context.close();
    }
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
  assert.deepEqual(requests, []);
  const after = createHash('sha256');
  for (const file of files) {
    after.update(file + '\0');
    after.update(await readFile(path.join(root, file)));
  }
  assert.equal(after.digest('hex'), sourceSha);
  assert.deepEqual((await production210(f.prior_artifact, f.logical_api)).proof, prior.proof);
  await writeFile(
    path.join(output, 'browser-proof.json'),
    JSON.stringify(
      {
        format: 'family-booking-lifecycle-compatibility-proof.v1',
        passed: checks.length,
        failed: 0,
        skipped: 0,
        checks,
        exports,
        older_artifact: prior.proof,
        application_inputs_sha256: sourceSha,
        fixtureSources,
        actual_App_bootstrap: true,
        actual_source_owned_IndexedDB: true,
        actual_Auth_TOTP_PostgREST: true,
        synthetic_compatibility_originals: true,
        new_Trash_UI_qualified_here: false,
        service_worker: false,
        normal_lifecycle_admission: false,
        hosted_calls: false,
        providerRefusals: [...new Set(providerRefusals)],
      },
      null,
      2
    ) + '\n'
  );
} catch (error) {
  await writeFile(
    path.join(output, 'browser-failure-private.json'),
    JSON.stringify({ message: error.message, stack: error.stack, checks, errors, outside, requests }, null, 2)
  );
  if (browser)
    for (const [c, context] of browser.contexts().entries())
      for (const [p, page] of context.pages().entries()) {
        await writeFile(path.join(output, `failure-${c}-${p}.html`), await page.content()).catch(() => {});
        await page.screenshot({ path: path.join(output, `failure-${c}-${p}.png`) }).catch(() => {});
      }
  throw error;
} finally {
  await browser?.close();
}

// Ordinary index/main/App and generated workers; real owned Auth/TOTP/REST only.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createHash, createHmac } from 'node:crypto';
import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { releaseArtifact } from '../booking-app/releaseArtifact.mjs';
import { production210 } from '../booking-compatibility/production210.mjs';
import { production233 } from '../booking-compatibility/production233.mjs';
import { decodeFixtureGraph } from '../booking-lifecycle-compatibility/seed.mjs';
import { primaryProxy } from '../planner-worker/primaryProxy.mjs';
import { buildNative, inputs, inventory } from './build.mjs';

const root = fileURLToPath(new URL('../../../..', import.meta.url)),
  input = process.argv[2];
assert.match(
  input ?? '',
  /^\/private\/tmp\/family-planner-worker-lifecycle-native-app-[^/]+\/browser-fixture-private\.json$/
);
assert.equal(await realpath(input), input);
assert.equal((await stat(input)).mode & 0o077, 0);
const f = JSON.parse(await readFile(input, 'utf8')),
  output = path.dirname(input);
assert.equal(f.format, 'family-planner-worker-lifecycle-native-app-input.v1');
assert.equal(f.schema, 233);
assert.match(f.api, /^http:\/\/127\.0\.0\.1:59[89][0-9][0-9]$/);
assert.match(f.control, /^http:\/\/127\.0\.0\.1:[0-9]+$/);
const hash = (v) => createHash('sha256').update(v).digest('hex');
assert.ok([undefined, 210, 233].includes(f.prior_version));
const prior = await (f.prior_version === 233 ? production233 : production210)(f.prior_artifact, f.logical_api);
let built;
if (f.candidate_root) {
  assert.equal(f.release_mode, 'production-release');
  const sha = await inputs(root);
  const profile = 'primary-complete-booking-lifecycle-production-v1';
  const frozen = await releaseArtifact(f.candidate_root, sha, prior.publicKey, f.logical_api, profile);
  built = {
    dist: frozen.dist,
    sourceSha: sha,
    manifest: await inventory(frozen.dist),
    build: JSON.parse(await readFile(path.join(frozen.dist, 'family-build.json'), 'utf8')),
    writerProfile: profile,
    sourceCommit: frozen.proof.source_commit,
    releaseId: frozen.proof.release_id,
  };
} else built = await buildNative(root, output, f, prior.publicKey, f.release_mode ?? 'candidate');
const productionRelease = f.release_mode === 'production-release';
const priorBuild = JSON.parse(await readFile(path.join(prior.directory, 'family-build.json'), 'utf8'));
const require = createRequire(path.join(root, 'client/package.json')),
  { chromium, expect: baseExpect } = require('@playwright/test');
const expect = baseExpect.configure({ timeout: 30000 });
const cases = [],
  errors = [],
  requests = [],
  tokens = new Map(),
  exports = [];
let proxy, browser;
const record = (profile, label) => {
  assert.ok(!cases.some((x) => x.profile === profile && x.label === label));
  cases.push({ profile, label, passed: true });
  process.stdout.write(profile + ': ' + label + '\n');
};
const code = (secret) => {
  let bits = '';
  for (const c of secret.toUpperCase().replace(/=+$/, ''))
    bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((v) => parseInt(v, 2))),
    time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', key).update(time).digest(),
    o = h.at(-1) & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0');
};
async function work(p) {
  return p.evaluate(async () => {
    const result = [];
    for (const { name } of await indexedDB.databases()) {
      if (!name?.startsWith('trek-offline-f1-')) continue;
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      try {
        const get = (table, key) =>
          new Promise((resolve, reject) => {
            const r =
              key === undefined
                ? db.transaction(table).objectStore(table).getAll()
                : db.transaction(table).objectStore(table).get(key);
            r.onsuccess = () => resolve(r.result);
            r.onerror = () => reject(r.error);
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
const rows = async (p) =>
  (await work(p)).flatMap((x) => x.rows).filter((r) => /\/family\/booking-lifecycle\/(commands|reviews)$/.test(r.url));
async function facts(profile, kind) {
  const r = await fetch(f.control + '/facts', {
    method: 'POST',
    redirect: 'error',
    headers: { Authorization: 'Bearer ' + f.control_token, 'content-type': 'application/json' },
    body: JSON.stringify({ profile, kind }),
  });
  assert.equal(r.status, 200);
  return r.json();
}
async function rpc(name, body, role) {
  const token = tokens.get(role);
  assert.ok(token);
  const r = await fetch(f.api + '/rest/v1/rpc/' + name, {
    method: 'POST',
    redirect: 'error',
    headers: { apikey: f.anon_key, Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: r.status, data: await r.json() };
}
async function context(profile, role, which = 'native') {
  proxy.setPhase(profile, role);
  proxy.switchDirectory(which === 'native' ? built.dist : prior.directory);
  const c = await browser.newContext({
    serviceWorkers: 'allow',
    viewport: profile === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 1050 },
    isMobile: profile === 'phone',
    hasTouch: profile === 'phone',
    locale: 'en-US',
  });
  c.setDefaultTimeout(30000);
  c.setDefaultNavigationTimeout(45000);
  c.on('request', (r) => {
    const u = new URL(r.url());
    requests.push({ profile, role, path: u.pathname, method: r.method(), worker: !!r.serviceWorker() });
    if (u.origin !== f.logical_api) return;
    const token = r.headers().authorization?.replace(/^Bearer /, '');
    try {
      const v = JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
      if (v.role === 'authenticated' && v.aal === 'aal2' && v.sub === f.actors[role].id) tokens.set(role, token);
    } catch {
      /* Public-key and AAL1 requests are not authority. */
    }
  });
  const p = await c.newPage();
  p.on('pageerror', (e) => errors.push({ profile, role, message: e.message }));
  await p.goto(f.logical_site + '/login');
  await p.locator('input[type=email]').fill(f.actors[role].email);
  await p.locator('input[type=password]').fill(f.actors[role].password);
  await p.getByRole('button', { name: 'Sign In', exact: true }).click();
  const factor = p.locator('input[autocomplete=one-time-code]');
  await expect(factor).toBeVisible({ timeout: 30000 });
  await factor.fill(code(f.actors[role].secret));
  await p.locator('button[type=submit]').click();
  await expect(factor).toHaveCount(0, { timeout: 30000 });
  return { c, p, role };
}
async function trip(p, profile, kind) {
  await p.goto(f.logical_site + '/trips/' + f.configs[profile][kind].trip_id);
  await expect(p.getByRole('button', { name: 'Plan', exact: true }).first()).toBeVisible({ timeout: 30000 });
  await p.getByRole('button', { name: 'Bookings', exact: true }).first().click();
  await expect(p.getByRole('button', { name: 'Booking Trash & review', exact: true })).toBeVisible({ timeout: 30000 });
}
const modal = (p) => p.getByRole('dialog', { name: 'Booking Trash and Family review', exact: true });
const button = (p, name) => modal(p).getByRole('button', { name, exact: true });
async function open(p) {
  await p.getByRole('button', { name: 'Booking Trash & review', exact: true }).click();
  await expect(modal(p)).toBeVisible();
  await expect(button(p, 'Refresh booking Trash')).toBeEnabled({ timeout: 30000 });
}
async function close(p) {
  await button(p, 'Close').click();
  await expect(modal(p)).toHaveCount(0);
}
async function change(p, action = 'trash') {
  await open(p);
  await button(
    p,
    action === 'trash' ? 'Move Preserved lifecycle booking to Trash…' : 'Restore Preserved lifecycle booking'
  ).click();
  await expect(modal(p).locator('section[aria-label="Confirm booking lifecycle action"]')).toBeVisible({
    timeout: 30000,
  });
}
async function settled(p, message = 'The original booking decision is confirmed.') {
  await expect(
    modal(p).locator(
      'section[aria-label="Confirm booking lifecycle action"],section[aria-label="Review booking lifecycle proposal"]'
    )
  ).toHaveCount(0, { timeout: 30000 });
  await expect(modal(p).getByText(message, { exact: true })).toBeVisible({ timeout: 30000 });
  await expect.poll(async () => (await rows(p)).length, { timeout: 30000 }).toBe(0);
}
async function cold(p) {
  await p.reload();
  await expect(p.getByRole('button', { name: 'Check retained booking save', exact: true })).toBeVisible({
    timeout: 30000,
  });
}
async function recovered(p) {
  await p.getByRole('button', { name: 'Check retained booking save', exact: true }).click();
  await expect.poll(async () => (await rows(p)).length, { timeout: 30000 }).toBe(0);
  await expect(p.getByRole('button', { name: 'Plan', exact: true }).first()).toBeVisible({ timeout: 30000 });
}
const saveCount = () =>
  proxy.events.filter((e) => e.method === 'POST' && e.path === '/rest/v1/rpc/save_family_booking_lifecycle_v2').length;
async function propose(p, profile, kind) {
  await trip(p, profile, kind);
  await change(p);
  await expect(button(p, 'Move to booking Trash')).toHaveCount(0);
  await button(p, 'Propose moving to Trash').click();
  await settled(p, 'Submitted for Family review. The published booking stays unchanged until approval.');
}
async function review(p, profile, kind, accept, note) {
  await trip(p, profile, kind);
  await open(p);
  await button(p, 'Review Trash proposal').click();
  await modal(p).getByRole('textbox', { name: 'Family review note', exact: true }).fill(note);
  await button(p, accept ? 'Approve moving to Trash' : 'Reject proposal').click();
  await settled(p, accept ? 'The Family booking proposal was approved.' : 'The booking proposal was rejected.');
}
// Observe actual worker/controller/cache state; no registration or private DB injection.
async function shell(p, build) {
  await expect
    .poll(
      () =>
        p
          .evaluate(async (entry) => {
            const r = await navigator.serviceWorker.getRegistration(),
              c = navigator.serviceWorker.controller;
            if (!c || r?.active !== c || c.state !== 'activated' || r.installing || r.waiting) return false;
            if (
              ![...document.querySelectorAll('script[type=module][src]')].some((x) => new URL(x.src).pathname === entry)
            )
              return false;
            for (const name of await caches.keys()) {
              const cache = await caches.open(name);
              for (const key of await cache.keys())
                if (
                  new URL(key.url).pathname === '/index.html' &&
                  (await (await cache.match(key)).text()).includes(entry)
                )
                  return true;
            }
            return false;
          }, build.entry.path)
          .catch((e) => {
            if (/Execution context was destroyed|Cannot find context/.test(e.message)) return false;
            throw e;
          }),
      { timeout: 120000 }
    )
    .toBe(true);
}
async function notice(p) {
  await p.evaluate(() => {
    globalThis.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(p.getByRole('button', { name: 'Reload page', exact: true })).toBeVisible({ timeout: 45000 });
  await p.getByRole('button', { name: 'Reload page', exact: true }).click();
}
const allWrites = () =>
  proxy.events.filter(
    (e) =>
      e.method === 'POST' && /^\/rest\/v1\/rpc\/(save|change|create|review|convert|restore|delete)_family_/.test(e.path)
  ).length;
async function actualExport(p, saved, profile, kind) {
  const pending = p.waitForEvent('download');
  await p.getByRole('button', { name: 'Export retained work', exact: true }).first().click();
  const download = await pending,
    file = path.join(output, `${profile}-${kind}-old-export-private.json`);
  await download.saveAs(file);
  const body = await readFile(file),
    v = JSON.parse(body);
  assert.equal(saved.length, 1);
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
  exports.push({ profile, kind, variant: 'prior', format: v.format, sha256: hash(body) });
}
async function workerCycle(p, c, saved, profile, kind) {
  const graph = (await facts(profile, kind)).graph,
    sent = allWrites();
  const same = async () => {
    assert.deepEqual(await work(p), saved);
    assert.equal(allWrites(), sent);
    assert.equal((await facts(profile, kind)).graph, graph);
  };
  await shell(p, built.build);
  await same();
  record(profile, kind + ': actual release worker controls current shell with the real retained original');
  proxy.setPhase(profile, kind + '-failed-rollback');
  proxy.switchDirectory(prior.directory);
  proxy.failPrecache(priorBuild.entry.path);
  const failures = proxy.faults.length;
  await notice(p);
  await expect.poll(() => proxy.faults.length, { timeout: 45000 }).toBeGreaterThan(failures);
  await shell(p, built.build);
  await same();
  record(profile, kind + ': failed old-worker installation preserves usable current shell and exact original');
  proxy.failPrecache(null);
  proxy.setPhase(profile, kind + '-rollback');
  await p.reload();
  await shell(p, priorBuild);
  await expect(p.getByRole('button', { name: 'Export retained work', exact: true }).first()).toBeVisible();
  await same();
  record(profile, kind + ': actual old-worker takeover preserves the same private database without replay');
  await actualExport(p, saved, profile, kind);
  await same();
  record(profile, kind + ': actual old product export preserves exact UI command review journal and owner');
  proxy.setPhase(profile, kind + '-offline');
  proxy.setOffline(true);
  await c.setOffline(true);
  const response = await p.reload();
  assert.equal(response.fromServiceWorker(), true);
  await same();
  record(profile, kind + ': real offline deep link is worker-served with exact original retained');
  proxy.setPhase(profile, kind + '-upgrade');
  proxy.switchDirectory(built.dist);
  proxy.setOffline(false);
  await c.setOffline(false);
  await p.reload();
  await shell(p, built.build);
  await expect(p.getByRole('button', { name: 'Check retained booking save', exact: true })).toBeVisible();
  await same();
  record(profile, kind + ': current-worker takeover restores recovery without resending either action');
  const cache = await p.evaluate(async () => {
    const result = [];
    for (const name of await caches.keys())
      for (const r of await (await caches.open(name)).keys())
        result.push({
          origin: new URL(r.url).origin,
          path: new URL(r.url).pathname,
          authorized: r.headers.has('authorization'),
        });
    return result;
  });
  assert.ok(cache.length);
  assert.ok(
    cache.every((x) => x.origin === f.logical_site && !x.authorized && !/^\/(api|auth|rest|storage)\//.test(x.path))
  );
  record(profile, kind + ': shared Cache Storage contains only public assets after both takeovers');
}
try {
  proxy = await primaryProxy({
    site: f.logical_site,
    api: f.logical_api,
    localApi: f.api,
    publicKey: prior.publicKey,
    gatewayKey: f.anon_key,
    directory: built.dist,
    directories: [prior.directory, built.dist],
    stage: output,
  });
  browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    proxy: { server: proxy.url, bypass: '<-loopback>' },
    args: ['--ignore-certificate-errors'],
  });
  for (const profile of ['desktop', 'phone']) {
    const owner = await context(profile, 'owner'),
      p = owner.p;
    await trip(p, profile, 'main');
    assert.ok(
      requests.some((x) => x.profile === profile && x.path === '/rest/v1/rpc/get_family_complete_planner_view_v8')
    );
    record(profile, 'ordinary App signs in with real MFA and selects the native v8 cohort and visible lifecycle entry');
    const before = await facts(profile, 'main'),
      saves = saveCount();
    await change(p);
    await expect(
      modal(p).getByText('1 expense · 0 linked files · 1 traveler link kept', { exact: true })
    ).toBeVisible();
    assert.equal(saveCount(), saves);
    record(profile, 'actual ordinary-app lifecycle confirmation retains companions and sends no early command');
    await button(p, 'Move to booking Trash').click();
    await settled(p);
    let state = await facts(profile, 'main');
    assert.equal(state.revision, 1);
    assert.equal(state.trashed, true);
    assert.equal(state.booking_id, before.booking_id);
    await expect(
      modal(p)
        .getByText(/Kept expense: Preserved browser bill/)
        .first()
    ).toBeVisible();
    await expect(
      modal(p)
        .locator('section[aria-label="Trashed bookings"]')
        .getByText('Preserved lifecycle booking', { exact: true })
    ).toBeVisible();
    record(
      profile,
      'Direct UI Trash commits once and authoritative native read retains same booking cost and traveler'
    );
    const box = await modal(p).boundingBox();
    assert.ok(box.x >= 0 && box.width <= p.viewportSize().width);
    record(profile, 'actual painted lifecycle dialog fits the desktop or touch-phone viewport');
    // A separate old-worker context receives the exact old artifact and real protected API.
    const graph = state.graph,
      oldSaves = saveCount(),
      old = await context(profile, 'owner', 'prior');
    await old.p.goto(f.logical_site + '/trips/' + f.configs[profile].main.trip_id);
    await expect(old.p.getByRole('button', { name: /^(Retry|Try again)$/, exact: true }).first()).toBeVisible({
      timeout: 30000,
    });
    await expect(old.p.getByText('Preserved lifecycle booking', { exact: true })).toHaveCount(0);
    assert.equal((await facts(profile, 'main')).graph, graph);
    assert.equal(saveCount(), oldSaves);
    record(
      profile,
      'exact old App/worker refuses published Trash under the native backend without stale resurrection or mutation'
    );
    await old.c.close();
    proxy.switchDirectory(built.dist);
    await button(p, 'Restore Preserved lifecycle booking').click();
    await button(p, 'Restore booking').click();
    await settled(p);
    state = await facts(profile, 'main');
    assert.equal(state.revision, 2);
    assert.equal(state.trashed, false);
    assert.equal(state.booking_id, before.booking_id);
    await close(p);
    record(profile, 'same-ID UI restore recovers active publication while preserving the original linked cost');
    await change(p);
    const offlineGraph = (await facts(profile, 'main')).graph,
      offlineSaves = saveCount();
    await owner.c.setOffline(true);
    await expect(button(p, 'Move to booking Trash')).toBeDisabled({ timeout: 30000 });
    assert.equal(saveCount(), offlineSaves);
    await owner.c.setOffline(false);
    await expect(button(p, 'Move to booking Trash')).toBeEnabled({ timeout: 30000 });
    assert.equal((await facts(profile, 'main')).graph, offlineGraph);
    await close(p);
    record(profile, 'real offline and reconnect fence disables UI dispatch without replaying a booking action');

    await trip(p, profile, 'lost');
    await change(p);
    const lostSaves = saveCount();
    proxy.apiFault('/rest/v1/rpc/save_family_booking_lifecycle_v2', 'committed-reply-dropped');
    await button(p, 'Move to booking Trash').click();
    await expect(modal(p).getByRole('alert')).toBeVisible({ timeout: 30000 });
    const original = await work(p);
    assert.equal((await rows(p)).length, 1);
    assert.equal((await facts(profile, 'lost')).revision, 1);
    record(profile, 'actual UI-created original survives a committed server save with its reply withheld');
    await cold(p);
    assert.deepEqual(await work(p), original);
    assert.equal(saveCount(), lostSaves + 1);
    record(
      profile,
      'ordinary cold startup finds the exact source-owned original and journal without automatic resubmission'
    );
    if (productionRelease) await workerCycle(p, owner.c, original, profile, 'lost');
    const committedGraph = (await facts(profile, 'lost')).graph;
    await recovered(p);
    assert.equal(saveCount(), lostSaves + 1);
    assert.equal((await facts(profile, 'lost')).graph, committedGraph);
    record(
      profile,
      'actual product recovery inspects the committed receipt and reloads native state without duplicate save'
    );

    await trip(p, profile, 'cancel');
    await change(p);
    proxy.apiFault('/rest/v1/rpc/save_family_booking_lifecycle_v2', 'blocked-before-dispatch');
    await button(p, 'Move to booking Trash').click();
    await expect(modal(p).getByRole('alert')).toBeVisible({ timeout: 30000 });
    const abandoned = await work(p);
    assert.equal((await facts(profile, 'cancel')).revision, 0);
    await cold(p);
    assert.deepEqual(await work(p), abandoned);
    record(
      profile,
      'cold unknown-attempt recovery preserves the real UI original after a request never reached the server'
    );
    await p.getByRole('button', { name: 'Check retained booking save', exact: true }).click();
    await expect(p.getByText(/original save is still unresolved/)).toBeVisible({ timeout: 30000 });
    assert.equal((await rows(p)).length, 1);
    const unknownGraph = (await facts(profile, 'cancel')).graph;
    await p.getByRole('button', { name: 'Cancel original booking save…', exact: true }).click();
    assert.equal((await facts(profile, 'cancel')).graph, unknownGraph);
    record(profile, 'unknown original inspection and cancellation confirmation do not execute the abandoned action');
    await p.getByRole('button', { name: 'Confirm cancellation', exact: true }).click();
    await expect.poll(async () => (await rows(p)).length, { timeout: 30000 }).toBe(0);
    state = await facts(profile, 'cancel');
    assert.equal(state.revision, 0);
    assert.equal(state.trashed, false);
    assert.ok(state.intents.some((x) => x.status === 'cancelled'));
    record(
      profile,
      'explicit cold cancellation records the same original terminally without changing the active booking'
    );

    const child = await context(profile, 'proposer'),
      reviewer = await context(profile, 'reviewer');
    await propose(child.p, profile, 'proposal');
    state = await facts(profile, 'proposal');
    assert.equal(state.revision, 0);
    assert.equal(state.trashed, false);
    assert.ok(state.intents.some((x) => x.status === 'proposed'));
    record(profile, 'real Child UI offers Propose and leaves the published booking active pending Family review');
    await close(child.p);
    const note = 'Reviewed together.\nKeep café and the exact Family note.';
    if (productionRelease) {
      await trip(reviewer.p, profile, 'proposal');
      await open(reviewer.p);
      await button(reviewer.p, 'Review Trash proposal').click();
      await modal(reviewer.p).getByRole('textbox', { name: 'Family review note', exact: true }).fill(note);
      const sent = allWrites();
      proxy.apiFault('/rest/v1/rpc/review_family_booking_lifecycle_v2', 'committed-reply-dropped');
      await button(reviewer.p, 'Approve moving to Trash').click();
      await expect(modal(reviewer.p).getByRole('alert')).toBeVisible();
      const retainedReview = await work(reviewer.p);
      assert.equal((await rows(reviewer.p)).length, 1);
      assert.ok(
        (await facts(profile, 'proposal')).intents.some((x) => x.kind === 'review' && x.note_sha256 === hash(note))
      );
      await cold(reviewer.p);
      assert.deepEqual(await work(reviewer.p), retainedReview);
      record(profile, 'actual UI review and exact multiline note survive lost committed reply and cold startup');
      await workerCycle(reviewer.p, reviewer.c, retainedReview, profile, 'proposal');
      await recovered(reviewer.p);
      assert.equal(allWrites(), sent + 1);
      record(profile, 'actual review receipt recovery settles original without another review or changed note');
      await open(reviewer.p);
    } else await review(reviewer.p, profile, 'proposal', true, note);
    state = await facts(profile, 'proposal');
    assert.equal(state.revision, 1);
    assert.equal(state.trashed, true);
    assert.deepEqual(state.resolutions, ['approved']);
    assert.ok(state.intents.some((x) => x.kind === 'review' && x.note_sha256 === hash(note)));
    record(
      profile,
      'different real Parent approves the original proposal and preserves the exact multiline review note'
    );
    await close(reviewer.p);
    await propose(child.p, profile, 'reject');
    await close(child.p);
    await review(reviewer.p, profile, 'reject', false, 'Keep this booking for discussion.');
    state = await facts(profile, 'reject');
    assert.equal(state.revision, 0);
    assert.equal(state.trashed, false);
    assert.deepEqual(state.resolutions, ['rejected']);
    record(profile, 'distinct reviewer rejection settles the proposal while keeping the original booking active');
    await close(reviewer.p);
    await propose(child.p, profile, 'withdraw');
    await button(child.p, 'Withdraw my proposal…').click();
    state = await facts(profile, 'withdraw');
    assert.deepEqual(state.resolutions, []);
    record(profile, 'author withdrawal is available from the actually retained proposal and requires confirmation');
    await button(child.p, 'Confirm proposal withdrawal').click();
    await settled(child.p, 'The original attempt is cancelled. A change already completed stays completed.');
    state = await facts(profile, 'withdraw');
    assert.deepEqual(state.resolutions, ['withdrawn']);
    assert.equal(state.revision, 0);
    record(profile, 'actual author withdraws the exact pending proposal without deleting or moving its booking');
    await close(child.p);
    for (const actor of [owner, child, reviewer]) {
      const token = tokens.get(actor.role),
        tripId = f.configs[profile].main.trip_id;
      assert.equal((await rpc('get_family_complete_planner_view_v8', { p_trip_id: tripId }, actor.role)).status, 200);
      const retained = await work(actor.p);
      tokens.set(actor.role, token);
      await actor.p.evaluate(async () => {
        const r = await fetch('/api/auth/logout', { method: 'POST' });
        if (!r.ok) throw Error('Actual logout refused');
      });
      tokens.set(actor.role, token);
      assert.equal((await rpc('get_family_complete_planner_view_v8', { p_trip_id: tripId }, actor.role)).status, 403);
      assert.deepEqual(await work(actor.p), retained);
      await actor.p.reload();
      await expect(actor.p.locator('input[type=email]')).toBeVisible({ timeout: 30000 });
      await expect(actor.p.getByText('Preserved lifecycle booking', { exact: true })).toHaveCount(0);
      record(
        profile,
        'actual ' +
          actor.role +
          ' global sign-out revokes its live token retains exact private originals and hides booking on cold boot'
      );
      await actor.c.close();
    }
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(proxy.errors, []);
  assert.equal(await inputs(root), built.sourceSha);
  assert.deepEqual(await inventory(built.dist), built.manifest);
  assert.ok(requests.some((x) => x.worker));
  assert.ok(requests.some((x) => x.path === '/rest/v1/rpc/review_family_booking_lifecycle_v2'));
  await writeFile(
    path.join(output, 'browser-proof.json'),
    JSON.stringify(
      {
        format: 'family-booking-lifecycle-native-App-proof.v1',
        passed: cases.length,
        failed: 0,
        skipped: 0,
        cases,
        actual_App: true,
        actual_generated_workers: true,
        actual_GoTrue_TOTP_PostgREST: true,
        synthetic_originals_seeded: false,
        App_inputs_sha256: built.sourceSha,
        candidate_manifest_sha256: hash(JSON.stringify(built.manifest) + '\n'),
        candidate_files: Object.keys(built.manifest).length,
        candidate_entry: built.build.entry,
        writer_profile: built.writerProfile,
        source_commit: built.sourceCommit,
        release_id: built.releaseId,
        production_profile: productionRelease,
        prior_artifact: prior.proof,
        artifact_rebuilt: !f.candidate_root,
        full_release_admission: false,
        exports,
        controlled_faults: proxy.faults,
        production_admission: false,
        hosted_calls: false,
      },
      null,
      2
    ) + '\n'
  );
} catch (error) {
  await writeFile(
    path.join(output, 'browser-failure-private.json'),
    JSON.stringify(
      {
        message: error.message,
        stack: error.stack,
        cases,
        errors,
        proxy_errors: proxy?.errors,
        faults: proxy?.faults,
        events: proxy?.events.slice(-25),
        lifecycle_requests: proxy?.events
          .filter((e) => /booking_lifecycle_v2$/.test(e.path ?? ''))
          .map((e) => ({
            path: e.path,
            method: e.method,
            status: e.status,
            fault: e.fault,
            startSequence: e.startSequence,
            endSequence: e.endSequence,
          })),
      },
      null,
      2
    ) + '\n'
  );
  if (browser)
    for (const [ci, c] of browser.contexts().entries())
      for (const [pi, p] of c.pages().entries()) {
        await writeFile(path.join(output, `failure-${ci}-${pi}.html`), await p.content()).catch(() => {});
        await p.screenshot({ path: path.join(output, `failure-${ci}-${pi}.png`) }).catch(() => {});
      }
  throw error;
} finally {
  await browser?.close();
  await proxy?.close();
  await writeFile(
    path.join(output, 'proxy-closeout.json'),
    JSON.stringify({ closed: true, ephemeral_TLS_removed: true, system_trust_changed: false }) + '\n'
  );
}

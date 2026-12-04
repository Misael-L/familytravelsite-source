// Compiled complete document protocol harness and product recovery -> real SDK -> owned local services.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../../../..', import.meta.url)),
  client = path.join(root, 'client');
const input = process.argv[2];
assert.match(input ?? '', /^\/private\/tmp\/family-booking-lifecycle-browser-[^/]+\/browser-fixture-private\.json$/);
assert.equal(await realpath(input), input);
const info = await stat(input);
assert.equal(info.uid, process.getuid());
assert.equal(info.mode & 0o077, 0);
const f = JSON.parse(await readFile(input, 'utf8')),
  output = path.dirname(input);
assert.equal(f.format, 'family-booking-lifecycle-browser-input.v1');
assert.equal(f.schema, 233);
assert.match(f.control, /^http:\/\/127\.0\.0\.1:[0-9]+$/);
assert.match(f.control_token, /^[a-f0-9-]{36}$/);
assert.match(f.nonce, /^[a-f0-9]{32}$/);
assert.match(f.api, /^http:\/\/127\.0\.0\.1:59[89][0-9][0-9]$/);
assert.ok(Number(new URL(f.api).port) >= 59840 && Number(new URL(f.api).port) <= 59950);
const require = createRequire(path.join(client, 'package.json'));
const { build, preview } = await import(require.resolve('vite'));
const react = (await import(require.resolve('@vitejs/plugin-react'))).default;
const { chromium, expect } = require('@playwright/test');
const { rtlTextAlias, plyrSpriteAlias } = await import(path.join(client, 'rtlTextAlias.js'));
const hash = (v) => createHash('sha256').update(v).digest('hex');
const sources = {};
for (const name of [
  'client/tests/browser/booking-lifecycle/fixture.tsx',
  'client/tests/browser/booking-lifecycle/index.html',
  'client/tests/browser/booking-lifecycle/run.mjs',
  'supabase/tests/booking_lifecycle_browser.py',
  'supabase/tests/booking_creation_http.py',
  'supabase/tests/booking_creation_http_fixture.py',
])
  sources[name] = hash(await readFile(path.join(root, name)));
const files = execFileSync(
  'git',
  [
    'ls-files',
    '--cached',
    '--others',
    '--exclude-standard',
    '-z',
    'client/src',
    'client/public',
    'client/*.json',
    'client/*.js',
    'family-backend/src',
    'shared/src',
    'family-shared/src',
    'package-lock.json',
  ],
  { cwd: root }
)
  .toString()
  .split('\0')
  .filter(Boolean);
const digest = createHash('sha256');
for (const file of files) {
  digest.update(file + '\0');
  digest.update(await readFile(path.join(root, file)));
}
const applicationInputsSha256 = digest.digest('hex');
const dist = path.join(output, 'fixture-dist');
await writeFile(
  path.join(output, '.env.production'),
  'VITE_DATA_PLANE=supabase\nVITE_SUPABASE_URL=' + f.api + '\nVITE_SUPABASE_ANON_KEY=' + f.anon_key + '\n',
  { mode: 0o600 }
);
process.chdir(client);
await build({
  configFile: false,
  root: client,
  envDir: output,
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
    'import.meta.env.VITE_DATA_PLANE': JSON.stringify('supabase'),
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(f.api),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(f.anon_key),
  },
  build: {
    outDir: dist,
    emptyOutDir: false,
    rolldownOptions: { input: path.join(client, 'tests/browser/booking-lifecycle/index.html') },
  },
});
const server = await preview({
  configFile: false,
  root: client,
  envDir: output,
  build: { outDir: dist },
  preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false },
});
const site = 'http://127.0.0.1:' + server.httpServer.address().port;

const cases = [],
  errors = [],
  outside = [],
  faults = [],
  counters = [];
let browser;
const record = (profile, label) => {
  assert.ok(!cases.some((c) => c.profile === profile && c.label === label));
  cases.push({ profile, label, passed: true });
  process.stdout.write(profile + ': ' + label + '\n');
};
const code = (secret) => {
  let bits = '';
  for (const c of secret.toUpperCase().replace(/=+$/, ''))
    bits += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0');
  const bytes = Buffer.from(bits.match(/.{8}/g).map((n) => parseInt(n, 2))),
    time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', bytes).update(time).digest(),
    offset = h.at(-1) & 15;
  return String((h.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
};
const invoke = (p, method, ...args) =>
  p.evaluate(async ({ method, args }) => globalThis.lifecycleBrowser[method](...args), { method, args });
const snap = (p) => invoke(p, 'snapshot');
const modal = (p) => p.getByRole('dialog', { name: 'Booking Trash and Family review', exact: true });
const button = (p, name) => modal(p).getByRole('button', { name, exact: true });
const fact = (p) => invoke(p, 'facts');
const state = (v, id) => v.lifecycle.find((x) => x.reservation_id === id);
async function policy(direct) {
  const r = await fetch(f.control + '/policy', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + f.control_token, 'content-type': 'application/json' },
    body: JSON.stringify({ direct }),
  });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
}
async function boot(p, profile, scenario, role = 'owner', signin = false) {
  await p.goto(site + '/tests/browser/booking-lifecycle/index.html');
  await p.waitForFunction(() => globalThis.lifecycleBrowser?.ready, undefined, { timeout: 45000 });
  const actor = f.actors[role],
    config = { ...f.configs[profile][scenario], user_id: actor.id, family_id: actor.family, person_id: actor.person };
  await invoke(
    p,
    'boot',
    config,
    signin
      ? { email: actor.email, password: actor.password, factor: actor.factor, code: code(actor.secret) }
      : undefined
  );
  await expect(p.getByRole('heading', { name: 'Booking lifecycle browser candidate', exact: true })).toBeVisible({
    timeout: 30000,
  });
}
async function open(p, remove = false) {
  await p.getByRole('button', { name: remove ? 'Remove booking' : 'Booking Trash & review', exact: true }).click();
  await expect(modal(p)).toBeVisible();
  await expect(modal(p).locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 30000 });
}
async function change(p, action = 'trash', publication = 'direct', remove = false) {
  await open(p, remove);
  if (!remove)
    await button(
      p,
      action === 'trash' ? 'Move Preserved lifecycle booking to Trash…' : 'Restore Preserved lifecycle booking'
    ).click();
  await expect(
    button(
      p,
      publication === 'propose'
        ? 'Propose moving to Trash'
        : action === 'trash'
          ? 'Move to booking Trash'
          : 'Restore booking'
    )
  ).toBeVisible();
}
async function submit(p, label) {
  await button(p, label).click();
}
async function settled(p, message) {
  await expect(
    modal(p).locator(
      'section[aria-label="Confirm booking lifecycle action"],section[aria-label="Review booking lifecycle proposal"]'
    )
  ).toHaveCount(0, { timeout: 30000 });
  await expect(modal(p).getByText(message, { exact: true })).toBeVisible({ timeout: 30000 });
  await expect.poll(async () => (await snap(p)).rows.length, { timeout: 30000 }).toBe(0);
}
async function failed(p) {
  await expect(modal(p).getByRole('alert')).toBeVisible({ timeout: 30000 });
}
async function close(p) {
  await button(p, 'Close').click();
  await expect(modal(p)).toHaveCount(0);
}
async function cold(p, profile, scenario, role = 'owner') {
  await boot(p, profile, scenario, role);
  await expect(p.getByRole('button', { name: 'Check retained booking save', exact: true })).toBeVisible({
    timeout: 30000,
  });
}
async function checkCold(p) {
  await p.getByRole('button', { name: 'Check retained booking save', exact: true }).click();
  await expect.poll(async () => (await snap(p)).rows.length, { timeout: 30000 }).toBe(0);
  await expect(p.getByRole('button', { name: 'Booking Trash & review', exact: true })).toBeVisible({ timeout: 30000 });
}
async function make(profile, role) {
  const context = await browser.newContext({
    viewport: profile === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 1050 },
    isMobile: profile === 'phone',
    hasTouch: profile === 'phone',
    serviceWorkers: 'block',
  });
  const c = { profile, role, failure: null, commands: [], saves: 0, reviews: 0, cancels: 0, reads: 0, dispatched: 0 };
  counters.push(c);
  await context.route('**/*', async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    if (![site, f.api].includes(u.origin)) {
      outside.push(u.origin);
      await route.abort('blockedbyclient');
      return;
    }
    if (u.origin === f.api && req.method() === 'POST') {
      const body = req.postDataJSON();
      let kind;
      if (u.pathname.endsWith('/save_family_booking_lifecycle_v1')) {
        kind = 'save';
        c.saves++;
        c.commands.push(body.p_command);
      }
      if (u.pathname.endsWith('/review_family_booking_lifecycle_v1')) {
        kind = 'review';
        c.reviews++;
        c.commands.push(body.p_command);
      }
      if (/\/get_family_booking_lifecycle_(?:review_)?outcome_v1$/.test(u.pathname)) {
        c.reads++;
        if (body.p_cancel) {
          kind = 'cancel';
          c.cancels++;
        }
      }
      if (u.pathname.endsWith('/get_family_complete_planner_view_v7')) kind = 'refresh';
      if (kind && c.failure === kind + '-block') {
        c.failure = null;
        faults.push({ profile, role, kind: kind + '-not-sent' });
        await route.abort('failed');
        return;
      }
      if (kind && c.failure === kind + '-drop') {
        c.failure = null;
        const r = await route.fetch();
        assert.equal(r.status(), 200);
        faults.push({ profile, role, kind: kind + '-reply-lost' });
        await route.abort('failed');
        return;
      }
      if (kind === 'save' || kind === 'review') c.dispatched++;
    }
    await route.continue();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push({ profile, role, message: e.message }));
  return { context, page, c };
}
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  for (const profile of ['desktop', 'phone']) {
    const owner = await make(profile, 'owner'),
      child = await make(profile, 'proposer'),
      reviewer = await make(profile, 'reviewer');
    const p = owner.page,
      cp = child.page,
      rp = reviewer.page,
      c = owner.c;
    await boot(p, profile, 'main', 'owner', true);
    assert.ok((await snap(p)).locks);
    record(profile, 'real secure-context Web Locks and IndexedDB are available');
    const initial = await snap(p),
      id = f.configs[profile].main.booking_id;
    await change(p, 'trash', 'direct', true);
    await expect(
      modal(p).getByText('1 expense · 0 linked files · 1 traveler link kept', { exact: true })
    ).toBeVisible();
    assert.equal(c.saves, 0);
    record(profile, 'shared native removal opens explicit confirmation without physical deletion or early dispatch');
    await submit(p, 'Move to booking Trash');
    await settled(p, 'The original booking decision is confirmed.');
    let after = await snap(p);
    assert.equal(after.active.length, 0);
    assert.equal(after.retained.length, 1);
    assert.equal(c.saves, 1);
    assert.deepEqual(after.budget, initial.budget);
    record(profile, 'Direct Trash preserves bill amount currency and booking identity');
    await expect(modal(p).getByText(/Kept expense: Preserved browser bill/)).toBeVisible();
    assert.ok(state(await fact(p), id).trashed_at);
    record(profile, 'complete authoritative v7 publication retains the booking and expense presentation');
    await button(p, 'Restore Preserved lifecycle booking').click();
    await submit(p, 'Restore booking');
    await settled(p, 'The original booking decision is confirmed.');
    after = await snap(p);
    assert.equal(after.active.length, 1);
    assert.equal(after.active[0].id, initial.active[0].id);
    assert.deepEqual(after.budget, initial.budget);
    assert.equal(state(await fact(p), id).revision, 2);
    record(profile, 'same-ID restore preserves original bill travelers and generation sequence');
    await close(p);
    // Real layout checks use painted boxes at both viewport sizes.
    await open(p);
    const box = await modal(p).boundingBox();
    assert.ok(box.width <= p.viewportSize().width && box.x >= 0);
    await close(p);
    record(profile, 'painted desktop or phone dialog fits the viewport');

    await boot(p, profile, 'offline');
    await change(p);
    const noRows = (await snap(p)).rows;
    await invoke(p, 'offline', true);
    await expect(button(p, 'Move to booking Trash')).toBeDisabled();
    assert.deepEqual((await snap(p)).rows, noRows);
    record(profile, 'offline controls refuse new retained work');
    await invoke(p, 'offline', false);
    await close(p);

    await boot(p, profile, 'lost');
    await change(p);
    const saves = c.saves;
    c.failure = 'save-drop';
    await submit(p, 'Move to booking Trash');
    await failed(p);
    const lost = (await snap(p)).rows[0];
    assert.ok(lost);
    assert.equal((await snap(p)).active.length, 1);
    assert.ok(state(await fact(p), f.configs[profile].lost.booking_id).trashed_at);
    record(profile, 'actual committed reply loss retains exact original and shows no optimistic removal');
    await button(p, 'Retry original action').click();
    await settled(p, 'The original booking decision is confirmed.');
    assert.equal(c.saves, saves + 1);
    assert.deepEqual((await snap(p)).journal.find((e) => e.id === lost.id).row, lost);
    record(profile, 'retry after commit inspects durable receipt without a second mutation');
    await close(p);

    await boot(p, profile, 'retry');
    await change(p);
    c.failure = 'save-block';
    await submit(p, 'Move to booking Trash');
    await failed(p);
    const blocked = (await snap(p)).rows[0];
    assert.equal(state(await fact(p), f.configs[profile].retry.booking_id).revision, 0);
    record(profile, 'request loss before dispatch leaves server unchanged and original retained');
    await button(p, 'Retry original action').click();
    await settled(p, 'The original booking decision is confirmed.');
    assert.deepEqual(c.commands.at(-1), c.commands.at(-2));
    assert.deepEqual((await snap(p)).journal.find((e) => e.id === blocked.id).row, blocked);
    record(profile, 'explicit retry transmits byte-equivalent operation observation and publication');
    await close(p);

    await boot(p, profile, 'cancel');
    await change(p);
    c.failure = 'save-block';
    await submit(p, 'Move to booking Trash');
    await failed(p);
    const cancelled = (await snap(p)).rows[0];
    await button(p, 'Cancel original attempt…').click();
    await expect(modal(p).getByRole('group', { name: 'Confirm booking attempt cancellation' })).toBeVisible();
    assert.equal(c.cancels, 0);
    record(profile, 'cancellation requires its own confirmation');
    c.failure = 'cancel-drop';
    await button(p, 'Confirm attempt cancellation').click();
    await failed(p);
    assert.equal((await snap(p)).journal.find((e) => e.id === cancelled.id).state, 'pending');
    await invoke(p, 'journalOnly', cancelled.id);
    await cold(p, profile, 'cancel');
    assert.equal((await snap(p)).rows.length, 0);
    assert.deepEqual((await snap(p)).journal.find((e) => e.id === cancelled.id).row, cancelled);
    record(profile, 'cold boot discovers armed journal-only cancellation without reconstructing the original');
    await checkCold(p);
    assert.equal((await snap(p)).journal.find((e) => e.id === cancelled.id).state, 'cancelled');
    assert.equal(state(await fact(p), f.configs[profile].cancel.booking_id).revision, 0);
    record(profile, 'journal-only recovery confirms cancellation without dispatching the abandoned mutation');

    await boot(p, profile, 'revoke');
    await change(p);
    c.failure = 'save-drop';
    await submit(p, 'Move to booking Trash');
    await failed(p);
    const receiptRow = (await snap(p)).rows[0],
      savedCount = c.saves;
    await close(p);
    await policy(false);
    await cold(p, profile, 'revoke');
    await checkCold(p);
    assert.equal(c.saves, savedCount);
    assert.equal((await snap(p)).journal.find((e) => e.id === receiptRow.id).proof.status, 'committed');
    record(profile, 'durable receipt remains recoverable after live Direct capability revocation');
    await policy(true);

    await boot(p, profile, 'session');
    await change(p);
    c.failure = 'save-block';
    await submit(p, 'Move to booking Trash');
    await failed(p);
    const previous = (await snap(p)).rows[0],
      beforeCount = c.saves;
    await boot(p, profile, 'session', 'owner', true);
    await expect(p.getByRole('button', { name: 'Retry original booking save', exact: true })).toBeVisible({
      timeout: 30000,
    });
    await p.getByRole('button', { name: 'Retry original booking save', exact: true }).click();
    await expect(p.getByText(/earlier sign-in/).first()).toBeVisible({ timeout: 30000 });
    assert.equal(c.saves, beforeCount);
    record(profile, 'new real GoTrue sign-in cannot dispatch an earlier-session original');
    const result = await invoke(p, 'originalRecovery', previous, 'cancel');
    assert.equal(result.result.status, 'cancelled');
    await invoke(p, 'refresh');
    record(profile, 'successor session can explicitly cancel its own unknown original');

    await boot(p, profile, 'locks');
    await change(p);
    c.failure = 'save-drop';
    await submit(p, 'Move to booking Trash');
    await failed(p);
    const lockedRow = (await snap(p)).rows[0],
      countBeforeLock = c.saves;
    const sibling = await owner.context.newPage();
    sibling.on('pageerror', (e) => errors.push({ profile, role: 'sibling', message: e.message }));
    await boot(sibling, profile, 'locks');
    assert.equal((await snap(sibling)).db, (await snap(p)).db);
    await p.evaluate(async () => {
      globalThis.lockHeld = false;
      void navigator.locks.request(
        'trek-mutation-flush:' + (await globalThis.lifecycleBrowser.snapshot()).db,
        () =>
          new Promise((resolve) => {
            globalThis.releaseTestLock = resolve;
            globalThis.lockHeld = true;
          })
      );
    });
    await p.waitForFunction(() => globalThis.lockHeld);
    const waiting = invoke(sibling, 'originalRecovery', lockedRow, 'check');
    await expect
      .poll(async () =>
        sibling.evaluate(
          async () =>
            (await navigator.locks.query()).pending.filter((l) => l.name.startsWith('trek-mutation-flush:')).length
        )
      )
      .toBeGreaterThan(0);
    record(profile, 'second real tab waits for the existing exclusive queue Web Lock');
    await p.evaluate(() => globalThis.releaseTestLock());
    const recovered = await waiting;
    assert.equal(recovered.result.status, 'committed');
    assert.equal(c.saves, countBeforeLock);
    assert.deepEqual((await snap(sibling)).journal.find((e) => e.id === lockedRow.id).row, lockedRow);
    record(profile, 'cross-tab recovery shares the exact IndexedDB original and sends no duplicate save');
    await sibling.close();
    await boot(p, profile, 'locks');

    await boot(p, profile, 'ownership');
    await change(p);
    c.failure = 'save-block';
    await submit(p, 'Move to booking Trash');
    await failed(p);
    const privateOriginal = (await snap(p)).rows[0],
      originalDb = (await snap(p)).db;
    await boot(p, profile, 'ownership', 'reviewer', true);
    assert.notEqual((await snap(p)).db, originalDb);
    assert.ok(!(await snap(p)).rows.some((r) => r.id === privateOriginal.id));
    assert.ok(!(await snap(p)).journal.some((e) => e.id === privateOriginal.id));
    record(profile, 'real account switch opens another private database without exposing the previous original');
    await boot(p, profile, 'ownership', 'owner', true);
    assert.deepEqual(
      (await snap(p)).rows.find((r) => r.id === privateOriginal.id),
      privateOriginal
    );
    assert.equal((await invoke(p, 'originalRecovery', privateOriginal, 'cancel')).result.status, 'cancelled');
    await invoke(p, 'refresh');
    record(profile, 'returning account retains the exact original and can cancel it from its new sign-in');

    for (const kind of ['source', 'actor', 'layer', 'owner', 'session', 'dispose']) {
      await boot(p, profile, 'ownership');
      assert.equal(await invoke(p, 'capture'), true);
      const before = c.saves;
      const ended = await invoke(p, 'retire', kind);
      assert.equal(ended.current, false);
      assert.equal(ended.refused, true);
      assert.equal(c.saves, before);
      record(profile, kind + ' retirement refuses the captured workspace before any mutation');
    }

    await boot(cp, profile, 'review', 'proposer', true);
    await change(cp, 'trash', 'propose');
    await submit(cp, 'Propose moving to Trash');
    await settled(cp, 'Submitted for Family review. The published booking stays unchanged until approval.');
    assert.equal((await snap(cp)).active.length, 1);
    const proposed = (await snap(cp)).journal.at(-1).row;
    record(profile, 'Propose-only traveler submits an original without publishing Trash');
    await close(cp);
    await boot(rp, profile, 'review', 'reviewer', true);
    await open(rp);
    await button(rp, 'Review Trash proposal').click();
    const note = '  Exact Family review decision  ';
    await modal(rp).getByLabel('Family review note', { exact: true }).fill(note);
    reviewer.c.failure = 'review-drop';
    await submit(rp, 'Approve moving to Trash');
    await failed(rp);
    const reviewRow = (await snap(rp)).rows[0];
    assert.equal(reviewRow.body.command.note, note);
    await expect(modal(rp).locator('textarea')).toBeDisabled();
    record(profile, 'lost approval reply keeps reviewer operation exact note and decision locked');
    await cold(rp, profile, 'review', 'reviewer');
    await checkCold(rp);
    assert.equal(reviewer.c.reviews, 1);
    assert.deepEqual((await snap(rp)).journal.find((e) => e.id === reviewRow.id).row, reviewRow);
    const authorOutcome = await invoke(cp, 'originalRecovery', proposed, 'check');
    assert.equal(authorOutcome.result.status, 'committed');
    assert.ok(!JSON.stringify(authorOutcome).includes(note));
    record(profile, 'cold reviewer recovery confirms one decision and author receipt omits private review note');

    await boot(cp, profile, 'reject', 'proposer');
    await change(cp, 'trash', 'propose');
    await submit(cp, 'Propose moving to Trash');
    await settled(cp, 'Submitted for Family review. The published booking stays unchanged until approval.');
    await close(cp);
    await boot(rp, profile, 'reject', 'reviewer');
    await open(rp);
    await button(rp, 'Review Trash proposal').click();
    await submit(rp, 'Reject proposal');
    await settled(rp, 'The booking proposal was rejected.');
    assert.equal(state(await fact(rp), f.configs[profile].reject.booking_id).revision, 0);
    record(profile, 'different reviewer rejection leaves the booking active');
    await close(rp);

    await boot(cp, profile, 'withdraw', 'proposer');
    await change(cp, 'trash', 'propose');
    await submit(cp, 'Propose moving to Trash');
    await settled(cp, 'Submitted for Family review. The published booking stays unchanged until approval.');
    await button(cp, 'Withdraw my proposal…').click();
    await expect(modal(cp).getByRole('group', { name: 'Confirm lifecycle proposal withdrawal' })).toBeVisible();
    await button(cp, 'Confirm proposal withdrawal').click();
    await settled(cp, 'The original attempt is cancelled. A change already completed stays completed.');
    assert.equal(state(await fact(cp), f.configs[profile].withdraw.booking_id).revision, 0);
    record(profile, 'explicit author withdrawal retains original proof and leaves published booking unchanged');
    await close(cp);
    for (const page of [p, cp, rp]) assert.equal((await snap(page)).forbiddenCalls, 0);
    record(profile, 'all real desktop or phone controls avoid the legacy physical delete path');
    await owner.context.close();
    await child.context.close();
    await reviewer.context.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
  const afterDigest = createHash('sha256');
  for (const file of files) {
    afterDigest.update(file + '\0');
    afterDigest.update(await readFile(path.join(root, file)));
  }
  assert.equal(afterDigest.digest('hex'), applicationInputsSha256);
  await writeFile(
    path.join(output, 'browser-proof.json'),
    JSON.stringify(
      {
        format: 'family-booking-lifecycle-browser-proof.v1',
        passed: cases.length,
        failed: 0,
        skipped: 0,
        cases,
        faults,
        actual_Chromium: true,
        real_Auth_TOTP_PostgREST: true,
        real_IndexedDB: true,
        real_Web_Locks: true,
        actual_shared_desktop_phone_controls: true,
        applicationInputsSha256,
        sources,
        default_App_bootstrap: false,
        service_worker: false,
        official_mobile: false,
        normal_startup_admission: false,
        hosted_mutations: 0,
      },
      null,
      2
    ) + '\n'
  );
} catch (error) {
  await writeFile(
    path.join(output, 'browser-failure-private.json'),
    JSON.stringify({ message: error.message, stack: error.stack, cases, counters, errors, outside, faults }, null, 2)
  );
  if (browser)
    for (const context of browser.contexts())
      for (const page of context.pages()) {
        const n = browser.contexts().indexOf(context) + '-' + context.pages().indexOf(page);
        await writeFile(path.join(output, 'failure-' + n + '.html'), await page.content()).catch(() => {});
        await page.screenshot({ path: path.join(output, 'failure-' + n + '.png') }).catch(() => {});
      }
  throw error;
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}

// Compiled complete document protocol harness and product recovery -> real SDK -> owned local services.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../../../..', import.meta.url)),
  client = path.join(root, 'client');
const input = process.argv[2];
assert.match(input ?? '', /^\/private\/tmp\/family-stay-ui-browser-[^/]+\/browser-fixture-private\.json$/);
assert.equal(await realpath(input), input);
const info = await stat(input);
assert.equal(info.uid, process.getuid());
assert.equal(info.mode & 0o077, 0);
const f = JSON.parse(await readFile(input, 'utf8')),
  output = path.dirname(input);
assert.equal(f.format, 'family-stay-workspace-browser-fixture.v1');
assert.equal(f.schema, 209);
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
  'client/tests/browser/stay-workspace/fixture.tsx',
  'client/tests/browser/stay-workspace/index.html',
  'client/tests/browser/stay-workspace/run.mjs',
  'supabase/tests/stay_workspace_browser.py',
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
    rolldownOptions: { input: path.join(client, 'tests/browser/stay-workspace/index.html') },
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
  outside = [],
  errors = [],
  faults = [];
let browser;
const record = (profile, label) => {
  cases.push({ profile, label, passed: true });
  process.stdout.write(profile + ': ' + label + '\n');
};
const code = (secret) => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.toUpperCase().replace(/=+$/, '')) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const bytes = Buffer.from(bits.match(/.{8}/g).map((n) => parseInt(n, 2)));
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const value = createHmac('sha1', bytes).update(time).digest(),
    offset = value.at(-1) & 15;
  return String((value.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
};
const invoke = (page, method, ...args) =>
  page.evaluate(async ({ method, args }) => globalThis.stayWorkspace[method](...args), { method, args });
const model = (page) => invoke(page, 'model');
const credentials = (actor) => ({
  email: actor.email,
  password: actor.password,
  factor: actor.factor,
  code: code(actor.secret),
});
const createdStays = [],
  independentBookings = [];
const boot = async (page, config, actor, signin = false) => {
  await page.goto(site + '/tests/browser/stay-workspace/index.html');
  await page.waitForFunction(() => globalThis.stayWorkspace?.ready, undefined, { timeout: 45000 });
  await invoke(page, 'boot', config, signin ? credentials(actor) : undefined);
};
const open = async (page) => {
  await page.getByRole('button', { name: 'Lodgings · Trash · Family review', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Add lodging', exact: true })).toBeEnabled();
};
const save = async (page, text = 'Saved. The current planner is refreshed.') => {
  await page.getByRole('button', { name: 'Save lodging', exact: true }).click();
  await expect(page.getByRole('form', { name: /lodging/ })).toHaveCount(0, { timeout: 30000 });
  await expect(page.getByRole('status').filter({ hasText: text })).toBeVisible({ timeout: 30000 });
};
const add = async (page, note) => {
  await page.getByRole('button', { name: 'Add lodging', exact: true }).click();
  await page.getByLabel('Stay notes', { exact: true }).fill(note);
};
const article = (page, note) =>
  page.getByRole('region', { name: 'Active lodgings', exact: true }).getByRole('article').filter({ hasText: note });
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  for (const profile of ['desktop', 'phone']) {
    const actor = f.actors[profile],
      child = actor.child,
      config = { ...actor.config, user_id: actor.id, family_id: actor.family, person_id: actor.person },
      childConfig = { ...config, user_id: child.id, person_id: child.person };
    const context = await browser.newContext({
      viewport: profile === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 1000 },
      isMobile: profile === 'phone',
      hasTouch: profile === 'phone',
      serviceWorkers: 'block',
    });
    let failure = null,
      saves = 0,
      reviews = 0,
      reviewCancellations = 0;
    await context.route('**/*', async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (![site, f.api].includes(url.origin)) {
        outside.push({ profile, origin: url.origin });
        await route.abort('blockedbyclient');
        return;
      }
      if (url.origin === f.api && req.method() === 'POST') {
        const body = req.postDataJSON();
        if (/\/review_family_stay_(creation|change)_v1$/.test(url.pathname)) {
          reviews++;
          if (failure === 'review-block') {
            failure = null;
            faults.push({ profile, kind: 'review-not-sent' });
            await route.abort('failed');
            return;
          }
          if (failure === 'review-drop') {
            failure = null;
            const response = await route.fetch();
            assert.equal(response.status(), 200);
            faults.push({ profile, kind: 'review-reply-lost' });
            await route.abort('failed');
            return;
          }
        }
        if (/\/get_family_stay_(creation|change)_review_outcome_v2$/.test(url.pathname) && body.p_cancel === true) {
          reviewCancellations++;
          if (failure === 'review-cancel-drop') {
            failure = null;
            const response = await route.fetch();
            assert.equal(response.status(), 200);
            faults.push({ profile, kind: 'review-cancellation-reply-lost' });
            await route.abort('failed');
            return;
          }
        }
        if (url.pathname.endsWith('/create_family_stay_companions_v1')) {
          saves++;
          if (failure === 'block') {
            failure = null;
            faults.push({ profile, kind: 'stay-command-not-sent' });
            await route.abort('failed');
            return;
          }
          if (failure === 'drop') {
            failure = null;
            const response = await route.fetch();
            assert.equal(response.status(), 200);
            faults.push({ profile, kind: 'stay-commit-reply-lost' });
            await route.abort('failed');
            return;
          }
        }
        if (
          url.pathname.endsWith('/get_family_stay_creation_outcome_v1') &&
          body.p_cancel === true &&
          failure === 'cancel-drop'
        ) {
          failure = null;
          const response = await route.fetch();
          assert.equal(response.status(), 200);
          faults.push({ profile, kind: 'stay-cancellation-reply-lost' });
          await route.abort('failed');
          return;
        }
      }
      await route.continue();
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push({ profile, message: e.message }));
    await boot(page, config, actor, true);
    await open(page);
    record(profile, 'real password/TOTP and full cohort load expose the product dialog');
    await expect(page.getByRole('region', { name: 'Lodging Trash', exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Family lodging proposals', exact: true })).toBeVisible();
    record(profile, 'Trash and Family review are discoverable in the same shared dialog');
    await add(page, 'UI stay original');
    await page.getByLabel('Check-in time', { exact: true }).fill('22:00:01');
    await page.getByLabel('Check-in window ends', { exact: true }).fill('02:00:59');
    await page.getByLabel('Check-in window ends the following day', { exact: true }).check();
    await page.getByLabel('Time zone', { exact: false }).fill('America/Mexico_City');
    await page.getByLabel('Create a hotel reservation with this stay', { exact: true }).check();
    await page.getByLabel('Hotel reservation title', { exact: true }).fill('UI independent hotel');
    await page.getByLabel('Hotel reservation notes', { exact: true }).fill('Keep these hotel facts');
    await page.getByLabel('Reservation start date', { exact: true }).fill('2028-05-01');
    await page.getByLabel('Reservation end date', { exact: true }).fill('2028-05-02');
    await page.screenshot({ path: path.join(output, profile + '-stay-form.png'), fullPage: true });
    await save(page);
    let current = await model(page),
      first = current.view.stays.find((s) => s.fields.notes === 'UI stay original');
    assert.ok(first);
    createdStays.push(first.calendar.stay_id);
    independentBookings.push(first.booking.record);
    assert.equal(first.calendar.dates.kind, 'trip_days');
    assert.equal(first.calendar.dates.arrival.civil_day, null);
    assert.equal(first.fields.check_in_window_end_day_offset, 1);
    assert.equal(first.booking.dates.start_date, '2028-05-01');
    assert.equal(current.days[0].date, null);
    assert.ok(
      Object.values(current.assignments)
        .flat()
        .some((a) => a.id)
    );
    record(profile, 'form saves undated days, whole-second overnight guidance and independent hotel facts');
    assert.ok(current.reservations.some((r) => r.title === 'UI independent hotel'));
    const arrival = first.arrival.id;
    record(profile, 'complete guarded planner refresh includes the new arrival and booking');
    await article(page, 'UI stay original')
      .getByRole('button', { name: /^Edit / })
      .click();
    await page.getByLabel('Stay notes', { exact: true }).fill('UI stay edited');
    await page.getByLabel('Linked hotel reservation', { exact: false }).selectOption(config.hotel_id);
    await save(page);
    first = (await model(page)).view.stays.find((s) => s.calendar.stay_id === first.calendar.stay_id);
    assert.equal(first.booking.record.id, config.hotel_id);
    assert.equal(first.arrival.id, arrival);
    record(profile, 'existing-hotel linking keeps independent booking facts and the owned arrival');
    await article(page, 'UI stay edited')
      .getByRole('button', { name: /^Move .* to Trash$/ })
      .click();
    await page.getByRole('button', { name: 'Confirm move to Trash', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Move lodging to Trash', exact: true })).toHaveCount(0, {
      timeout: 30000,
    });
    await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible({ timeout: 30000 });
    current = await model(page);
    assert.equal(current.view.stays.length, 0);
    assert.equal(current.view.trash.items.length, 1);
    assert.equal(Object.values(current.assignments).flat().length, 0);
    record(profile, 'confirmed Trash removes only the stay and its owned arrival from the current planner');
    await page.getByRole('button', { name: /^Restore / }).click();
    await save(page);
    current = await model(page);
    assert.equal(current.view.stays[0].arrival.id, arrival);
    record(profile, 'explicit restore preserves the same stay/day/arrival identities');
    await add(page, 'UI owner proposal');
    await page.getByLabel('Save as', { exact: true }).selectOption('propose');
    await save(page, 'Proposed for Family review. The published itinerary is unchanged.');
    current = await model(page);
    assert.equal(current.view.stays.length, 1);
    record(profile, 'a proposed stay is not installed as a published stay');
    await page.getByRole('button', { name: 'Review proposal', exact: true }).click();
    await page.getByLabel('Family review note', { exact: true }).fill('Approve the full unit');
    await page.getByRole('button', { name: 'Approve full lodging proposal', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'The full lodging proposal was approved.' })).toBeVisible({
      timeout: 30000,
    });
    current = await model(page);
    const approved = current.view.stays.find((s) => s.fields.notes === 'UI owner proposal');
    assert.ok(approved);
    createdStays.push(approved.calendar.stay_id);
    record(profile, 'Family approval publishes the complete requested stay and arrival');
    if (await page.getByRole('button', { name: 'Check original lodging result', exact: true }).count()) {
      await page.getByRole('button', { name: 'Check original lodging result', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Check original lodging result', exact: true })).toHaveCount(0, {
        timeout: 30000,
      });
    }
    await add(page, 'Stale form must not save');
    const before = saves;
    await invoke(page, 'appendDay');
    await page.getByRole('button', { name: 'Save lodging', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'while this form was open' })).toBeVisible({
      timeout: 30000,
    });
    assert.equal(saves, before);
    record(profile, 'a changed Trip refuses the old form before retaining or sending a new command');
    await page.getByRole('button', { name: 'Back to lodgings', exact: true }).click();
    await page.getByRole('button', { name: 'Reload lodgings and planner', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Add lodging', exact: true })).toBeEnabled({ timeout: 30000 });
    assert.equal((await model(page)).days.length, 4);
    record(profile, 'Reload refreshes the complete planner and current day choices');
    await add(page, 'UI lost commit');
    await page.getByLabel('Add arrival to itinerary', { exact: true }).uncheck();
    failure = 'drop';
    await page.getByRole('button', { name: 'Save lodging', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry original lodging save', exact: true })).toBeEnabled({
      timeout: 30000,
    });
    let original = (await model(page)).rows[0];
    assert.ok(original);
    await expect(page.getByLabel('Stay notes', { exact: true })).toBeDisabled();
    record(profile, 'an uncertain response freezes the original form fields');
    await invoke(page, 'flush');
    assert.deepEqual((await model(page)).rows[0].body, original.body);
    const sent = saves;
    await boot(page, config, actor);
    await page.getByRole('button', { name: 'Check retained stay save', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Lodgings · Trash · Family review', exact: true })).toBeVisible({
      timeout: 30000,
    });
    assert.equal(saves, sent);
    await open(page);
    current = await model(page);
    assert.equal(current.rows.length, 0);
    const lost = current.view.stays.find((s) => s.fields.notes === 'UI lost commit');
    assert.ok(lost);
    createdStays.push(lost.calendar.stay_id);
    record(profile, 'cold product recovery confirms a lost commit before loading the complete planner');
    await add(page, 'UI cancelled original');
    await page.getByLabel('Add arrival to itinerary', { exact: true }).uncheck();
    failure = 'block';
    await page.getByRole('button', { name: 'Save lodging', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry original lodging save', exact: true })).toBeEnabled({
      timeout: 30000,
    });
    original = (await model(page)).rows[0];
    assert.ok((await invoke(page, 'exported')).rows.some((r) => r.id === original.id));
    record(profile, 'unresolved originals remain exportable and generic replay does not send them');
    await page.getByRole('button', { name: 'Back to lodgings', exact: true }).click();
    await page.getByRole('button', { name: 'Withdraw original lodging operation', exact: true }).click();
    assert.ok((await model(page)).rows.length);
    record(profile, 'withdrawal requires a separate explicit confirmation');
    failure = 'cancel-drop';
    await page.getByRole('button', { name: 'Confirm original lodging withdrawal', exact: true }).click();
    await expect.poll(async () => (await model(page)).archive.find((e) => e.id === original.id)?.state).toBe('pending');
    await boot(page, config, actor, true);
    const cancellations = saves;
    await page.getByRole('button', { name: 'Retry original cancellation', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Lodgings · Trash · Family review', exact: true })).toBeVisible({
      timeout: 30000,
    });
    assert.equal(saves, cancellations);
    record(profile, 'lost withdrawal completes after a new real sign-in without sending the cancelled original');
    await boot(page, childConfig, child, true);
    await open(page);
    await add(page, 'UI child proposal');
    await page.getByLabel('Save as', { exact: true }).selectOption('propose');
    await save(page, 'Proposed for Family review. The published itinerary is unchanged.');
    current = await model(page);
    assert.ok(!current.view.stays.some((s) => s.fields.notes === 'UI child proposal'));
    record(profile, 'a real proposer submits a complete proposal without direct publication');
    await boot(page, config, actor, true);
    await open(page);
    await page.getByRole('button', { name: 'Review proposal', exact: true }).click();
    await page.getByRole('button', { name: 'Reject full lodging proposal', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: 'The lodging proposal was rejected.' })).toBeVisible({
      timeout: 30000,
    });
    record(profile, 'a different real Family reviewer rejects the proposal without changing published stays');
    for (const kind of ['creation', 'change']) {
      const propose = async (label) => {
        await boot(page, childConfig, child, true);
        await open(page);
        if (kind === 'creation') await add(page, label);
        else {
          await page
            .getByRole('region', { name: 'Active lodgings', exact: true })
            .getByRole('article')
            .first()
            .getByRole('button', { name: /^Edit / })
            .click();
          await page.getByLabel('Stay notes', { exact: true }).fill(label);
        }
        await page.getByLabel('Save as', { exact: true }).selectOption('propose');
        await save(page, 'Proposed for Family review. The published itinerary is unchanged.');
        await boot(page, config, actor, true);
        await open(page);
        await page.getByRole('button', { name: 'Review proposal', exact: true }).click();
      };
      await propose('Recovery ' + kind + ' proposal');
      const beforeReview = (await model(page)).view;
      const proposals = kind === 'creation' ? beforeReview.creation_proposals : beforeReview.change_proposals;
      const proposal = proposals.find((p) => p.status === 'proposed');
      assert.ok(proposal?.can_review);
      await page.getByLabel('Family review note', { exact: true }).fill('Keep the current itinerary');
      failure = 'review-block';
      await page.getByRole('button', { name: 'Reject full lodging proposal', exact: true }).click();
      await expect.poll(async () => (await model(page)).rows.length).toBe(1);
      const reviewRow = (await model(page)).rows[0];
      assert.equal(reviewRow.body.kind, 'review_' + kind);
      await invoke(page, 'flush');
      record(profile, kind + ' review keeps its complete original after an unsent request');
      await boot(page, config, actor, true);
      await page.getByRole('button', { name: 'Check retained stay save', exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: 'still unresolved' })).toBeVisible();
      const oldSends = reviews;
      await page.getByRole('button', { name: 'Retry original stay save', exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: 'earlier sign-in' })).toBeVisible();
      assert.equal(reviews, oldSends);
      record(profile, kind + ' review remains checkable after a real new sign-in but cannot be executed');
      await page.getByRole('button', { name: 'Cancel original review attempt…', exact: true }).click();
      await expect(page.getByRole('group', { name: 'Confirm cancellation of original save' })).toContainText(
        'proposal remains pending'
      );
      const oldCancels = reviewCancellations;
      await page.getByRole('button', { name: 'Keep original save', exact: true }).click();
      assert.equal(reviewCancellations, oldCancels);
      record(profile, kind + ' review cancellation explains proposal preservation and dismissal sends nothing');
      await page.getByRole('button', { name: 'Cancel original review attempt…', exact: true }).click();
      failure = 'review-cancel-drop';
      await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Retry original cancellation', exact: true })).toBeVisible({
        timeout: 30000,
      });
      await boot(page, config, actor, true);
      await page.getByRole('button', { name: 'Retry original cancellation', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Lodgings · Trash · Family review', exact: true })).toBeVisible({
        timeout: 30000,
      });
      let settled = await model(page);
      assert.equal(reviews, oldSends);
      assert.equal(settled.rows.length, 0);
      const archived = settled.archive.find((e) => e.id === reviewRow.id);
      assert.equal(archived.state, 'cancelled');
      assert.deepEqual(archived.row, reviewRow);
      record(
        profile,
        kind + ' review cancellation survives its lost real reply and another real sign-in without replay'
      );
      await open(page);
      settled = await model(page);
      const remaining = (kind === 'creation' ? settled.view.creation_proposals : settled.view.change_proposals).find(
        (p) => p.id === proposal.id
      );
      assert.equal(remaining.status, 'proposed');
      assert.equal(remaining.can_review, true);
      assert.deepEqual(settled.view.stays, beforeReview.stays);
      record(profile, kind + ' cancellation preserves published stays and the pending Family proposal');
      await page.getByRole('button', { name: 'Review proposal', exact: true }).click();
      await page.getByRole('button', { name: 'Reject full lodging proposal', exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: 'The lodging proposal was rejected.' })).toBeVisible();
      assert.equal(reviews, oldSends + 1);
      record(profile, kind + ' sole reviewer can submit a fresh review after settlement');
      await propose('Lost completed ' + kind + ' decision');
      failure = 'review-drop';
      await page.getByRole('button', { name: 'Reject full lodging proposal', exact: true }).click();
      await expect.poll(async () => (await model(page)).rows.length).toBe(1);
      await invoke(page, 'flush');
      const committedSends = reviews;
      await boot(page, config, actor, true);
      await page.getByRole('button', { name: 'Cancel original review attempt…', exact: true }).click();
      await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click();
      await expect(page.getByRole('button', { name: 'Lodgings · Trash · Family review', exact: true })).toBeVisible({
        timeout: 30000,
      });
      assert.equal(reviews, committedSends);
      assert.equal((await model(page)).rows.length, 0);
      record(profile, kind + ' cancellation preserves a completed Family decision after its real reply was lost');
    }
    assert.equal(
      await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth),
      true
    );
    await page.screenshot({ path: path.join(output, profile + '-stay-workspace.png'), fullPage: true });
    record(profile, 'shared controls fit the viewport and expose no horizontal page overflow');
    await context.close();
  }
  assert.equal(outside.length, 0);
  assert.equal(errors.length, 0);
  assert.equal(faults.length, 18);
  const compiled = {};
  for (const name of await readdir(dist, { recursive: true }))
    if (typeof name === 'string' && name.endsWith('.js')) compiled[name] = hash(await readFile(path.join(dist, name)));
  const digestNow = createHash('sha256'),
    inputHashes = {};
  for (const file of files) {
    const data = await readFile(path.join(root, file));
    digestNow.update(file + '\0');
    digestNow.update(data);
    inputHashes[file] = hash(data);
  }
  assert.equal(digestNow.digest('hex'), applicationInputsSha256);
  await writeFile(path.join(output, 'verified-application-inputs-private.json'), JSON.stringify(inputHashes));
  await writeFile(
    path.join(output, 'browser-proof.json'),
    JSON.stringify(
      {
        format: 'family-stay-workspace-browser-proof.v1',
        passed: cases.length,
        failed: 0,
        skipped: 0,
        cases,
        real_Auth_PostgREST: true,
        real_IndexedDB: true,
        real_Web_Locks: true,
        product_forms_qualified: true,
        complete_planner_refresh: true,
        product_cold_recovery: true,
        default_App_qualified: false,
        source_sha256: sources,
        application_inputs_sha256: applicationInputsSha256,
        compiled_artifacts_sha256: compiled,
        faults,
        unexpected_origins: outside,
        uncaught_errors: errors,
        created_stays: createdStays,
        independent_bookings: independentBookings,
        hosted_mutations: 0,
      },
      null,
      2
    ) + '\n'
  );
  process.stdout.write(JSON.stringify({ passed: cases.length, failed: 0, skipped: 0, hosted_mutations: 0 }) + '\n');
} catch (error) {
  const pages = browser?.contexts().flatMap((c) => c.pages()) ?? [];
  for (let i = 0; i < pages.length; i++)
    await pages[i].screenshot({ path: path.join(output, 'failure-' + i + '.png'), fullPage: true }).catch(() => {});
  await writeFile(
    path.join(output, 'failure-diagnostics-private.json'),
    JSON.stringify(
      {
        errors,
        outside,
        faults,
        body: await pages[0]
          ?.locator('body')
          .innerText()
          .catch(() => null),
      },
      null,
      2
    )
  );
  throw error;
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}

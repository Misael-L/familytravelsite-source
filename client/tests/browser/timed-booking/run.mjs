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
assert.match(input ?? '', /^\/private\/tmp\/family-timed-booking-browser-[^/]+\/browser-fixture-private\.json$/);
assert.equal(await realpath(input), input);
const info = await stat(input);
assert.equal(info.uid, process.getuid());
assert.equal(info.mode & 0o077, 0);
const f = JSON.parse(await readFile(input, 'utf8')),
  output = path.dirname(input);
assert.equal(f.format, 'family-timed-booking-browser-fixture.v1');
assert.equal(f.schema, 221);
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
  'client/tests/browser/timed-booking/fixture.tsx',
  'client/tests/browser/timed-booking/index.html',
  'client/tests/browser/timed-booking/run.mjs',
  'supabase/tests/timed_booking_browser.py',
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
    rolldownOptions: { input: path.join(client, 'tests/browser/timed-booking/index.html') },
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
  counters = {};
let browser;
const record = (profile, label) => {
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
const invoke = (page, method, ...args) =>
  page.evaluate(async ({ method, args }) => globalThis.timedBooking[method](...args), { method, args });
const snap = (p) => invoke(p, 'snapshot'),
  facts = (p) => invoke(p, 'facts');
const login = (a) => ({ email: a.email, password: a.password, factor: a.factor, code: code(a.secret) });
const config = (profile, role) => {
  const c = f.actors[profile],
    a = c[role];
  return { ...c.config, user_id: a.id, family_id: a.family, person_id: a.person };
};
const boot = async (page, profile, role, signin = false) => {
  await page.goto(site + '/tests/browser/timed-booking/index.html');
  await page.waitForFunction(() => globalThis.timedBooking?.ready, undefined, { timeout: 45000 });
  await invoke(page, 'boot', config(profile, role), signin ? login(f.actors[profile][role]) : undefined);
  await expect(page.getByRole('button', { name: 'New booking', exact: true })).toBeVisible({ timeout: 30000 });
};
const dialog = (p) =>
  p.getByRole('dialog').filter({ has: p.locator('input[placeholder="e.g. Lufthansa LH123, Hotel Adlon, ..."]') });
const title = (p) => p.getByPlaceholder('e.g. Lufthansa LH123, Hotel Adlon, ...');
const address = (p) => dialog(p).getByPlaceholder('Address, Airport, Hotel...');
const open = async (p, name) => {
  await p.getByRole('button', { name: 'Edit ' + name, exact: true }).click();
  await expect(dialog(p)).toBeVisible();
  await expect(dialog(p).getByRole('button', { name: /^(Update|Submit proposal)$/, exact: true })).toBeEnabled({
    timeout: 20000,
  });
};
const save = async (p, label = 'Update') => {
  await dialog(p).getByRole('button', { name: label, exact: true }).click();
  await expect(dialog(p)).toHaveCount(0, { timeout: 25000 });
};
const chooseType = async (p, type) => {
  if (p.viewportSize().width < 600) {
    await dialog(p).getByRole('button', { name: type, exact: true }).click();
    return;
  }
  await dialog(p)
    .getByRole('button', { name: /^(Booking type|Type):/i })
    .click();
  await p.getByText(type, { exact: true }).last().click();
};
const replacePeople = async (p, profile, remove, add) => {
  if (profile === 'phone') {
    await dialog(p)
      .getByRole('button', { name: new RegExp(remove) })
      .click();
    if (add)
      await dialog(p)
        .getByRole('button', { name: new RegExp(add) })
        .click();
  } else {
    await dialog(p)
      .getByRole('button', { name: new RegExp(remove) })
      .click();
    await p.getByRole('button', { name: new RegExp(remove), pressed: true }).click();
    if (add) await p.getByRole('button', { name: new RegExp(add), pressed: false }).click();
    await title(p).click();
  }
};
const recordOf = (v, id) => v.transport.booking_view.bookings.find((b) => b.record.id === id).record;
const venueOf = (v, id) => v.booking_venues.find((b) => b.reservation_id === id).venue;
const peopleOf = (v, id) => v.booking_allocations.find((b) => b.reservation_id === id).person_ids;
const clickTextButton = async (p, current, next) => {
  await dialog(p).getByRole('button', { name: current }).click();
  await p
    .getByRole('group', { name: current, exact: true })
    .getByRole('button', { name: next, exact: true })
    .last()
    .click();
};
const timingOf = (v, id) => v.booking_timings.find((b) => b.reservation_id === id);
const event = (kind = 'unspecified', value = null, clock = '', offset = '') => ({ kind, value, clock, offset });
async function setEvent(p, name, e) {
  const group = dialog(p).getByRole('group', { name: 'Booking ' + name, exact: true });
  await group.getByLabel('Date basis', { exact: true }).selectOption(e.kind);
  if (e.kind === 'civil') await group.getByLabel('Calendar date', { exact: true }).fill(e.value);
  if (e.kind === 'day') await group.getByLabel('Trip day', { exact: true }).selectOption(e.value);
  await group.getByLabel('Local time', { exact: true }).fill(e.clock);
  await group.getByLabel('UTC offset', { exact: true }).fill(e.offset);
}
async function setTiming(p, zone, start = event(), end = event(), reason) {
  const toggle = dialog(p).getByRole('checkbox', { name: /^(Change timing|Replace legacy timing)$/ });
  if (await toggle.count()) await toggle.check();
  await dialog(p)
    .getByLabel('Booking time zone', { exact: true })
    .fill(zone ?? '');
  await setEvent(p, 'start', start);
  await setEvent(p, 'end', end);
  if (reason !== undefined)
    await dialog(p).getByLabel('Reason for replacing legacy timing', { exact: true }).fill(reason);
}
async function cancelRetained(p) {
  await p.getByRole('button', { name: 'Cancel original booking save…', exact: true }).click();
  await p.getByRole('button', { name: 'Confirm cancellation', exact: true }).click();
  await expect.poll(async () => (await snap(p)).rows.length, { timeout: 30000 }).toBe(0);
}
async function recover(page, label = 'Check retained booking save') {
  await page.getByRole('button', { name: label, exact: true }).click();
  await expect.poll(async () => (await snap(page)).rows.length, { timeout: 30000 }).toBe(0);
  await expect(page.getByRole('button', { name: 'New booking', exact: true })).toBeVisible();
}
async function makePage(profile, role) {
  const context = await browser.newContext({
    viewport: profile === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 1050 },
    isMobile: profile === 'phone',
    hasTouch: profile === 'phone',
    serviceWorkers: 'block',
  });
  const control = { failure: null, saves: 0, reviews: 0, cancels: 0, commands: [] };
  counters[profile + '-' + role] = control;
  await context.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (![site, f.api].includes(url.origin)) {
      outside.push({ profile, role, origin: url.origin });
      await route.abort('blockedbyclient');
      return;
    }
    if (url.origin === f.api && req.method() === 'POST') {
      const body = req.postDataJSON();
      let kind;
      if (url.pathname.endsWith('/save_family_booking_unit_v3')) {
        control.saves++;
        control.commands.push(body.p_command);
        kind = 'save';
      }
      if (url.pathname.endsWith('/review_family_booking_unit_v3')) {
        control.reviews++;
        kind = 'review';
      }
      if (url.pathname.endsWith('/get_family_booking_unit_outcome_v3') && body.p_cancel === true) {
        control.cancels++;
        kind = 'cancel';
      }
      if (kind && control.failure === kind + '-block') {
        control.failure = null;
        faults.push({ profile, role, kind: kind + '-not-sent' });
        await route.abort('failed');
        return;
      }
      if (kind && control.failure === kind + '-drop') {
        control.failure = null;
        const response = await route.fetch();
        assert.equal(response.status(), 200);
        faults.push({ profile, role, kind: kind + '-reply-lost' });
        await route.abort('failed');
        return;
      }
    }
    await route.continue();
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push({ profile, role, message: e.message }));
  return { context, page, control };
}
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  for (const profile of ['desktop', 'phone']) {
    const cfg = f.actors[profile].config,
      owner = await makePage(profile, 'owner'),
      p = owner.page,
      ctl = owner.control;
    await boot(p, profile, 'owner', true);
    let m = await snap(p),
      v = await facts(p);
    assert.equal(m.locks, true);
    assert.equal(m.days.length, 7);
    assert.ok(m.days.every((d) => d.date === null));
    record(profile, 'real password/TOTP sign-in loads seven undated days and the coherent v4 timing candidate');
    const prior = f.actors[profile].prior_v1,
      oldRow = {
        id: prior.command.operation_id,
        tripId: m.nativeTrip,
        method: 'POST',
        url: '/trips/' + cfg.trip_id + '/family/booking-unit/commands',
        body: { format: 'family.booking-unit-intent.v1', source_url: f.api, command: prior.command },
        createdAt: Date.now(),
        status: 'pending',
        attempts: 0,
        lastError: null,
        retentionPolicy: 'family-original-v1',
        schemaVersion: 7,
        buildVersion: 'prior-v1-browser',
      };
    const oldEntry = await invoke(p, 'seedPrior', oldRow, prior.proof);
    const prior2 = f.actors[profile].prior_v2;
    const oldRow2 = {
      ...oldRow,
      id: prior2.command.operation_id,
      schemaVersion: 9,
      body: { format: 'family.booking-unit-intent.v2', source_url: f.api, command: prior2.command },
    };
    const oldEntry2 = await invoke(p, 'seedPrior', oldRow2, prior2.proof);
    record(profile, 'real v1/v2 cancellation receipts seed immutable prior originals beside the timing candidate');

    assert.equal(venueOf(v, cfg.booking_id).address_text, 'Independent booking address');
    assert.equal(recordOf(v, cfg.booking_id).type, 'parking');
    record(profile, 'canonical venue, stop and Person facts load without replacing the independent booking address');
    await open(p, 'Existing ordinary booking');
    await setTiming(p, 'America/New_York', event('day', cfg.days[0], '09:00:00.123456'));
    await save(p);
    v = await facts(p);
    assert.equal(timingOf(v, cfg.booking_id).timing.intent.start.date.observed_civil_day, null);
    assert.equal(recordOf(v, cfg.booking_id).starts_at, null);
    assert.equal(recordOf(v, cfg.booking_id).timing_kind, 'untimed');
    record(profile, 'actual numbered-day clock remains undated and unconfirmed without an invented instant');
    const beforeReload = ctl.saves;
    await boot(p, profile, 'owner');
    assert.equal(timingOf(await facts(p), cfg.booking_id).timing.intent.start.local_time, '09:00:00.123456');
    assert.equal(ctl.saves, beforeReload);
    record(profile, 'reload retains exact local microseconds and unknown timing without replay');
    await invoke(p, 'assignDates', '2027-11-07');
    await invoke(p, 'refresh');
    v = await facts(p);
    assert.equal(timingOf(v, cfg.booking_id).timing.intent.start.date.observed_civil_day, '2027-11-07');
    assert.equal(recordOf(v, cfg.booking_id).starts_at, null);
    record(profile, 'real calendar assignment updates the observed Trip day without confirming its clock');
    await open(p, 'Existing ordinary booking');
    await setTiming(
      p,
      'America/New_York',
      event('day', cfg.days[0], '01:30:00.123456', '-04:00'),
      event('day', cfg.days[0], '01:15:00.654321', '-05:00')
    );
    await p.screenshot({ path: path.join(output, profile + '-timing-fold-editor.png') });
    await save(p);
    v = await facts(p);
    assert.equal(Date.parse(recordOf(v, cfg.booking_id).starts_at), Date.parse('2027-11-07T05:30:00.123Z'));
    assert.ok(recordOf(v, cfg.booking_id).starts_at.includes('05:30:00.123456'));
    assert.ok(recordOf(v, cfg.booking_id).ends_at.includes('06:15:00.654321'));
    assert.equal(recordOf(v, cfg.booking_id).start_trip_day_id, null);
    assert.equal(
      v.transport.booking_view.bookings.find((r) => r.record.id === cfg.booking_id).dates.start_date,
      '2027-11-07'
    );
    record(
      profile,
      'explicit DST-fold offsets permit later real instants with earlier wall clocks and preserve microseconds'
    );
    const preciseState = timingOf(v, cfg.booking_id);
    await open(p, 'Existing ordinary booking');
    await dialog(p).locator('textarea').fill('Keep confirmed microseconds');
    await save(p);
    assert.deepEqual(timingOf(await facts(p), cfg.booking_id), preciseState);
    assert.ok(!('timing' in ctl.commands.at(-1).booking));
    record(profile, 'note-only native saves omit timing and preserve the complete classified clock state');
    await open(p, 'Existing ordinary booking');
    await setTiming(
      p,
      'America/New_York',
      event('day', cfg.days[0], '23:55:00.111111', '-05:00'),
      event('day', cfg.days[1], '00:05:00.222222', '-05:00')
    );
    await save(p);
    v = await facts(p);
    assert.ok(recordOf(v, cfg.booking_id).starts_at.includes('2027-11-08T04:55:00.111111'));
    assert.ok(recordOf(v, cfg.booking_id).ends_at.includes('2027-11-08T05:05:00.222222'));
    record(profile, 'an explicit later end day handles overnight timing without automatic rollover');
    await open(p, 'Existing ordinary booking');
    await setTiming(p, 'UTC', event(), event('civil', '2027-12-01', '09:00:00.000001', '+00:00'));
    await save(p);
    v = await facts(p);
    assert.equal(recordOf(v, cfg.booking_id).starts_at, null);
    assert.ok(recordOf(v, cfg.booking_id).ends_at.includes('2027-12-01T09:00:00.000001'));
    record(profile, 'end-only timing uses its chosen date and never invents a start');
    await open(p, 'Existing ordinary booking');
    await setTiming(p, null);
    await save(p);
    v = await facts(p);
    assert.equal(recordOf(v, cfg.booking_id).ends_at, null);
    assert.equal(recordOf(v, cfg.booking_id).time_zone, null);
    record(profile, 'explicit empty timing clears classified clocks and calendar facts');
    await open(p, 'Legacy timed booking');
    await dialog(p).locator('textarea').fill('Keep legacy exact value');
    await save(p);
    v = await facts(p);
    assert.ok(recordOf(v, cfg.legacy_id).starts_at.includes('10:00:00.123456'));
    assert.equal(timingOf(v, cfg.legacy_id).timing, null);
    record(profile, 'an ordinary note edit preserves the original legacy microsecond timestamp');
    await open(p, 'Legacy timed booking');
    await setTiming(p, 'UTC', event('civil', '2027-04-01', '11:00:00.987654', '+00:00'));
    const beforeReason = ctl.saves;
    await dialog(p).getByRole('button', { name: 'Update', exact: true }).click();
    await expect(p.getByText('Explain why the legacy timing should be replaced.', { exact: true })).toBeVisible();
    assert.equal(ctl.saves, beforeReason);
    assert.equal((await snap(p)).rows.length, 0);
    await dialog(p)
      .getByLabel('Reason for replacing legacy timing', { exact: true })
      .fill('Family confirmed corrected time');
    await save(p);
    v = await facts(p);
    assert.equal(timingOf(v, cfg.legacy_id).legacy_original_retained, true);
    assert.ok(recordOf(v, cfg.legacy_id).starts_at.includes('11:00:00.987654'));
    record(profile, 'legacy replacement requires an explicit reason and exposes only its retention flag');
    await open(p, 'Existing ordinary booking');
    await setTiming(p, 'America/New_York', event('civil', '2027-03-14', '02:30', '-05:00'));
    await address(p).fill('Invalid DST must not partially save');
    await dialog(p).getByRole('button', { name: 'Update', exact: true }).click();
    await expect.poll(async () => (await snap(p)).rows.length).toBe(1);
    await expect(dialog(p).getByRole('button', { name: 'Update', exact: true })).toBeEnabled();
    assert.equal(recordOf(await facts(p), cfg.booking_id).starts_at, null);
    assert.equal(venueOf(await facts(p), cfg.booking_id).address_text, 'Independent booking address');
    await boot(p, profile, 'owner');
    await cancelRetained(p);
    record(profile, 'actual named-zone DST gap refuses every edit and its exact original remains cancellable');
    await open(p, 'Existing ordinary booking');
    await chooseType(p, 'Restaurant');
    await clickTextButton(p, 'Venue A', 'Venue B');
    await clickTextButton(p, /Stop A/, /Stop B/);
    await address(p).fill('Native atomic address');
    await replacePeople(p, profile, 'Owner ' + profile, 'Proposer ' + profile);
    await p.screenshot({ path: path.join(output, profile + '-ordinary-editor.png') });
    await save(p);
    v = await facts(p);
    assert.equal(recordOf(v, cfg.booking_id).type, 'restaurant');
    assert.deepEqual(venueOf(v, cfg.booking_id), { location_id: cfg.places[1], address_text: 'Native atomic address' });
    assert.equal(recordOf(v, cfg.booking_id).schedule_item_id, cfg.stops[1]);
    assert.deepEqual(peopleOf(v, cfg.booking_id), [f.actors[profile].child.person]);
    assert.equal(v.booking_references.locations.find((l) => l.id === cfg.places[1]).address, 'Shared place address');
    record(profile, 'actual type, saved place, stop, address and complete Person replacement commit together');
    const ordinarySavesBeforeReload = ctl.saves;
    await boot(p, profile, 'owner');
    v = await facts(p);
    assert.equal(venueOf(v, cfg.booking_id).address_text, 'Native atomic address');
    assert.equal(ctl.saves, ordinarySavesBeforeReload);
    record(profile, 'reload preserves all ordinary fields without replaying a writer');
    await open(p, 'Existing ordinary booking');
    await clickTextButton(p, 'Venue B', '—');
    await clickTextButton(p, /Stop B/, 'No link (standalone)');
    await address(p).fill('');
    await replacePeople(p, profile, 'Proposer ' + profile);
    await save(p);
    v = await facts(p);
    assert.deepEqual(venueOf(v, cfg.booking_id), { location_id: null, address_text: null });
    assert.equal(recordOf(v, cfg.booking_id).schedule_item_id, null);
    assert.deepEqual(peopleOf(v, cfg.booking_id), []);
    record(profile, 'explicit unlink and empty Person selection clear booking facts without changing shared places');
    await p.getByRole('button', { name: 'New booking', exact: true }).click();
    await title(p).fill('Native new Parking');
    await chooseType(p, 'Parking');
    await save(p, 'Add');
    v = await facts(p);
    const made = v.transport.booking_view.bookings.find((b) => b.record.title === 'Native new Parking');
    assert.equal(made.record.type, 'parking');
    assert.equal(made.dates.start_date, null);
    assert.equal(made.record.starts_at, null);
    assert.deepEqual(peopleOf(v, made.record.id), []);
    assert.ok(v.planner.state.days.every((d) => d.civil_day !== null));
    assert.equal(timingOf(v, made.record.id).timing.intent.start.date.kind, 'unspecified');
    assert.equal(timingOf(v, made.record.id).timing.intent.end.date.kind, 'unspecified');
    record(profile, 'actual new Parking stays undated and unassigned without invented clocks');
    await open(p, 'Retained linked booking');
    await expect(dialog(p).getByRole('button', { name: 'Retained venue (in Trash)', exact: true })).toBeVisible();
    await expect(dialog(p).getByRole('button', { name: /Retained stop.*in Trash/ })).toBeVisible();
    await dialog(p).locator('textarea').fill('Only retained note');
    await save(p);
    v = await facts(p);
    assert.equal(venueOf(v, cfg.retained_id).location_id, cfg.places[2]);
    assert.equal(recordOf(v, cfg.retained_id).schedule_item_id, cfg.stops[2]);
    record(profile, 'actual forms show retained Trash choices and a note-only save preserves both links');
    await open(p, 'Retained linked booking');
    await clickTextButton(p, 'Retained venue (in Trash)', '—');
    await clickTextButton(p, /Retained stop.*in Trash/, 'No link (standalone)');
    await address(p).fill('');
    await save(p);
    v = await facts(p);
    assert.deepEqual(venueOf(v, cfg.retained_id), { location_id: null, address_text: null });
    assert.equal(recordOf(v, cfg.retained_id).schedule_item_id, null);
    record(profile, 'retained links can be explicitly removed through the actual form');
    await open(p, 'Existing ordinary booking');
    await address(p).fill('Lost direct reply');
    ctl.failure = 'save-drop';
    await dialog(p).getByRole('button', { name: 'Update', exact: true }).click();
    await expect.poll(async () => (await snap(p)).rows.length).toBe(1);
    await expect(dialog(p).getByRole('button', { name: 'Update', exact: true })).toBeEnabled();
    assert.equal(ctl.failure, null);
    const sent = ctl.saves,
      retained = (await snap(p)).rows[0];
    assert.equal(retained.schemaVersion, 11);
    await save(p);
    assert.equal(ctl.saves, sent);
    record(profile, 'lost committed save reply retries the exact original without executing twice');
    await open(p, 'Existing ordinary booking');
    await address(p).fill('Cold direct reply');
    ctl.failure = 'save-drop';
    await dialog(p).getByRole('button', { name: 'Update', exact: true }).click();
    await expect.poll(async () => (await snap(p)).rows.length).toBe(1);
    await expect(dialog(p).getByRole('button', { name: 'Update', exact: true })).toBeEnabled();
    assert.equal(ctl.failure, null);
    const coldSent = ctl.saves;
    await boot(p, profile, 'owner');
    await recover(p);
    assert.equal(ctl.saves, coldSent);
    assert.equal(venueOf(await facts(p), cfg.booking_id).address_text, 'Cold direct reply');
    record(profile, 'cold planner recovery checks a committed original and fully refreshes without a duplicate');
    await open(p, 'Existing ordinary booking');
    await address(p).fill('Must stay unsent');
    ctl.failure = 'save-block';
    await dialog(p).getByRole('button', { name: 'Update', exact: true }).click();
    await expect.poll(async () => (await snap(p)).rows.length).toBe(1);
    await expect(dialog(p).getByRole('button', { name: 'Update', exact: true })).toBeEnabled();
    assert.equal(ctl.failure, null);
    const pending = (await snap(p)).rows[0];
    const exported = await invoke(p, 'exported');
    assert.ok(JSON.stringify(exported).includes(pending.id));
    const beforeFlush = ctl.saves;
    await invoke(p, 'flush');
    assert.equal(ctl.saves, beforeFlush);
    record(profile, 'an unsent v3 timing original remains exportable and generic background flush does not replay it');
    await boot(p, profile, 'owner', true);
    await p.getByRole('button', { name: 'Cancel original booking save…', exact: true }).click();
    ctl.failure = 'cancel-drop';
    await p.getByRole('button', { name: 'Confirm cancellation', exact: true }).click();
    await expect(p.getByRole('button', { name: 'Retry original cancellation', exact: true })).toBeEnabled();
    await boot(p, profile, 'owner');
    await recover(p, 'Retry original cancellation');
    assert.equal(venueOf(await facts(p), cfg.booking_id).address_text, 'Cold direct reply');
    record(profile, 'lost cancellation finishes after a new sign-in without publishing the unsent edit');
    await open(p, 'Existing ordinary booking');
    await address(p).fill('Stale must not publish');
    await invoke(p, 'appendDay');
    await dialog(p).getByRole('button', { name: 'Update', exact: true }).click();
    await expect.poll(async () => (await snap(p)).rows.length).toBe(1);
    await expect(dialog(p).getByRole('button', { name: 'Update', exact: true })).toBeEnabled();
    assert.equal(ctl.failure, null);
    assert.equal(venueOf(await facts(p), cfg.booking_id).address_text, 'Cold direct reply');
    await boot(p, profile, 'owner');
    await p.getByRole('button', { name: 'Cancel original booking save…', exact: true }).click();
    await p.getByRole('button', { name: 'Confirm cancellation', exact: true }).click();
    await expect.poll(async () => (await snap(p)).rows.length).toBe(0);
    record(profile, 'stale opening is refused as a whole and remains cancellable without automatic rebase');
    const child = await makePage(profile, 'child'),
      cp = child.page;
    await boot(cp, profile, 'child', true);
    const propose = async (text) => {
      await open(cp, 'Existing ordinary booking');
      await address(cp).fill(text);
      await setTiming(
        cp,
        'UTC',
        event(
          'civil',
          '2027-12-15',
          text.startsWith('Proposed')
            ? '11:00:00.333333'
            : text.startsWith('Rejected')
              ? '12:00:00.444444'
              : '13:00:00.555555',
          '+00:00'
        )
      );
      await save(cp, 'Submit proposal');
    };
    await propose('Proposed full address');
    assert.equal(venueOf(await facts(cp), cfg.booking_id).address_text, 'Cold direct reply');
    record(profile, 'actual proposer form submits a complete proposal without overlaying published facts');
    await boot(p, profile, 'owner');
    await p.getByRole('button', { name: 'Family booking proposals', exact: true }).click();
    await p.getByRole('button', { name: 'View full proposal', exact: true }).click();
    await expect(p.getByLabel('Proposed Saved place and address', { exact: true })).toContainText(
      'Proposed full address'
    );
    await expect(p.getByLabel('Proposed timing', { exact: true })).toContainText('11:00:00.333333');
    await p.screenshot({ path: path.join(output, profile + '-timing-review.png') });
    ctl.failure = 'review-drop';
    await p.getByRole('button', { name: 'Approve full proposal', exact: true }).click();
    await expect(p.getByRole('button', { name: 'Retry original review', exact: true })).toBeEnabled();
    const decided = ctl.reviews;
    await invoke(p, 'flush');
    assert.equal(ctl.reviews, decided);
    assert.ok((await snap(p)).rows.some((r) => r.schemaVersion === 12));
    await boot(p, profile, 'owner');
    await recover(p, 'Check original review result');
    await expect(p.getByRole('dialog')).toHaveCount(0, { timeout: 20000 });
    await expect(p.getByRole('button', { name: 'Family booking proposals', exact: true })).toBeVisible();
    await open(p, 'Existing ordinary booking');
    await expect(address(p)).toHaveValue('Proposed full address');
    await dialog(p).getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(ctl.reviews, decided);
    assert.ok(recordOf(await facts(p), cfg.booking_id).starts_at.includes('11:00:00.333333'));
    assert.equal(venueOf(await facts(p), cfg.booking_id).address_text, 'Proposed full address');
    record(profile, 'actual full review shows readable venue and retries a lost approval without deciding twice');
    await boot(cp, profile, 'child');
    await propose('Rejected full address');
    await boot(p, profile, 'owner');
    await p.getByRole('button', { name: 'Family booking proposals', exact: true }).click();
    await p.getByRole('button', { name: 'View full proposal', exact: true }).click();
    await p.getByRole('button', { name: 'Reject full proposal', exact: true }).click();
    await expect(p.getByRole('dialog')).toHaveCount(0, { timeout: 20000 });
    await expect(p.getByRole('button', { name: 'Family booking proposals', exact: true })).toBeVisible();
    assert.equal(venueOf(await facts(p), cfg.booking_id).address_text, 'Proposed full address');
    record(profile, 'actual full rejection preserves every published ordinary field');
    await boot(cp, profile, 'child');
    await propose('Withdraw entire proposal');
    await boot(cp, profile, 'child', true);
    await cp.getByRole('button', { name: 'Family booking proposals', exact: true }).click();
    await cp.getByRole('button', { name: 'Withdraw my proposal…', exact: true }).click();
    child.control.failure = 'cancel-drop';
    await cp.getByRole('button', { name: 'Confirm proposal withdrawal', exact: true }).click();
    await expect(cp.getByRole('button', { name: 'Confirm proposal withdrawal', exact: true })).toBeEnabled();
    await cp.getByRole('button', { name: 'Confirm proposal withdrawal', exact: true }).click();
    await expect(cp.getByRole('dialog')).toHaveCount(0, { timeout: 20000 });
    await expect(cp.getByRole('button', { name: 'Family booking proposals', exact: true })).toBeVisible();
    assert.equal(venueOf(await facts(cp), cfg.booking_id).address_text, 'Proposed full address');
    record(profile, 'new-sign-in author withdrawal recovers a lost reply without publishing the proposal');
    const after = await snap(p);
    assert.deepEqual(
      after.journal.find((e) => e.id === oldEntry.id),
      oldEntry
    );
    assert.deepEqual(
      after.journal.find((e) => e.id === oldEntry2.id),
      oldEntry2
    );
    assert.equal(after.meta.familyBookingCreationArchive.format, 'family.original-command-archive.v8');
    assert.ok(after.reviewJournal.some((e) => e.row.schemaVersion === 12));
    assert.ok(after.journal.some((e) => e.row.schemaVersion === 11));
    assert.deepEqual(after.failures, []);
    assert.deepEqual((await snap(cp)).failures, []);
    record(profile, 'mixed v1/v2/v3 original rows, hashes and proofs remain exact in real IndexedDB');
    await p.screenshot({ path: path.join(output, profile + '-ordinary-review.png') });
    await child.context.close();
    await owner.context.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(outside, []);
  const afterDigest = createHash('sha256');
  for (const file of files) {
    afterDigest.update(file + '\0');
    afterDigest.update(await readFile(path.join(root, file)));
  }
  assert.equal(afterDigest.digest('hex'), applicationInputsSha256, 'Application inputs changed during acceptance');
  const proof = {
    format: 'family-timed-booking-browser-proof.v1',
    passed: cases.length,
    failed: 0,
    skipped: 0,
    actual_native_desktop_phone: true,
    real_Auth_TOTP_PostgREST: true,
    real_IndexedDB: true,
    real_Web_Locks: true,
    default_App_bootstrap: false,
    service_worker: false,
    official_mobile: false,
    normal_startup_admission: false,
    hosted_mutations: 0,
    candidate_schema: 221,
    cases,
    faults,
    applicationInputsSha256,
    sources,
  };
  await writeFile(path.join(output, 'browser-proof.json'), JSON.stringify(proof, null, 2) + '\n');
} catch (error) {
  await writeFile(
    path.join(output, 'browser-failure-private.json'),
    JSON.stringify({ message: error.message, stack: error.stack, cases, counters, errors, outside, faults }, null, 2)
  );
  if (browser)
    for (const context of browser.contexts())
      for (const page of context.pages()) {
        await writeFile(
          path.join(output, 'failure-' + browser.contexts().indexOf(context) + '.html'),
          await page.content()
        ).catch(() => {});
        await page
          .screenshot({ path: path.join(output, 'failure-' + browser.contexts().indexOf(context) + '.png') })
          .catch(() => {});
      }
  throw error;
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}

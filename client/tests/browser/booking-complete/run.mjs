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
assert.match(input ?? '', /^\/private\/tmp\/family-booking-complete-browser-[^/]+\/browser-fixture-private\.json$/);
assert.equal(await realpath(input), input);
const info = await stat(input);
assert.equal(info.uid, process.getuid());
assert.equal(info.mode & 0o077, 0);
const f = JSON.parse(await readFile(input, 'utf8')),
  output = path.dirname(input);
assert.equal(f.format, 'family-booking-complete-browser-fixture.v1');
assert.equal(f.schema, 230);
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
  'client/tests/browser/booking-complete/fixture.tsx',
  'client/tests/browser/booking-complete/index.html',
  'client/tests/browser/booking-complete/run.mjs',
  'supabase/tests/booking_complete_browser.py',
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
    rolldownOptions: { input: path.join(client, 'tests/browser/booking-complete/index.html') },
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
  page.evaluate(async ({ method, args }) => globalThis.completeBooking[method](...args), { method, args });
const snap = (p) => invoke(p, 'snapshot'),
  facts = (p) => invoke(p, 'facts');
const login = (a) => ({ email: a.email, password: a.password, factor: a.factor, code: code(a.secret) });
const config = (profile, role) => {
  const c = f.actors[profile],
    a = c[role];
  return { ...c.config, user_id: a.id, family_id: a.family, person_id: a.person };
};
const boot = async (page, profile, role, signin = false) => {
  await page.goto(site + '/tests/browser/booking-complete/index.html');
  await page.waitForFunction(() => globalThis.completeBooking?.ready, undefined, { timeout: 45000 });
  await invoke(page, 'boot', config(profile, role), signin ? login(f.actors[profile][role]) : undefined);
  await expect(page.getByRole('button', { name: 'New booking', exact: true })).toBeVisible({ timeout: 30000 });
};
const dialog = (p) =>
  p.getByRole('dialog').filter({ has: p.locator('input[placeholder="e.g. Lufthansa LH123, Hotel Adlon, ..."]') });
const title = (p) => p.getByPlaceholder('e.g. Lufthansa LH123, Hotel Adlon, ...');
const address = (p) => dialog(p).getByLabel('Reservation address', { exact: true });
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
      if (/\/save_family_booking_unit_v[1-6]$/.test(url.pathname)) {
        control.saves++;
        control.commands.push(body.p_command);
        kind = 'save';
      }
      if (/\/review_family_booking_unit_v[1-6]$/.test(url.pathname)) {
        control.reviews++;
        kind = 'review';
      }
      if (/\/get_family_booking_unit_(?:review_)?outcome_v[1-6]$/.test(url.pathname) && body.p_cancel === true) {
        control.cancels++;
        kind = 'cancel';
      }
      if (url.pathname.endsWith('/get_family_complete_planner_view_v6')) kind = 'refresh';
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

const select = (p, label, value) => dialog(p).getByLabel(label, { exact: true }).selectOption(value);
const venueSet = async (p, location, addressText) => {
  await select(p, 'Booking venue choice', 'set');
  if (location !== undefined) await select(p, 'Booking saved lodging', location);
  if (addressText !== undefined) await address(p).fill(addressText);
};
const acknowledge = (p) =>
  dialog(p)
    .getByRole('checkbox', { name: /I understand this place is used by/ })
    .check();
const stays = (v) => v.lodgings.stays;
const stayOf = (v, bid) => stays(v).find((s) => s.booking?.record.id === bid);
const details = (v, bid) => v.transport.booking_view.bookings.find((b) => b.record.id === bid);
const newHotel = async (p, name) => {
  await p.getByRole('button', { name: 'New booking', exact: true }).click();
  await title(p).fill(name);
  await chooseType(p, 'Accommodation');
  await expect(dialog(p).getByLabel('Hotel publication')).toBeVisible();
};
const stayChoice = async (p, cfg, kind = 'create') => {
  await select(p, 'Stay choice', kind);
  await dialog(p).getByRole('button', { name: 'Use the booking lodging for this stay', exact: true }).click();
  await select(p, 'Stay date choice', 'trip_days');
  await select(p, 'Stay arrival day', cfg.days[0]);
  await select(p, 'Stay departure day', cfg.days[2]);
  await dialog(p).getByLabel('Stay check-in time', { exact: true }).fill('15:00:59');
  await dialog(p).getByLabel('Stay check-in window end', { exact: true }).fill('01:30:09');
  await dialog(p).getByLabel('Check-in window ends the next day', { exact: true }).check();
  await dialog(p).getByLabel('Stay check-out time', { exact: true }).fill('11:00:13');
  await dialog(p).getByLabel('Stay time zone', { exact: true }).fill('America/New_York');
  await dialog(p).getByLabel('Stay notes', { exact: true }).fill('Independent stay guidance');
  await select(p, 'Arrival stop choice', 'ensure');
};
const createPlace = async (p, name) => {
  await select(p, 'Saved place choice', 'create_manual');
  await dialog(p).getByLabel('New lodging name', { exact: true }).fill(name);
  await dialog(p).getByLabel('New saved-place address', { exact: true }).fill('Shared lodging address');
};
const conversionDialog = (p) => p.getByRole('dialog', { name: 'Convert saved booking', exact: true });
const beginConversion = async (p, name, reason = 'The Family chose a different booking category') => {
  await open(p, name);
  await dialog(p).getByRole('button', { name: 'Convert saved booking…', exact: true }).click();
  await expect(conversionDialog(p).getByLabel('New booking type', { exact: true })).toBeVisible();
  await conversionDialog(p).getByLabel('Reason for conversion', { exact: true }).fill(reason);
};
const convert = async (p, label = 'Convert booking') => {
  await conversionDialog(p).getByRole('button', { name: label, exact: true }).click();
  await expect(conversionDialog(p)).toHaveCount(0, { timeout: 25000 });
  await expect(dialog(p)).toHaveCount(0);
};
const conversionVenue = async (p, text) => {
  const d = conversionDialog(p);
  await d.getByLabel('Booking venue choice', { exact: true }).selectOption('set');
  await d.getByLabel('Booking address', { exact: true }).fill(text);
};
const conversionProposal = async (p, reason) => {
  await beginConversion(p, 'Existing hotel', reason);
  const d = conversionDialog(p);
  await d.getByLabel('Conversion publication', { exact: true }).selectOption('propose');
  await d.getByRole('button', { name: 'Submit conversion proposal', exact: true }).click();
  await expect(d.getByRole('alert')).toContainText('explicitly');
  assert.equal((await snap(p)).rows.length, 0);
  await d.getByLabel('Booking venue choice', { exact: true }).selectOption('set');
  await convert(p, 'Submit conversion proposal');
};
async function conversionCases({ profile, p, cp, ctl, child, cfg }) {
  await boot(p, profile, 'owner');
  const before = await facts(p),
    originalStay = stayOf(before, cfg.outbound);
  assert.ok(
    originalStay?.arrival,
    JSON.stringify({
      outbound: cfg.outbound,
      stays: stays(before).map((s) => ({
        stay: s.calendar.stay_id,
        booking: s.booking?.record.id,
        arrival: s.arrival,
      })),
    })
  );
  await open(p, 'Conversion hotel');
  await title(p).fill('Guarded unsaved title');
  const guardSaves = ctl.saves,
    guardRecord = recordOf(await facts(p), cfg.outbound);
  await dialog(p).getByRole('button', { name: 'Create expense', exact: true }).click();
  await expect(p.getByText(/No partial hotel save/).last()).toBeVisible();
  assert.equal(ctl.saves, guardSaves);
  assert.equal((await snap(p)).rows.length, 0);
  assert.deepEqual(recordOf(await facts(p), cfg.outbound), guardRecord);
  await dialog(p)
    .locator('input[type="file"]')
    .setInputFiles({
      name: 'synthetic.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Synthetic booking attachment'),
    });
  if (profile === 'phone') await dialog(p).getByRole('button', { name: 'Update', exact: true }).click();
  assert.equal(ctl.saves, guardSaves);
  assert.equal((await snap(p)).rows.length, 0);
  assert.deepEqual(recordOf(await facts(p), cfg.outbound), guardRecord);
  assert.equal((await snap(p)).legacyCalls, 0);
  record(
    profile,
    'file and expense actions refuse the whole unit without saving header edits or invoking a legacy writer'
  );
  await boot(p, profile, 'owner');
  await open(p, 'Conversion hotel');
  await title(p).fill('Unsaved parent booking title');
  await dialog(p).getByRole('button', { name: 'Convert saved booking…', exact: true }).click();
  await expect(conversionDialog(p).getByLabel('Booking title', { exact: true })).toHaveValue('Conversion hotel');
  await conversionDialog(p).getByRole('button', { name: 'Return to booking edits', exact: true }).click();
  await expect(title(p)).toHaveValue('Unsaved parent booking title');
  assert.equal(recordOf(await facts(p), cfg.outbound).title, 'Conversion hotel');
  record(profile, 'conversion starts from saved facts and returning preserves unsaved native parent edits');
  await dialog(p).getByRole('button', { name: 'Convert saved booking…', exact: true }).click();
  let d = conversionDialog(p);
  await expect(d.getByLabel('New booking type', { exact: true })).toBeVisible();
  await d
    .getByLabel('Reason for conversion', { exact: true })
    .fill('Replace the reservation category, keep the independent stay');
  let sent = ctl.saves;
  await d.getByRole('button', { name: 'Convert booking', exact: true }).click();
  await expect(d.getByRole('alert')).toContainText('Choose or clear the legacy booking venue explicitly');
  assert.equal(ctl.saves, sent);
  assert.equal((await snap(p)).rows.length, 0);
  await conversionVenue(p, 'Independent converted venue');
  await d.getByRole('button', { name: 'Convert booking', exact: true }).click();
  await expect(d.getByRole('alert')).toContainText('Explicitly detach the linked stay');
  assert.equal(ctl.saves, sent);
  record(profile, 'legacy venue and linked stay require explicit choices before any journal or partial write');
  await d.getByLabel('Stay relationship', { exact: true }).selectOption('unlink');
  await d.getByLabel('New booking type', { exact: true }).selectOption('event');
  await d.getByLabel('Booking title', { exact: true }).fill('Converted event');
  await d.getByLabel('Booking status', { exact: true }).selectOption('confirmed');
  await d.getByLabel('Confirmation code', { exact: true }).fill('FAMILY-229');
  await d.getByLabel('Booking website', { exact: true }).fill('https://example.invalid/family-booking');
  await d.getByLabel('Booking notes', { exact: true }).fill('Complete independent booking note');
  await d.getByRole('checkbox', { name: 'Proposer ' + profile, exact: true }).check();
  ctl.failure = 'save-drop';
  await d.getByRole('button', { name: 'Convert booking', exact: true }).click();
  await expect.poll(async () => (await snap(p)).rows.length).toBe(1);
  await expect(d.getByRole('button', { name: 'Convert booking', exact: true })).toBeEnabled();
  assert.equal((await snap(p)).rows[0].schemaVersion, 17);
  sent = ctl.saves;
  await convert(p);
  assert.equal(ctl.saves, sent);
  let v = await facts(p),
    r = recordOf(v, cfg.outbound);
  assert.equal(r.type, 'event');
  assert.equal(r.title, 'Converted event');
  assert.equal(r.status, 'confirmed');
  assert.equal(r.confirmation_code, 'FAMILY-229');
  assert.equal(r.url, 'https://example.invalid/family-booking');
  assert.equal(r.notes, 'Complete independent booking note');
  assert.equal(r.starts_at, recordOf(before, cfg.outbound).starts_at);
  assert.deepEqual(r.metadata, recordOf(before, cfg.outbound).metadata);
  assert.deepEqual(peopleOf(v, cfg.outbound), [f.actors[profile].child.person]);
  assert.equal(stayOf(v, cfg.outbound), undefined);
  const detached = stays(v).find((s) => s.calendar.stay_id === originalStay.calendar.stay_id);
  assert.deepEqual(detached.fields, originalStay.fields);
  assert.deepEqual(
    { ...detached.calendar, stay_revision: 0, trip_revision: 0 },
    { ...originalStay.calendar, stay_revision: 0, trip_revision: 0 }
  );
  assert.deepEqual(detached.arrival, originalStay.arrival);
  record(
    profile,
    'outbound conversion saves every header and traveler once, retains legacy microseconds and detaches an unchanged stay/arrival after a lost reply'
  );
  await open(p, 'Converted event');
  await title(p).fill('Edited converted event');
  await save(p);
  v = await facts(p);
  assert.equal(recordOf(v, cfg.outbound).starts_at, r.starts_at);
  assert.deepEqual(recordOf(v, cfg.outbound).metadata, r.metadata);
  record(profile, 'native ordinary editing after conversion preserves original metadata and exact legacy clocks');

  await boot(cp, profile, 'child');
  const inboundBefore = await facts(cp);
  await beginConversion(cp, 'Conversion event', 'Stay near the event with explicit dates and guidance');
  d = conversionDialog(cp);
  await d.getByLabel('Conversion publication', { exact: true }).selectOption('propose');
  await d.getByLabel('Booking title', { exact: true }).fill('Converted hotel');
  await d.getByLabel('Visit relationship', { exact: true }).selectOption('set');
  await d.getByLabel('Booking visit', { exact: true }).selectOption('');
  await d.getByLabel('Saved place choice', { exact: true }).selectOption('create_manual');
  await d.getByLabel('New lodging name', { exact: true }).fill('Conversion manual lodging');
  await d.getByLabel('New saved-place address', { exact: true }).fill('Saved place address separate from booking');
  await d.getByLabel('Reservation address', { exact: true }).fill('Conversion reservation address');
  await d.getByLabel('Stay choice', { exact: true }).selectOption('create');
  await d.getByRole('button', { name: 'Use the booking lodging for this stay', exact: true }).click();
  await d.getByLabel('Stay date choice', { exact: true }).selectOption('trip_days');
  await d.getByLabel('Stay arrival day', { exact: true }).selectOption(cfg.days[0]);
  await d.getByLabel('Stay departure day', { exact: true }).selectOption(cfg.days[2]);
  await d.getByLabel('Stay check-in time', { exact: true }).fill('15:02:03');
  await d.getByLabel('Stay check-in window end', { exact: true }).fill('01:12:13');
  await d.getByLabel('Check-in window ends the next day', { exact: true }).check();
  await d.getByLabel('Stay check-out time', { exact: true }).fill('11:22:33');
  await d.getByLabel('Stay time zone', { exact: true }).fill('America/New_York');
  await d.getByLabel('Stay notes', { exact: true }).fill('Conversion independent stay guidance');
  await d.getByLabel('Arrival stop choice', { exact: true }).selectOption('ensure');
  await d.getByRole('checkbox', { name: /^(Replace legacy timing|Change timing)$/ }).check();
  if (await d.getByLabel('Reason for replacing legacy timing', { exact: true }).count())
    await d
      .getByLabel('Reason for replacing legacy timing', { exact: true })
      .fill('Family confirmed these civil booking clocks');
  await d.getByLabel('Booking time zone', { exact: true }).fill('UTC');
  for (const [name, date, time] of [
    ['Booking start', '2027-04-02', '23:20:01.123456'],
    ['Booking end', '2027-04-03', '01:30:02.654321'],
  ]) {
    const clock = d.getByRole('group', { name, exact: true });
    await clock.getByLabel('Date basis', { exact: true }).selectOption('civil');
    await clock.getByLabel('Calendar date', { exact: true }).fill(date);
    await clock.getByLabel('Local time', { exact: true }).fill(time);
    await clock.getByLabel('UTC offset', { exact: true }).fill('+00:00');
  }
  await d.getByRole('checkbox', { name: 'Owner ' + profile, exact: true }).check();
  await d.getByRole('checkbox', { name: 'Proposer ' + profile, exact: true }).check();
  await cp.screenshot({ path: path.join(output, profile + '-complete-conversion-editor.png') });
  await convert(cp, 'Submit conversion proposal');
  v = await facts(cp);
  assert.deepEqual(recordOf(v, cfg.inbound), recordOf(inboundBefore, cfg.inbound));
  assert.equal(stayOf(v, cfg.inbound), undefined);
  assert.ok(!v.booking_references.locations.some((l) => l.name === 'Conversion manual lodging'));
  record(
    profile,
    'inbound proposal with header, clocks, lodging, stay, arrival and travelers produces no published overlay or child records'
  );
  await boot(p, profile, 'owner');
  await p.getByRole('button', { name: 'Family booking proposals', exact: true }).click();
  await p.getByRole('button', { name: 'View full proposal', exact: true }).click();
  await expect(p.getByLabel('Booking type conversion', { exact: true })).toContainText('event → hotel');
  await expect(p.getByLabel('Proposed conversion venue', { exact: true })).toContainText(
    'Conversion reservation address'
  );
  await expect(p.getByLabel('Proposed timing', { exact: true })).toContainText('654321');
  await expect(p.getByLabel('Proposed linked stay', { exact: true })).toContainText(
    'Conversion independent stay guidance'
  );
  await expect(p.getByLabel('Shared lodging change', { exact: true })).toContainText('Conversion manual lodging');
  await p.screenshot({ path: path.join(output, profile + '-complete-conversion-review.png') });
  ctl.failure = 'review-drop';
  await p.getByRole('button', { name: 'Approve full proposal', exact: true }).click();
  await expect(p.getByRole('button', { name: 'Retry original review', exact: true })).toBeEnabled();
  assert.ok((await snap(p)).rows.some((r) => r.schemaVersion === 18));
  sent = ctl.reviews;
  await invoke(p, 'flush');
  assert.equal(ctl.reviews, sent);
  await boot(p, profile, 'owner');
  await recover(p, 'Check original review result');
  assert.equal(ctl.reviews, sent);
  v = await facts(p);
  r = recordOf(v, cfg.inbound);
  assert.equal(r.type, 'hotel');
  assert.equal(r.title, 'Converted hotel');
  assert.ok(r.starts_at.includes('23:20:01.123456'));
  assert.ok(r.ends_at.includes('01:30:02.654321'));
  const hotelStay = stayOf(v, cfg.inbound);
  assert.equal(hotelStay.location.name, 'Conversion manual lodging');
  assert.ok(hotelStay.arrival);
  assert.equal(hotelStay.fields.check_in_time, '15:02:03');
  assert.equal(hotelStay.fields.check_in_window_end_day_offset, 1);
  assert.equal(hotelStay.fields.check_out_time, '11:22:33');
  assert.equal(hotelStay.fields.time_zone, 'America/New_York');
  assert.deepEqual(peopleOf(v, cfg.inbound), [f.actors[profile].owner.person, f.actors[profile].child.person].sort());
  record(
    profile,
    'actual conversion review and schema18 cold recovery commit precise overnight clocks and all hotel companions exactly once'
  );
  await open(p, 'Converted hotel');
  await title(p).fill('Edited converted hotel');
  await save(p);
  v = await facts(p);
  assert.equal(recordOf(v, cfg.inbound).starts_at, r.starts_at);
  assert.equal(recordOf(v, cfg.inbound).ends_at, r.ends_at);
  assert.equal(stayOf(v, cfg.inbound).calendar.stay_id, hotelStay.calendar.stay_id);
  record(
    profile,
    'native hotel header editing after conversion preserves classified microseconds and linked stay identity'
  );

  await boot(cp, profile, 'child');
  await conversionProposal(cp, 'Reject this whole conversion');
  await boot(p, profile, 'owner');
  await p.getByRole('button', { name: 'Family booking proposals', exact: true }).click();
  await p.getByRole('button', { name: 'View full proposal', exact: true }).click();
  await p.getByRole('button', { name: 'Reject full proposal', exact: true }).click();
  await expect(p.getByRole('dialog')).toHaveCount(0, { timeout: 20000 });
  assert.equal(recordOf(await facts(p), cfg.booking_id).type, 'hotel');
  record(profile, 'conversion rejection keeps the full published hotel unchanged');
  await boot(cp, profile, 'child');
  await conversionProposal(cp, 'Withdraw this whole conversion');
  await boot(cp, profile, 'child', true);
  await cp.getByRole('button', { name: 'Family booking proposals', exact: true }).click();
  await cp.getByRole('button', { name: 'Withdraw my proposal…', exact: true }).click();
  child.control.failure = 'cancel-drop';
  await cp.getByRole('button', { name: 'Confirm proposal withdrawal', exact: true }).click();
  await expect(cp.getByRole('button', { name: 'Confirm proposal withdrawal', exact: true })).toBeEnabled();
  await cp.getByRole('button', { name: 'Confirm proposal withdrawal', exact: true }).click();
  await expect(cp.getByRole('dialog')).toHaveCount(0, { timeout: 20000 });
  assert.equal(recordOf(await facts(cp), cfg.booking_id).type, 'hotel');
  record(
    profile,
    'later-sign-in conversion withdrawal recovers an actual lost cancellation response without publishing'
  );

  await boot(p, profile, 'owner');
  await beginConversion(p, 'Existing hotel');
  await conversionDialog(p).getByLabel('Booking venue choice', { exact: true }).selectOption('set');
  ctl.failure = 'save-block';
  await conversionDialog(p).getByRole('button', { name: 'Convert booking', exact: true }).click();
  await expect.poll(async () => (await snap(p)).rows.length).toBe(1);
  await expect(conversionDialog(p).getByRole('button', { name: 'Convert booking', exact: true })).toBeEnabled();
  sent = ctl.saves;
  await invoke(p, 'flush');
  assert.equal(ctl.saves, sent);
  assert.ok(JSON.stringify(await invoke(p, 'exported')).includes((await snap(p)).rows[0].id));
  await boot(p, profile, 'owner', true);
  await cancelRetained(p);
  assert.equal(recordOf(await facts(p), cfg.booking_id).type, 'hotel');
  record(
    profile,
    'an unsent conversion remains exportable, is never background replayed and is cancellable after later sign-in'
  );
  await beginConversion(p, 'Existing hotel');
  await conversionDialog(p).getByLabel('Booking venue choice', { exact: true }).selectOption('set');
  await invoke(p, 'appendDay');
  await conversionDialog(p).getByRole('button', { name: 'Convert booking', exact: true }).click();
  await expect.poll(async () => (await snap(p)).rows.length).toBe(1);
  await expect(conversionDialog(p).getByRole('button', { name: 'Convert booking', exact: true })).toBeEnabled();
  assert.equal(recordOf(await facts(p), cfg.booking_id).type, 'hotel');
  await boot(p, profile, 'owner');
  await cancelRetained(p);
  record(profile, 'stale conversion observation refuses the complete unit and preserves exact cancellable original');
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
    let v = await facts(p),
      m = await snap(p);
    assert.ok(m.locks);
    assert.equal(m.days.length, 7);
    assert.ok(m.days.every((d) => d.date === null));
    assert.equal(venueOf(v, cfg.booking_id), null);
    assert.equal(stayOf(v, cfg.booking_id), undefined);
    record(profile, 'real password/TOTP sign-in loads coherent schema230 with an undated unclassified hotel');
    const prior = [];
    for (const [i, past] of f.actors[profile].prior.entries()) {
      const row = {
        id: past.command.operation_id,
        tripId: m.nativeTrip,
        method: 'POST',
        url: '/trips/' + cfg.trip_id + '/family/booking-unit/commands',
        body: { format: 'family.booking-unit-intent.v' + (i + 1), source_url: f.api, command: past.command },
        createdAt: Date.now(),
        status: 'pending',
        attempts: 0,
        lastError: null,
        retentionPolicy: 'family-original-v1',
        schemaVersion: 7 + 2 * i,
        buildVersion: 'earlier-hotel-browser',
      };
      prior.push(await invoke(p, 'seedPrior', row, past.proof));
    }
    record(profile, 'real historical v1-v4 cancellations seed immutable originals beside v5');
    await open(p, 'Existing hotel');
    await venueSet(p, '', 'Reservation-only address');
    await replacePeople(p, profile, 'Owner ' + profile, 'Proposer ' + profile);
    await save(p);
    v = await facts(p);
    assert.deepEqual(venueOf(v, cfg.booking_id), { location_id: null, address_text: 'Reservation-only address' });
    assert.equal(stayOf(v, cfg.booking_id), undefined);
    assert.equal(details(v, cfg.booking_id).dates.start_date, null);
    assert.deepEqual(peopleOf(v, cfg.booking_id), [f.actors[profile].child.person]);
    record(profile, 'independent booking address and Person selection save without inventing dates or a stay');
    await newHotel(p, 'Browser manual hotel');
    await createPlace(p, 'Browser manual lodging');
    await save(p, 'Add');
    v = await facts(p);
    const bid = v.transport.booking_view.bookings.find((b) => b.record.title === 'Browser manual hotel').record.id;
    let location = venueOf(v, bid).location_id;
    assert.equal(details(v, bid).dates.start_date, null);
    assert.equal(stayOf(v, bid), undefined);
    assert.equal(v.booking_references.locations.find((l) => l.id === location).latitude, null);
    assert.deepEqual(peopleOf(v, bid), []);
    record(
      profile,
      'new native hotel and manual saved lodging commit atomically with unknown pins, no stay and no dates'
    );
    await open(p, 'Browser manual hotel');
    await stayChoice(p, cfg);
    await p.screenshot({ path: path.join(output, profile + '-hotel-guidance-editor.png') });
    await save(p);
    v = await facts(p);
    let s = stayOf(v, bid);
    assert.equal(s.calendar.dates.kind, 'trip_days');
    assert.equal(s.calendar.dates.arrival.civil_day, null);
    assert.ok(s.arrival);
    const stayId = s.calendar.stay_id,
      arrivalId = s.arrival.id;
    record(
      profile,
      'native hotel creates a numbered undated stay and owned arrival with full seconds, window and zone'
    );
    await open(p, 'Browser manual hotel');
    await dialog(p).getByLabel('Reservation end date', { exact: true }).fill('2027-12-20');
    await venueSet(p, undefined, 'Independent dated reservation');
    await save(p);
    v = await facts(p);
    assert.equal(details(v, bid).dates.end_date, '2027-12-20');
    assert.equal(details(v, bid).dates.start_date, null);
    assert.equal(stayOf(v, bid).calendar.dates.arrival.civil_day, null);
    assert.ok(!('dates' in ctl.commands.at(-1).hotel));
    record(profile, 'end-only reservation dates stay independent of numbered stay dates and arrival');
    const saved = ctl.saves;
    await boot(p, profile, 'owner');
    assert.equal(ctl.saves, saved);
    assert.equal(stayOf(await facts(p), bid).calendar.stay_id, stayId);
    record(profile, 'reload preserves complete hotel facts without replay');
    await open(p, 'Browser manual hotel');
    await select(p, 'Stay choice', 'update');
    await dialog(p).getByLabel('Stay check-out time', { exact: true }).fill('12:00:00');
    await save(p);
    v = await facts(p);
    s = stayOf(v, bid);
    assert.equal(s.fields.check_in_time, '15:00:59');
    assert.equal(s.fields.check_in_window_end, '01:30:09');
    assert.equal(s.fields.check_in_window_end_day_offset, 1);
    assert.equal(s.fields.time_zone, 'America/New_York');
    assert.equal(s.fields.notes, 'Independent stay guidance');
    assert.equal(s.fields.check_out_time, '12:00:00');
    assert.deepEqual(ctl.commands.at(-1).hotel.changes, { check_out_time: '12:00:00' });
    record(
      profile,
      'phone and desktop stay patches preserve unedited window seconds, overnight offset, zone and notes'
    );
    await open(p, 'Browser manual hotel');
    await select(p, 'Saved place choice', 'update');
    await dialog(p).getByLabel('Shared lodging address override', { exact: true }).fill('Shared address changed');
    await dialog(p).getByLabel('Shared lodging latitude', { exact: true }).fill('40.12345678');
    await dialog(p).getByLabel('Shared lodging longitude', { exact: true }).fill('-73.12345678');
    await acknowledge(p);
    await save(p);
    v = await facts(p);
    const l = v.booking_references.locations.find((l) => l.id === location);
    assert.equal(l.address, 'Shared address changed');
    assert.equal(l.latitude, 40.12345678);
    assert.equal(l.longitude, -73.12345678);
    assert.equal(venueOf(v, bid).address_text, 'Independent dated reservation');
    record(
      profile,
      'acknowledged shared place address and exact decimal coordinates change without rewriting the reservation address'
    );
    await open(p, 'Browser manual hotel');
    await select(p, 'Saved place choice', 'update');
    await dialog(p).getByRole('button', { name: 'Reset the coordinate override', exact: true }).click();
    await acknowledge(p);
    await save(p);
    assert.equal((await facts(p)).booking_references.locations.find((l) => l.id === location).latitude, null);
    record(profile, 'coordinate reset clears the explicit pin without guessing a replacement');
    await open(p, 'Browser manual hotel');
    await select(p, 'Stay choice', 'unlink');
    await save(p);
    v = await facts(p);
    assert.equal(stayOf(v, bid), undefined);
    assert.ok(stays(v).some((s) => s.calendar.stay_id === stayId && s.arrival.id === arrivalId));
    await open(p, 'Browser manual hotel');
    await select(p, 'Stay choice', 'link');
    await select(p, 'Existing stay', stayId);
    await save(p);
    assert.equal(stayOf(await facts(p), bid).calendar.stay_id, stayId);
    record(profile, 'unlink and existing-stay relink preserve original stay and arrival identities');
    await open(p, 'Browser manual hotel');
    await select(p, 'Stay choice', 'update');
    await select(p, 'Stay date choice', 'civil');
    await dialog(p).getByLabel('Stay arrival date', { exact: true }).fill('2050-01-01');
    await dialog(p).getByLabel('Stay departure date', { exact: true }).fill('2050-01-03');
    await select(p, 'Arrival stop choice', 'release');
    await save(p);
    v = await facts(p);
    s = stayOf(v, bid);
    assert.deepEqual(s.calendar.dates, { kind: 'civil', arrival_date: '2050-01-01', departure_date: '2050-01-03' });
    assert.equal(s.arrival, null);
    assert.equal(v.planner.state.days.length, 7);
    assert.ok(v.booking_references.visits.some((r) => r.id === arrivalId));
    record(
      profile,
      'off-calendar stay dates release the owned arrival as an independent stop without adding Trip days'
    );
    await open(p, 'Browser manual hotel');
    await stayChoice(p, cfg, 'update');
    await save(p);
    v = await facts(p);
    assert.equal(stayOf(v, bid).arrival, null);
    assert.ok(v.booking_references.visits.some((r) => r.id === arrivalId));
    assert.ok(!v.booking_references.visits.some((r) => r.id === ctl.commands.at(-1).hotel.arrival.visit_id));
    record(
      profile,
      'ensuring arrival on numbered days reuses the matching released stop without duplicating ownership'
    );
    await open(p, 'Browser manual hotel');
    await venueSet(p, '', '');
    await save(p);
    await boot(p, profile, 'owner');
    await open(p, 'Browser manual hotel');
    await expect(address(p)).toHaveValue('');
    await save(p);
    assert.deepEqual(venueOf(await facts(p), bid), { location_id: null, address_text: null });
    record(profile, 'classified venue clears stay empty after reload instead of inheriting a shared address');
    await open(p, 'Browser manual hotel');
    await venueSet(p, cfg.lodging_id, 'Invalid mismatched venue');
    const before = ctl.saves;
    await dialog(p).getByRole('button', { name: 'Update', exact: true }).click();
    await expect(
      p.getByText('The booking venue and linked stay must use the same lodging.', { exact: true })
    ).toBeVisible();
    assert.equal(ctl.saves, before);
    assert.equal((await snap(p)).rows.length, 0);
    await boot(p, profile, 'owner');
    record(profile, 'mismatched booking venue and stay refuse before any partial save or journal dispatch');
    await open(p, 'Existing hotel');
    await venueSet(p, cfg.catalog_location, 'Own catalog reservation');
    await select(p, 'Saved place choice', 'update');
    await dialog(p).getByLabel('Shared lodging address override', { exact: true }).fill('Trip catalog override');
    await acknowledge(p);
    await save(p);
    await open(p, 'Existing hotel');
    await select(p, 'Saved place choice', 'update');
    await dialog(p).getByRole('button', { name: 'Reset the address override', exact: true }).click();
    await acknowledge(p);
    await save(p);
    v = await facts(p);
    assert.equal(
      v.booking_references.locations.find((l) => l.id === cfg.catalog_location).address,
      'Catalog-only address'
    );
    assert.equal(venueOf(v, cfg.booking_id).address_text, 'Own catalog reservation');
    record(
      profile,
      'catalog address overrides reset to inheritance while reservation-specific text remains independent'
    );
    await open(p, 'Retained stay hotel');
    await expect(dialog(p).getByText(/The linked stay is in Trash/)).toBeVisible();
    await venueSet(p, '', 'Retained independent address');
    await save(p);
    v = await facts(p);
    assert.equal(venueOf(v, cfg.retained_id).address_text, 'Retained independent address');
    assert.deepEqual(
      v.stay_links.find((l) => l.reservation_id === cfg.retained_id),
      { reservation_id: cfg.retained_id, stay_id: cfg.retained_stay_id, state: 'retained' }
    );
    assert.ok(recordOf(v, cfg.retained_id).starts_at.includes('10:00:00.123456'));
    record(
      profile,
      'retained stay identity permits independent address classification without exposing or changing trashed stay content'
    );
    await open(p, 'Existing hotel');
    await venueSet(p, undefined, 'Lost direct reply');
    ctl.failure = 'save-drop';
    await dialog(p).getByRole('button', { name: 'Update', exact: true }).click();
    await expect.poll(async () => (await snap(p)).rows.length).toBe(1);
    await expect(dialog(p).getByRole('button', { name: 'Update', exact: true })).toBeEnabled();
    const sent = ctl.saves;
    assert.equal((await snap(p)).rows[0].schemaVersion, 15);
    await save(p);
    assert.equal(ctl.saves, sent);
    record(profile, 'lost committed hotel reply recovers the exact schema15 operation without executing twice');
    await open(p, 'Existing hotel');
    await venueSet(p, undefined, 'Cold direct reply');
    ctl.failure = 'save-drop';
    await dialog(p).getByRole('button', { name: 'Update', exact: true }).click();
    await expect.poll(async () => (await snap(p)).rows.length).toBe(1);
    await expect(dialog(p).getByRole('button', { name: 'Update', exact: true })).toBeEnabled();
    const cold = ctl.saves;
    await boot(p, profile, 'owner');
    await recover(p);
    assert.equal(ctl.saves, cold);
    assert.equal(venueOf(await facts(p), cfg.booking_id).address_text, 'Cold direct reply');
    record(profile, 'cold browser recovery inspects a committed hotel operation and refreshes without another save');
    await open(p, 'Existing hotel');
    await venueSet(p, undefined, 'Confirmed but refresh lost');
    ctl.failure = 'refresh-block';
    await dialog(p).getByRole('button', { name: 'Update', exact: true }).click();
    await expect(
      p.getByText('The hotel decision is confirmed. Retry its unchanged original to refresh the Trip.', { exact: true })
    ).toBeVisible();
    const refreshed = ctl.saves;
    await save(p);
    assert.equal(ctl.saves, refreshed);
    record(profile, 'a failed complete read after commit retries the confirmed original without duplicate writes');
    await open(p, 'Existing hotel');
    await venueSet(p, undefined, 'Must stay unsent');
    ctl.failure = 'save-block';
    await dialog(p).getByRole('button', { name: 'Update', exact: true }).click();
    await expect.poll(async () => (await snap(p)).rows.length).toBe(1);
    await expect(dialog(p).getByRole('button', { name: 'Update', exact: true })).toBeEnabled();
    const pending = (await snap(p)).rows[0],
      exported = await invoke(p, 'exported'),
      unsent = ctl.saves;
    assert.ok(JSON.stringify(exported).includes(pending.id));
    await invoke(p, 'flush');
    assert.equal(ctl.saves, unsent);
    record(profile, 'unsent schema15 work remains exportable and generic background flush does not replay it');
    await boot(p, profile, 'owner', true);
    await p.getByRole('button', { name: 'Cancel original booking save…', exact: true }).click();
    ctl.failure = 'cancel-drop';
    await p.getByRole('button', { name: 'Confirm cancellation', exact: true }).click();
    await expect(p.getByRole('button', { name: 'Retry original cancellation', exact: true })).toBeEnabled();
    await boot(p, profile, 'owner');
    await recover(p, 'Retry original cancellation');
    assert.equal(venueOf(await facts(p), cfg.booking_id).address_text, 'Confirmed but refresh lost');
    record(profile, 'new-sign-in cancellation recovers a lost reply without submitting prior unsent work');
    await open(p, 'Existing hotel');
    await venueSet(p, undefined, 'Stale must not publish');
    await invoke(p, 'appendDay');
    await dialog(p).getByRole('button', { name: 'Update', exact: true }).click();
    await expect.poll(async () => (await snap(p)).rows.length).toBe(1);
    await expect(dialog(p).getByRole('button', { name: 'Update', exact: true })).toBeEnabled();
    assert.equal(venueOf(await facts(p), cfg.booking_id).address_text, 'Confirmed but refresh lost');
    await boot(p, profile, 'owner');
    await cancelRetained(p);
    record(profile, 'stale hotel opening refuses the whole unit and remains cancellable without rebasing');
    const child = await makePage(profile, 'child'),
      cp = child.page;
    await boot(cp, profile, 'child', true);
    const propose = async (text) => {
      await open(cp, 'Browser manual hotel');
      await select(cp, 'Stay choice', 'update');
      await createPlace(cp, text + ' lodging');
      await venueSet(cp, undefined, text + ' own address');
      await dialog(cp)
        .getByLabel('Stay notes', { exact: true })
        .fill(text + ' stay guidance');
      await select(cp, 'Hotel publication', 'propose');
      await save(cp, 'Submit proposal');
    };
    const priorVenue = venueOf(await facts(cp), bid);
    await propose('Proposed');
    v = await facts(cp);
    assert.deepEqual(venueOf(v, bid), priorVenue);
    assert.ok(!v.booking_references.locations.some((l) => l.name === 'Proposed lodging'));
    record(profile, 'explicit proposer hotel, stay and new-place companions have no published overlay or child rows');
    await boot(p, profile, 'owner');
    await p.getByRole('button', { name: 'Family booking proposals', exact: true }).click();
    await p.getByRole('button', { name: 'View full proposal', exact: true }).click();
    await expect(p.getByLabel('Proposed hotel venue', { exact: true })).toContainText('Proposed own address');
    await expect(p.getByLabel('Proposed linked stay', { exact: true })).toContainText('Proposed stay guidance');
    await expect(p.getByLabel('Shared lodging change', { exact: true })).toContainText('Proposed lodging');
    await p.screenshot({ path: path.join(output, profile + '-hotel-review.png') });
    ctl.failure = 'review-drop';
    await p.getByRole('button', { name: 'Approve full proposal', exact: true }).click();
    await expect(p.getByRole('button', { name: 'Retry original review', exact: true })).toBeEnabled();
    const decided = ctl.reviews;
    assert.ok((await snap(p)).rows.some((r) => r.schemaVersion === 16));
    await invoke(p, 'flush');
    assert.equal(ctl.reviews, decided);
    await boot(p, profile, 'owner');
    await recover(p, 'Check original review result');
    assert.equal(ctl.reviews, decided);
    v = await facts(p);
    assert.equal(venueOf(v, bid).address_text, 'Proposed own address');
    assert.equal(stayOf(v, bid).fields.notes, 'Proposed stay guidance');
    assert.equal(stayOf(v, bid).location.name, 'Proposed lodging');
    record(
      profile,
      'full hotel review and schema16 cold recovery publish all companions once after a lost approval reply'
    );
    await boot(cp, profile, 'child');
    await propose('Rejected');
    await boot(p, profile, 'owner');
    await p.getByRole('button', { name: 'Family booking proposals', exact: true }).click();
    await p.getByRole('button', { name: 'View full proposal', exact: true }).click();
    await p.getByRole('button', { name: 'Reject full proposal', exact: true }).click();
    await expect(p.getByRole('dialog')).toHaveCount(0, { timeout: 20000 });
    assert.equal(venueOf(await facts(p), bid).address_text, 'Proposed own address');
    assert.ok(!(await facts(p)).booking_references.locations.some((l) => l.name === 'Rejected lodging'));
    record(profile, 'rejection preserves published hotel facts and creates no proposed place');
    await boot(cp, profile, 'child');
    await propose('Withdrawn');
    await boot(cp, profile, 'child', true);
    await cp.getByRole('button', { name: 'Family booking proposals', exact: true }).click();
    await cp.getByRole('button', { name: 'Withdraw my proposal…', exact: true }).click();
    child.control.failure = 'cancel-drop';
    await cp.getByRole('button', { name: 'Confirm proposal withdrawal', exact: true }).click();
    await expect(cp.getByRole('button', { name: 'Confirm proposal withdrawal', exact: true })).toBeEnabled();
    await cp.getByRole('button', { name: 'Confirm proposal withdrawal', exact: true }).click();
    await expect(cp.getByRole('dialog')).toHaveCount(0, { timeout: 20000 });
    assert.ok(!(await facts(cp)).booking_references.locations.some((l) => l.name === 'Withdrawn lodging'));
    record(profile, 'new-sign-in proposal withdrawal recovers a lost reply without publishing hotel children');
    await conversionCases({ profile, p, cp, ctl, child, cfg });
    const after = await snap(p);
    for (const entry of prior)
      assert.deepEqual(
        after.journal.find((e) => e.id === entry.id),
        entry
      );
    assert.ok(after.journal.some((e) => e.row.schemaVersion === 15));
    assert.ok(after.journal.some((e) => e.row.schemaVersion === 17));
    assert.ok(after.reviewJournal.some((e) => e.row.schemaVersion === 18));
    assert.ok(after.reviewJournal.some((e) => e.row.schemaVersion === 16));
    assert.deepEqual(after.failures, []);
    assert.equal(after.legacyCalls, 0);
    assert.equal((await snap(cp)).legacyCalls, 0);
    assert.deepEqual((await snap(cp)).failures, []);
    record(profile, 'v1-v6 original bytes, hashes and terminal proofs remain exact in real IndexedDB');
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
    format: 'family-booking-complete-browser-proof.v1',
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
    candidate_schema: 230,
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

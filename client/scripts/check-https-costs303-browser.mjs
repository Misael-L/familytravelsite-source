import { holdTripLifecycleWithPending, qualifyTripLifecycle } from './helpers/compiledTripLifecycle308.mjs';
/* global Buffer, URL, console, fetch, process, window */
/** Actual HTTPS web candidate with owned TLS/Auth/Storage services and synthetic families only. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  artifactServers,
  launchOwnedBrowser,
  costs as legacyCosts,
  localRows,
  login,
  save,
  session,
  until,
} from './helpers/compiledHttpsCosts303.mjs';
const contract = process.argv[3] ?? 'schema303-preview';
assert(['schema303-preview', 'schema305-production', 'schema308-trip-lifecycle'].includes(contract));
assert(process.argv.length === (contract === 'schema303-preview' ? 3 : 4));
const production = contract !== 'schema303-preview';
const lifecycle = contract === 'schema308-trip-lifecycle';
const format = lifecycle ? 18 : production ? 17 : 16;
const relationCount = lifecycle ? 176 : production ? 173 : 167;
const exportRequest = lifecycle
  ? 'request_family_trip_lifecycle_export_v1'
  : production
    ? 'request_family_booking_lifecycle_export_v1'
    : 'request_family_removal_copy_cancellation_export_v2';
const file = path.resolve(process.argv[2]);
assert(
  file.startsWith(
    lifecycle
      ? '/private/tmp/family-https-trip-lifecycle308-site-'
      : production
        ? '/private/tmp/family-https-costs305-site-'
        : '/private/tmp/family-https-costs303-site-'
  ) && path.basename(file) === 'browser-input-private.json'
);
const input = JSON.parse(await readFile(file, 'utf8')),
  output = path.dirname(file);
assert.equal(input.ownedApi, 'http://127.0.0.1:58071');
assert(input.api.startsWith('https:'));
assert.match(input.browserNonce, /^[a-f0-9]{32}$/);
const SAVE = 'save_family_expense_fx_command_v1',
  REVIEW = 'review_family_expense_fx_command_v1',
  COUNTS = 'save_family_expense_planning_command_v1';
const checks = [],
  errors = [],
  consoleErrors = [],
  external = [],
  blocked = [],
  routingErrors = [],
  commands = [],
  calls = [],
  servers = await artifactServers(input, contract);
const record = (profile, name, ok = true) => {
  assert.equal(ok, true, name);
  assert(!checks.some((c) => c.profile === profile && c.name === name));
  checks.push({ profile, name });
  console.log(JSON.stringify({ profile, passed: name }));
};
let browser, owner;
const fault = () => ({ before: '', lose: '', lost: false, hold: false, held: false, release: null });
const sends = (profile) => commands.filter((c) => c.profile === profile);
const rows = (p) => localRows(p, 'mutationQueue');
async function rpc(p, name, body) {
  const s = await session(p),
    r = await fetch(input.ownedApi + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: {
        apikey: input.probePublicKey,
        authorization: 'Bearer ' + s.access_token,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  const text = await r.text();
  assert.equal(r.status, 200, text);
  return JSON.parse(text);
}
async function costs(page) {
  if (!production) return legacyCosts(page);
  // The dock waits for authenticated capabilities. Opening More before that
  // finishes races its transient phone layout.
  const direct = page.getByRole('button', { name: 'Costs', exact: true }).last();
  await direct.waitFor({ state: 'visible', timeout: 30000 });
  await direct.click();
  await page.getByRole('button', { name: 'Expense proposals', exact: true }).waitFor();
}
const planningRevision = new Map();
async function selectCosts(p, trip) {
  await p.goto(servers.site + '/trips/' + trip);
  await costs(p);
}
async function edit(p, trip, e, total, note) {
  await selectCosts(p, trip);
  await p.getByRole('button', { name: 'Edit ' + e.name, exact: true }).click();
  const d = p.getByRole('dialog', { name: 'Edit expense', exact: true });
  await d.getByLabel('Total amount', { exact: true }).fill(total);
  await d.getByRole('textbox', { name: /^Note(?:\s|$)/ }).fill(note);
  return d;
}
async function submit(p, d, propose = false) {
  await d.getByRole('button', { name: propose ? 'Propose changes' : 'Save changes', exact: true }).click();
  await d.waitFor({ state: 'detached' });
  await until(async () => !(await rows(p)).length);
}
async function changeCounts(p, trip, e, persons, expectedRevision) {
  await selectCosts(p, trip);
  await p.getByRole('button', { name: 'Planning counts · ' + e.name, exact: true }).click();
  const d = p.getByRole('region', { name: 'Planning counts', exact: true });
  const another = d.getByRole('button', { name: 'New planning change', exact: true });
  const load = d.getByRole('button', { name: 'Load current counts', exact: true });
  await until(async () => (await load.count()) > 0 || (await another.count()) > 0);
  if (await another.count()) await another.click();
  await load.click();
  await d.getByLabel('Persons', { exact: true }).fill(String(persons));
  await d.getByLabel('Days', { exact: true }).fill('3');
  await d.getByRole('button', { name: 'Save counts', exact: true }).click();
  await d.getByText('Change saved. Refresh to see current counts.', { exact: true }).waitFor();
  await until(async () => !(await rows(p)).length);
  planningRevision.set(e.id, expectedRevision);
}
async function openPending(p, trip, e) {
  await selectCosts(p, trip);
  await p.getByRole('button', { name: 'Expense proposals', exact: true }).click();
  const d = p.getByRole('dialog', { name: 'Expense proposals', exact: true });
  const list = await rpc(p, 'get_family_expense_fx_proposals_v1', { p_trip_id: trip });
  const index = list.payload.proposals.findIndex((row) => row.proposal_id === e.proposal_id);
  assert(index >= 0);
  await d.getByRole('button', { name: 'Expense change proposal ' + (index + 1), exact: true }).click();
  await d.getByRole('region', { name: 'Expense proposal details', exact: true }).waitFor();
  return d;
}
async function decide(p, d, accept, note) {
  await d.getByLabel('Decision note (optional)', { exact: true }).fill(note);
  await d.getByRole('button', { name: accept ? 'Approve proposal' : 'Reject proposal', exact: true }).click();
  await d
    .getByText('Expense proposal ' + (accept ? 'approved' : 'rejected') + '. Current expenses have been refreshed.', {
      exact: true,
    })
    .waitFor();
  await until(async () => !(await rows(p)).length);
}
async function close(p, d) {
  await d.getByRole('button', { name: 'Close', exact: true }).last().click();
  await d.waitFor({ state: 'detached' });
}
async function boundary(ctx, profile, f) {
  ctx.on('page', (p) => {
    p.on('pageerror', (e) => errors.push({ profile, message: e.message }));
    p.on('console', (entry) => {
      if (entry.type() === 'error') consoleErrors.push({ profile, text: entry.text().slice(0, 2000) });
      if (entry.type() === 'error' && /Content Security Policy|violates the following.*directive/i.test(entry.text()))
        errors.push({ profile, message: entry.text() });
    });
  });
  await ctx.routeWebSocket('**/*', (ws) => {
    const u = new URL(ws.url());
    if (u.hostname === new URL(input.api).hostname && u.protocol === 'wss:' && u.pathname === '/realtime/v1/websocket')
      blocked.push(u.origin + u.pathname);
    else external.push(u.origin + u.pathname);
    ws.close();
  });
  await ctx.route('**/*', async (route) => {
    const req = route.request(),
      u = new URL(req.url());
    try {
      if ([servers.site, servers.other].includes(u.origin)) return route.continue();
      if (u.origin !== input.api) {
        assert(!req.headers().authorization && !req.headers().apikey);
        if (['https://api.frankfurter.dev', 'https://tile.openstreetmap.org'].includes(u.origin))
          blocked.push(u.origin + u.pathname);
        else external.push(u.origin + u.pathname);
        return route.abort();
      }
      if (u.pathname === '/functions/v1/get-family-export-download' && req.method() === 'POST') {
        const response = await servers.fetch(req);
        const body = await response.body();
        if (response.status() !== 200) {
          await route.fulfill({ ...response.fulfillment(), body });
          await response.dispose();
          return;
        }
        const manifest = JSON.parse(body),
          signed = new URL(manifest.signed_url);
        assert.equal(signed.origin, 'http://proxy:9000');
        manifest.signed_url = input.api + signed.pathname + signed.search;
        // Owned Docker topology only; path, signed token, hash and all artifact bytes stay genuine.
        await route.fulfill({
          ...response.fulfillment(),
          body: JSON.stringify(manifest),
          headers: {
            ...response.headers(),
            'content-type': 'application/json',
            'content-length': String(Buffer.byteLength(JSON.stringify(manifest))),
          },
        });
        await response.dispose();
        return;
      }
      if (u.pathname.startsWith('/storage/v1/object/sign/family-exports/') && req.method() === 'GET') {
        assert(!req.headers().authorization && !req.headers().apikey);
        const response = await servers.fetch(req);
        const body = await response.body();
        if (f.short && response.status() === 200) {
          f.short = false;
          const headers = { ...response.headers() };
          delete headers['content-length'];
          await route.fulfill({ ...response.fulfillment(), headers, body: body.subarray(0, body.length - 1) });
        } else await route.fulfill({ ...response.fulfillment(), body });
        await response.dispose();
        return;
      }
      const name = u.pathname.split('/').pop();
      calls.push({ profile, name, method: req.method() });
      // Delay a genuine Auth response; retain its exact status, body and headers.
      // Startup must await validation without a retry click or cached authority.
      if (name === 'get_my_auth_bootstrap' && f.bootstrapDelay) {
        const response = await servers.fetch(req);
        await new Promise((resolve) => setTimeout(resolve, f.bootstrapDelay));
        f.delayedBootstraps = (f.delayedBootstraps ?? 0) + 1;
        await route.fulfill({ ...response.fulfillment(), body: await response.body() });
        await response.dispose();
        return;
      }

      if (
        req.method() === 'POST' &&
        [
          SAVE,
          REVIEW,
          COUNTS,
          'save_family_payment_command_v1',
          'save_family_settlement_batch_v1',
          'copy_family_trip_with_removal_history_v2',
          'save_family_trip_lifecycle_v1',
        ].includes(name)
      ) {
        const body = req.postDataJSON(),
          s = await session(req.frame().page());
        assert.equal(s.user.id, body.p_command.scope.user_id);
        commands.push({ profile, rpc: name, body, authenticated_user: s.user.id });
        if (f.before === name) {
          f.before = '';
          f.lost = true;
          return route.abort('failed');
        }
        if (f.hold && name === REVIEW) {
          f.hold = false;
          f.held = true;
          await new Promise((resolve) => {
            f.release = resolve;
          });
        }
      }
      if (
        req.method() === 'POST' &&
        [
          'get_family_expense_fx_outcome_v1',
          'get_family_expense_fx_delete_outcome_v1',
          'get_family_trip_lifecycle_outcome_v1',
        ].includes(name)
      ) {
        const body = req.postDataJSON(),
          auth = await session(req.frame().page());
        assert.equal(auth.user.id, body.p_command.scope.user_id);
        commands.push({ profile, rpc: name, body, authenticated_user: auth.user.id });
        if (f.holdName === name && body.p_cancel) {
          f.holdName = '';
          f.held = true;
          await new Promise((resolve) => {
            f.release = resolve;
          });
        }
      }
      if (req.method() === 'POST' && f.lose === name) {
        const response = await servers.fetch(req);
        assert.equal(response.status(), 200, await response.text());
        f.lose = '';
        f.lost = true;
        await response.dispose();
        return route.abort('failed');
      }
      return route.continue();
    } catch (e) {
      routingErrors.push({ profile, path: u.pathname, message: String(e) });
      return route.abort('failed').catch(() => {});
    }
  });
}
async function yourProposal(p, trip, proposal) {
  await selectCosts(p, trip);
  await p.getByRole('button', { name: 'Your expense proposals', exact: true }).click();
  const d = p.getByRole('dialog', { name: 'Your expense proposals', exact: true });
  const page = await rpc(p, 'list_family_expense_fx_author_history_v1', {
    p_trip_id: trip,
    p_limit: 50,
    p_before_at: null,
    p_before_id: null,
  });
  const index = page.items.findIndex((r) => r.proposal_id === proposal);
  assert(index >= 0);
  await d.getByRole('button', { name: new RegExp('^Your proposal ' + (index + 1) + ' · ') }).click();
  await d.getByRole('region', { name: 'Your original expense proposal', exact: true }).waitFor();
  return d;
}
async function status(p, d, expected) {
  await d.getByRole('button', { name: 'Check current status', exact: true }).click();
  await until(async () => (await d.getByRole('status').allTextContents()).some((s) => s === expected));
  await until(async () => !(await rows(p)).length);
}
const CAP = 8388608,
  sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
async function operator(profile, action, bytes) {
  const body = { profile, action, ...(bytes === undefined ? {} : { bytes }) };
  const r = await fetch(input.control, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-fixture-capability': input.capability },
    body: JSON.stringify(body),
  });
  assert.equal(r.status, 200);
  return r.json();
}
const allDomains = async (p) =>
  (await localRows(p, 'syncMeta')).find((row) => row.familyBookingCreationArchive)?.familyBookingCreationArchive;
async function exportPanel(p) {
  await p.goto(servers.site + '/admin');
  if (p.viewportSize().width < 1024) await p.getByRole('button', { name: 'Open navigation', exact: true }).click();
  await p.getByRole('button', { name: 'Export', exact: true }).click();
  await until(async () => new URL(p.url()).searchParams.get('tab') === 'export');
  await p.getByRole('heading', { name: 'Family data export', exact: true }).waitFor();
  await p.getByRole('button', { name: 'Request export', exact: true }).waitFor();
}
async function coldAdminStartup(p, f, profile, label) {
  const queue = await rows(p),
    retained = await allDomains(p);
  const delayedBefore = f.delayedBootstraps ?? 0;
  f.bootstrapDelay = 450;
  try {
    await exportPanel(p);
    assert.equal(await p.getByRole('heading', { name: 'Could not start the app', exact: true }).count(), 0);
    assert((f.delayedBootstraps ?? 0) > delayedBefore, 'Cold startup must validate a genuine delayed Auth response');
    assert.deepEqual(await rows(p), queue);
    assert.deepEqual(await allDomains(p), retained);
    record(profile, label);
  } finally {
    f.bootstrapDelay = 0;
  }
}
async function jobs(p, family) {
  return (await rpc(p, 'list_family_export_jobs', { p_family_id: family })).jobs;
}
async function latestJob(p, family) {
  const list = await jobs(p, family);
  assert(list.length);
  return list[0];
}
async function requestExport(p, fa, profile, c, lost = false) {
  const before = (await jobs(p, c.family)).length;
  fa.lost = false;
  if (lost) fa.lose = exportRequest;
  await p.getByRole('button', { name: 'Request export', exact: true }).click();
  await until(async () => (await jobs(p, c.family)).length === before + 1);
  if (lost) await until(async () => fa.lost);
  await until(async () => p.getByRole('button', { name: 'Request export', exact: true }).isDisabled());
  const job = await latestJob(p, c.family);
  assert.equal(job.schema_version, format);
  assert.equal(job.status, 'queued');
  const result = await operator(profile, 'dispatch');
  return { job, result };
}
async function download(p, c, job, outputName) {
  await until(async () => (await jobs(p, c.family)).find((j) => j.id === job.id)?.status === 'completed');
  await until(
    async () =>
      (await p.getByRole('button', { name: 'Download', exact: true }).count()) ===
      (await jobs(p, c.family)).filter((j) => j.status === 'completed').length
  );
  const completed = (await jobs(p, c.family)).filter((j) => j.status === 'completed'),
    index = completed.findIndex((j) => j.id === job.id);
  assert(index >= 0);
  const updated = completed[index],
    button = p.getByRole('button', { name: 'Download', exact: true }).nth(index);
  await until(() => button.isEnabled());
  const pending = p.waitForEvent('download');
  await button.click();
  const file = await pending;
  await file.saveAs(path.join(output, outputName));
  const bytes = await readFile(path.join(output, outputName));
  assert.equal(bytes.length, updated.byte_size);
  assert.equal(sha(bytes), updated.sha256);
  assert.match(file.suggestedFilename(), /^family-export-.*\.json$/);
  const doc = JSON.parse(bytes);
  assert.equal(doc.schema_version, format);
  assert.equal(doc.family_id, c.family);
  assert.equal(Object.keys(doc.tables).length, relationCount);
  assert.equal(Object.keys(doc.row_counts).length, relationCount);
  for (const [name, rows] of Object.entries(doc.tables)) assert.equal(rows.length, doc.row_counts[name], name);
  return { bytes, doc, job: updated };
}
function decodeOriginal(bytes) {
  const file = JSON.parse(bytes);
  assert.match(file.format, /^family.original-work.v[234578]$/);
  assert.equal(sha(Buffer.from(file.payload)), file.sha256);
  const payload = JSON.parse(file.payload);
  assert.equal(payload.automatic_replay, false);
  const graph = payload.graph,
    objects = [];
  const value = (v) => {
    switch (v[0]) {
      case 'null':
        return null;
      case 'undefined':
        return undefined;
      case 'string':
      case 'boolean':
        return v[1];
      case 'number':
        return typeof v[1] === 'number' ? v[1] : v[1] === '-0' ? -0 : Number(v[1]);
      case 'bigint':
        return BigInt(v[1]);
      case 'ref':
        return objects[v[1]];
      default:
        throw Error('Unknown data value');
    }
  };
  for (const n of graph.nodes) {
    if (n.kind === 'object') objects.push(Object.create(n.prototype === 'null' ? null : Object.prototype));
    else if (n.kind === 'array') objects.push(new Array(n.length));
    else if (n.kind === 'date') objects.push(new Date(value(n.milliseconds)));
    else {
      assert(['blob', 'file', 'array-buffer'].includes(n.kind));
      const data = Buffer.from(n.bytes, 'base64');
      assert.equal(data.length, n.size);
      assert.equal(sha(data), n.sha256);
      objects.push(data);
    }
  }
  graph.nodes.forEach((n, i) => {
    for (const [k, v] of n.entries ?? [])
      Object.defineProperty(objects[i], k, { value: value(v), enumerable: true, writable: true, configurable: true });
  });
  return { payload, data: value(graph.root) };
}
async function mixedLocalExport(p, profile) {
  const queue = await rows(p),
    domains = await allDomains(p);
  assert.equal(queue.length, 1);
  for (const name of [
    'expense_fx_commands',
    'expense_planning_commands',
    'payment_commands',
    'settlement_batches',
    'removal_copies',
  ])
    assert(domains[name].length > 0, name);
  const pending = p.waitForEvent('download');
  await p.getByRole('button', { name: 'Export retained work', exact: true }).first().click();
  const download = await pending;
  const filename = profile + '-retained-originals.json';
  await download.saveAs(path.join(output, filename));
  const bytes = await readFile(path.join(output, filename));
  const preserved = decodeOriginal(bytes);
  assert.deepEqual(
    preserved.data.queue.map((e) => e.row),
    queue
  );
  assert.deepEqual(preserved.data.booking_creation_terminal_originals.familyBookingCreationArchive, domains);
  assert(!/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/.test(bytes.toString()));
  assert.deepEqual(await rows(p), queue);
  assert.deepEqual(await allDomains(p), domains);
  return { queue, domains };
}
async function receiptAcrossSignIn(p, fault, profile, c) {
  const actor = input.actors[profile],
    name = 'HTTPS receipt original ' + profile;
  assert.equal(await p.evaluate(() => window.isSecureContext), true);
  await p.getByRole('button', { name: 'Add expense', exact: true }).first().click();
  await p.getByLabel('Expense name', { exact: true }).fill(name);
  await p.getByLabel('Total amount', { exact: true }).fill('0.30');
  await p.getByRole('combobox', { name: /^Currency/ }).selectOption('EUR');
  await p.getByLabel('Exchange rate', { exact: true }).fill('1.25');
  await p.getByLabel('Add receipt files', { exact: true }).setInputFiles({
    name: name + '.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(input.pdfBase64, 'base64'),
  });
  const form = p.getByRole('dialog').filter({ has: p.getByLabel('Exchange rate', { exact: true }) });
  fault.lose = SAVE;
  fault.lost = false;
  await form.getByRole('button', { name: 'Save expense', exact: true }).click();
  await until(() => fault.lost);
  await until(async () => (await rows(p)).length === 1);
  const original = await rows(p),
    before = await session(p),
    sendsBefore = sends(profile).filter((c) => c.rpc === SAVE).length;
  assert(JSON.stringify(original[0].body).includes(input.api));
  await p.reload();
  assert.deepEqual(await rows(p), original);
  await p.goto(servers.site + '/dashboard');
  if (profile === 'phone') await p.getByRole('button', { name: 'Profile', exact: true }).click();
  else
    await p
      .locator('nav')
      .getByRole('button', { name: new RegExp(actor.email.split('@')[0]) })
      .click();
  const retired = p.waitForResponse((reply) => new URL(reply.url()).pathname === '/auth/v1/logout');
  await p
    .getByRole('button', { name: /^Log ?out$/i })
    .last()
    .click();
  assert.equal((await retired).status(), 204);
  const revoked = await fetch(input.ownedApi + '/rest/v1/rpc/get_family_expense_snapshot_v3', {
    method: 'POST',
    headers: {
      apikey: input.probePublicKey,
      authorization: 'Bearer ' + before.access_token,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ p_trip_id: c.trip }),
  });
  assert([400, 401, 403].includes(revoked.status));
  await revoked.arrayBuffer();
  await p.waitForURL('**/login');
  await login(p, servers.site, actor);
  assert.notEqual((await session(p)).access_token, before.access_token);
  assert.deepEqual(await rows(p), original);
  await p.goto(servers.site + '/trips/' + c.trip);
  await p
    .getByRole('button', {
      name: 'Check original result: Expense in another currency',
      exact: true,
    })
    .first()
    .click();
  await until(async () => !(await rows(p)).length);
  await costs(p);
  await p.getByText(name, { exact: true }).first().waitFor();
  assert.equal(sends(profile).filter((c) => c.rpc === SAVE).length, sendsBefore);
  record(profile, 'HTTPS_receipt_bytes_commit_once_and_original_recovers_after_cold_reload_and_new_UI_sign_in');
}
async function mixedOperations(a, r, profile, c) {
  let d = await edit(a, c.trip, c.expense, '90071992547409.93', 'Mixed proposal 旅程é🙂');
  await d.getByLabel('Save as', { exact: true }).selectOption('propose');
  await submit(a, d, true);
  const history = await rpc(a, 'list_family_expense_fx_author_history_v1', {
      p_trip_id: c.trip,
      p_limit: 50,
      p_before_at: null,
      p_before_id: null,
    }),
    proposal = history.items.find((row) => row.expense_id === c.expense.id && row.resolution === null);
  assert(proposal);
  d = await openPending(r, c.trip, { ...c.expense, proposal_id: proposal.proposal_id });
  await decide(r, d, true, 'Mixed approval');
  await close(r, d);
  d = await yourProposal(a, c.trip, proposal.proposal_id);
  await status(a, d, 'Approved');
  await close(a, d);
  await changeCounts(a, c.trip, c.expense, 3, 2);
  await selectCosts(a, c.trip);
  await a.getByRole('button', { name: 'Add payment', exact: true }).click();
  d = a.getByRole('dialog', { name: 'Add payment', exact: true });
  await d.getByLabel('Payment amount', { exact: true }).waitFor();
  await d.getByLabel('From', { exact: true }).selectOption(input.reviewers[profile].person);
  await d.getByLabel('To', { exact: true }).selectOption(input.actors[profile].person);
  await d.getByLabel('Payment amount', { exact: true }).fill('5.00');
  await d.getByLabel('Currency', { exact: true }).selectOption('USD');
  await d.getByLabel('Payment date', { exact: true }).fill('2026-02-03');
  await d.getByLabel('Note', { exact: true }).fill('Mixed manual payment');
  await d.getByLabel('Payment action', { exact: true }).selectOption('direct');
  await d.getByRole('button', { name: 'Review payment', exact: true }).click();
  await d.getByRole('region', { name: 'Payment review', exact: true }).waitFor();
  await d.getByRole('button', { name: 'Record payment', exact: true }).click();
  await d.waitFor({ state: 'detached' });
  await until(async () => !(await rows(a)).length);
  await selectCosts(a, c.trip);
  await a.getByRole('button', { name: 'Settle all', exact: true }).click();
  d = a.getByRole('dialog');
  await d.getByLabel('Payment action', { exact: true }).selectOption('direct');
  await d.getByLabel('Payment date', { exact: true }).fill('2026-02-03');
  await d.getByLabel('Note', { exact: true }).fill('Mixed settlement batch');
  await d.getByRole('button', { name: 'Review payment', exact: true }).click();
  await d.getByRole('region', { name: 'Payment review', exact: true }).waitFor();
  await d.getByRole('button', { name: 'Record payment', exact: true }).click();
  await d.waitFor({ state: 'detached' });
  await until(async () => !(await rows(a)).length);
  await a.goto(servers.site + '/dashboard');
  const parent = a
    .getByText(c.title, { exact: true })
    .first()
    .locator('xpath=ancestor::*[.//button[@aria-label="Duplicate"]][1]');
  await parent.getByRole('button', { name: 'Duplicate', exact: true }).click();
  d = a.getByRole('dialog', { name: 'Copy this trip?', exact: true });
  await until(() => d.getByRole('button', { name: 'Copy trip', exact: true }).isEnabled());
  await d.getByRole('button', { name: 'Copy trip', exact: true }).click();
  await until(
    async () =>
      !(await d.count()) || (await d.getByRole('button', { name: 'Refresh copied trip', exact: true }).isVisible())
  );
  if (await d.count()) await d.getByRole('button', { name: 'Refresh copied trip', exact: true }).click();
  await until(
    async () => !(await rows(a)).length && (await allDomains(a)).removal_copies.some((row) => row.state === 'committed')
  );
  await selectCosts(a, c.trip);
}
try {
  ({ browser, owner } = await launchOwnedBrowser(input, output, servers));
  for (const [profile, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
    ['phone', { width: 390, height: 844 }],
  ]) {
    const contexts = [],
      pages = [],
      fa = fault(),
      fr = fault(),
      c = input.cases[profile];
    async function actor(person, f) {
      const ctx = await browser.newContext({
        viewport,
        locale: 'en-US',
        serviceWorkers: 'block',
        hasTouch: profile === 'phone',
        isMobile: profile === 'phone',
        acceptDownloads: true,
      });
      contexts.push(ctx);
      ctx.setDefaultTimeout(60000);
      await boundary(ctx, profile, f);
      const p = await ctx.newPage();
      pages.push(p);
      await login(p, servers.site, person);
      return p;
    }
    try {
      const a = await actor(input.actors[profile], fa),
        r = await actor(input.reviewers[profile], fr);
      if (production) {
        for (let round = 1; round <= 3; round++) {
          await coldAdminStartup(a, fa, profile, 'cold_Admin_startup_with_delayed_real_Auth_round_' + round);
        }
      }
      if (lifecycle)
        await qualifyTripLifecycle({
          page: a,
          profile,
          site: servers.site,
          case: c,
          fault: fa,
          commands,
          record,
          output,
        });
      await mixedOperations(a, r, profile, c);
      await receiptAcrossSignIn(a, fa, profile, c);
      if (production) {
        await coldAdminStartup(
          a,
          fa,
          profile,
          'cold_Admin_after_retained_write_and_new_signin_preserves_all_originals'
        );
      }
      record(profile, 'actual_expense_review_author_refresh_planning_payment_settlement_and_copy_share_one_history');
      await operator(profile, 'seal');
      // Sign-out cleared read caches while retaining exact originals. Observe
      // the real dashboard before creating work that must hold replacement.
      if (lifecycle) {
        await a.goto(servers.site + '/dashboard');
        await a.getByText(c.lifecycle_title, { exact: true }).first().waitFor();
        record(profile, 'fresh_dashboard_is_observed_before_pending_work_holds_its_cache');
      }
      let d = await edit(a, c.trip, c.expense, '90071992547409.93', 'Unsent mixed original 旅程é🙂');
      fa.before = SAVE;
      await d.getByRole('button', { name: 'Save changes', exact: true }).click();
      await until(async () => (await rows(a)).length === 1);
      await close(a, d);
      if (lifecycle) {
        await holdTripLifecycleWithPending({ page: a, profile, site: servers.site, case: c, commands, record });
        // Pending work deliberately holds the planner/Costs surface. Return to
        // the Trip's retained-work recovery controls without demanding that dock.
        await a.goto(servers.site + '/trips/' + c.trip);
      }
      await a.reload();
      await a.getByRole('button', { name: 'Export retained work', exact: true }).first().waitFor();
      const original = await mixedLocalExport(a, profile);
      record(profile, 'real_original_work_download_preserves_all_five_journals_and_unsent_command_without_replay');
      await exportPanel(a);
      await a
        .getByText('Includes saved conversion rates, their provenance, and your financial history.', { exact: true })
        .first()
        .waitFor();
      let run = await requestExport(a, fa, profile, c, true);
      assert.equal(run.result.completed, 1);
      assert.equal(run.result.failed, 0);
      record(profile, `lost_export_request_reply_has_one_active_format${format}_job_and_no_legacy_fallback`);
      await exportPanel(r);
      await r.getByText('No family exports yet.', { exact: true }).waitFor();
      const denied = await fetch(input.ownedApi + '/functions/v1/get-family-export-download', {
        method: 'POST',
        headers: {
          apikey: input.probePublicKey,
          authorization: 'Bearer ' + (await session(r)).access_token,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ family_id: c.family, job_id: run.job.id }),
      });
      assert([400, 401, 403, 404].includes(denied.status), 'foreign artifact status ' + denied.status);
      assert.deepEqual(await denied.json(), { error: 'unauthorized' });
      record(profile, 'another_export_manager_neither_lists_nor_downloads_requester_private_history');
      const small = await download(a, c, run.job, profile + '-mixed-export.json');
      const text = small.bytes.toString();
      assert(text.includes('90071992547409.93'));
      assert(text.includes('Mixed proposal 旅程é🙂'));
      assert(text.includes('Mixed manual payment'));
      assert(text.includes('Mixed settlement batch'));
      for (const id of c.foreign_sessions) assert(!text.includes(id));
      assert(!text.includes(original.queue[0].id));
      assert(small.doc.tables.removal_copy_cancellations_v2.length > 0);
      assert(
        small.doc.tables.removal_copy_cancellations_v2.every((row) => row.actor_user_id === input.actors[profile].id)
      );
      if (production) {
        const t = small.doc.tables;
        assert(t.trip_reservation_lifecycle.some((row) => row.reservation_id === c.booking_history.reservation));
        assert.equal(t.booking_lifecycle_intents.length, 3);
        assert(t.booking_lifecycle_intents.every((row) => row.actor_user_id === input.actors[profile].id));
        assert(t.booking_lifecycle_intent_references_v1.length > 0);
        for (const row of t.booking_lifecycle_intent_references_v1)
          for (const field of ['command', 'original_session_id', 'actor_user_id', 'command_sha256', 'acknowledgement'])
            assert(!Object.hasOwn(row, field));
        assert.equal(t.booking_lifecycle_resolutions.length, 1);
        record(
          profile,
          'format17_preserves_genuine_booking_history_with_requester_private_commands_and_redacted_references'
        );
      }
      if (lifecycle) {
        assert(small.doc.tables.trip_lifecycle_operations_v1.length >= 7);
        assert(small.doc.tables.trip_lifecycle_operations_v1.some((row) => row.status === 'cancelled'));
        assert(small.doc.tables.trip_lifecycle_operation_references_v1.length > 0);
        record(profile, 'compiled_format18_preserves_lifecycle_originals_and_redacts_peer_history');
      }
      record(profile, 'downloaded_managed_artifact_preserves_exact_mixed_money_provenance_and_private_history');
      await operator(profile, 'padding', CAP - 65536 - small.bytes.length);
      run = await requestExport(a, fa, profile, c);
      assert.equal(run.result.completed, 1);
      assert.equal(run.result.failed, 0);
      const large = await download(a, c, run.job, profile + '-near-cap-export.json');
      assert(large.bytes.length > CAP - 131072 && large.bytes.length <= CAP);
      record(profile, `actual_compiled_reader_downloads_complete_near8MiB_artifact_with_all${relationCount}_relations`);
      const completed = (await jobs(a, c.family)).filter((j) => j.status === 'completed'),
        index = completed.findIndex((j) => j.id === run.job.id),
        button = a.getByRole('button', { name: 'Download', exact: true }).nth(index),
        unexpected = [];
      const caught = (file) => unexpected.push(file);
      a.on('download', caught);
      fa.short = true;
      await button.click();
      await a
        .getByText('The removal-history export changed or is unavailable. Refresh Family exports before continuing.', {
          exact: true,
        })
        .first()
        .waitFor();
      await until(() => button.isEnabled());
      a.off('download', caught);
      assert.equal(unexpected.length, 0);
      assert.deepEqual(await rows(a), original.queue);
      assert.deepEqual(await allDomains(a), original.domains);
      record(profile, 'truncated_actual_Storage_response_is_refused_without_download_or_original_loss');
      await operator(profile, 'padding', CAP + 131072 - small.bytes.length);
      run = await requestExport(a, fa, profile, c);
      assert.equal(run.result.failed, 1);
      assert.equal(run.result.completed, 0);
      await a.getByText('This export is too large to prepare. No data was removed.', { exact: true }).waitFor();
      record(profile, 'over_cap_managed_job_fails_clearly_and_never_delivers_partial_content');
      const prior = await download(a, c, large.job, profile + '-near-cap-after-refusal.json');
      assert.deepEqual(prior.bytes, large.bytes);
      assert.deepEqual(await rows(a), original.queue);
      assert.deepEqual(await allDomains(a), original.domains);
      record(profile, 'prior_completed_artifact_and_all_retained_originals_survive_size_refusal');
      await operator(profile, 'padding', 0);
      await a.goto(servers.site + '/trips/' + c.trip);
      await a
        .getByRole('button', { name: 'Cancel original request: Expense in another currency…', exact: true })
        .click();
      await a
        .getByRole('group', { name: 'Confirm cancellation of original save', exact: true })
        .getByRole('button', { name: 'Confirm cancellation', exact: true })
        .click();
      await until(async () => !(await rows(a)).length);
      await costs(a);
      const after = await allDomains(a);
      const archived = after.expense_fx_commands.find((e) => e.id === original.queue[0].id);
      assert.equal(archived.state, 'cancelled');
      assert.deepEqual(archived.row.body, original.queue[0].body);
      await save(output, profile + '-originals-private.json', after);
      record(
        profile,
        'explicit_original_cancellation_after_exports_preserves_exact_command_and_current_financial_state'
      );
    } catch (e) {
      for (let i = 0; i < pages.length; i++) {
        try {
          await pages[i].screenshot({ path: path.join(output, profile + '-failure-' + i + '.png'), fullPage: true });
          await save(output, profile + '-failure-' + i + '-private.json', {
            url: pages[i].url(),
            text: await pages[i].locator('body').innerText(),
            queue: await rows(pages[i]),
            domains: await allDomains(pages[i]),
          });
        } catch {
          /* Preserve the primary qualification failure if diagnostic capture fails. */
        }
      }
      throw e;
    } finally {
      for (const ctx of contexts) await ctx.close();
    }
  }
  assert.equal(errors.length, 0, JSON.stringify(errors));
  assert.equal(external.length, 0, JSON.stringify(external));
  assert.equal(routingErrors.length, 0, JSON.stringify(routingErrors));
  await save(output, 'commands-private.json', commands);
  await save(output, 'TLS-transport-private.json', servers.proof());
  await save(output, 'browser-proof.json', {
    complete: true,
    check_count: checks.length,
    checks,
    uncaught_errors: errors,
    external_requests: external,
    routing_errors: routingErrors,
    blocked_public_provider_requests: blocked.length,
    real_service_calls: calls.length,
  });
} catch (e) {
  await save(output, 'browser-failure-private.json', {
    message: String(e),
    stack: e.stack,
    checks,
    errors,
    external,
    routingErrors,
    consoleErrors,
    last_calls: calls.slice(-15),
  });
  throw e;
} finally {
  await save(output, 'TLS-transport-private.json', servers.proof());
  await browser?.close();
  await owner?.close();
  await servers.close();
}

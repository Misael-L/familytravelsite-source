/** Real compiled App author history and withdrawal; owned loopback services and synthetic people only. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  artifactServers,
  confirmReachable,
  costs,
  launchOwnedBrowser,
  localRows,
  login,
  save,
  session,
  until,
} from './helpers/compiledAuthorApp303.mjs';
const file = path.resolve(process.argv[2]);
assert(
  file.startsWith('/private/tmp/family-author-app303-site-') && path.basename(file) === 'browser-input-private.json'
);
const input = JSON.parse(await readFile(file, 'utf8')),
  output = path.dirname(file);
assert.equal(input.api, 'http://127.0.0.1:58071');
assert.match(input.browserNonce, /^[a-f0-9]{32}$/);
const SAVE = 'save_family_expense_fx_command_v1',
  REVIEW = 'review_family_expense_fx_command_v1',
  COUNTS = 'save_family_expense_planning_command_v1';
const checks = [],
  errors = [],
  external = [],
  blocked = [],
  routingErrors = [],
  commands = [],
  calls = [],
  superseded = [],
  servers = await artifactServers(input);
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
const archives = async (p) =>
  (await localRows(p, 'syncMeta')).flatMap((m) =>
    Object.entries(m.familyBookingCreationArchive ?? {})
      .filter(([k]) => ['expense_fx_commands', 'expense_fx_reviews', 'expense_fx_deletions'].includes(k))
      .flatMap(([, v]) => v)
  );
async function rpc(p, name, body) {
  const s = await session(p),
    r = await fetch(input.api + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: {
        apikey: input.publicKey,
        authorization: 'Bearer ' + s.access_token,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  const text = await r.text();
  assert.equal(r.status, 200, text);
  return JSON.parse(text);
}
const receiptBaseline = new Map(),
  planningRevision = new Map();
async function state(p, trip, e, total, rate) {
  const c = (await rpc(p, 'get_family_expense_fx_delete_context_v1', { p_trip_id: trip, p_expense_id: e.id })).payload;
  assert.equal(c.money.state.id, e.id);
  assert.equal(c.money.state.total_minor, total.replace('.', ''));
  assert.equal(c.money.state.currency_code, 'EUR');
  assert.equal(
    c.fx_state.rate,
    rate.includes('.') ? rate.split('.')[0] + '.' + rate.split('.')[1].padEnd(8, '0') : rate + '.00000000'
  );
  assert.equal(c.receipts.length, 1);
  if (!receiptBaseline.has(e.id)) receiptBaseline.set(e.id, structuredClone(c.receipts));
  assert.deepEqual(c.receipts, receiptBaseline.get(e.id));
  const b = (
    await rpc(p, 'get_family_planning_proposal_context_v1', {
      p_trip_id: trip,
      p_expense_id: e.id,
      p_desired: { format: 'family.expense-planning-desired.v1', person_count: null, day_count: null },
    })
  ).business.planning;
  assert.equal(b.planning_revision, planningRevision.get(e.id) ?? '1');
  assert.deepEqual(b.desired, { format: 'family.expense-planning-desired.v1', person_count: 2, day_count: 3 });
  return c;
}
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
async function propose(p, trip, e, total, note) {
  const d = await edit(p, trip, e, total, note);
  await d.getByLabel('Save as', { exact: true }).selectOption('propose');
  await submit(p, d, true);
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
async function held(p, d) {
  await until(
    async () =>
      (await rows(p)).length === 1 && (await d.getByRole('button', { name: 'Close', exact: true }).last().isEnabled())
  );
  assert(await d.getByRole('button', { name: /^(Save changes|Propose changes|Approve proposal)$/ }).isDisabled());
}
async function close(p, d) {
  await d.getByRole('button', { name: 'Close', exact: true }).last().click();
  await d.waitFor({ state: 'detached' });
}
const subject = (review) => (review ? 'Review of an expense in another currency' : 'Expense in another currency');
async function recover(p, trip, review) {
  await p.reload();
  await p.getByRole('button', { name: 'Check original result: ' + subject(review), exact: true }).click();
  await until(async () => !(await rows(p)).length);
  await costs(p);
}
async function cancelReview(p, d) {
  await close(p, d);
  await p.reload();
  await p.getByRole('button', { name: 'Cancel original request: ' + subject(true) + '…', exact: true }).click();
  await p
    .getByRole('group', { name: 'Confirm cancellation of original save', exact: true })
    .getByRole('button', { name: 'Confirm cancellation', exact: true })
    .click();
  await until(async () => !(await rows(p)).length);
  await costs(p);
}
async function boundary(ctx, profile, f) {
  ctx.on('page', (p) => p.on('pageerror', (e) => errors.push({ profile, message: e.message })));
  await ctx.routeWebSocket('**/*', (ws) => {
    if (new URL(ws.url()).hostname !== '127.0.0.1') external.push(ws.url());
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
      const name = u.pathname.split('/').pop();
      calls.push({ profile, name, method: req.method() });
      if (req.method() === 'POST' && [SAVE, REVIEW, COUNTS].includes(name)) {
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
        ['get_family_expense_fx_outcome_v1', 'get_family_expense_fx_delete_outcome_v1'].includes(name)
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
        const response = await route.fetch({ maxRetries: 0, maxRedirects: 0, timeout: 35000 });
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
async function withdraw(p, d) {
  const before = commands.length;
  await d.getByRole('button', { name: 'Withdraw proposal', exact: true }).click();
  await d.getByRole('region', { name: 'Withdraw this proposal?', exact: true }).waitFor();
  assert.equal(commands.length, before);
  await d.getByRole('button', { name: 'Confirm withdrawal', exact: true }).click();
}
async function archived(p, c, state) {
  await until(async () => (await archives(p)).some((e) => e.id === c.command.operation_id && e.state === state));
  const entry = (await archives(p)).find((e) => e.id === c.command.operation_id);
  assert.deepEqual(entry.row.body.command, c.command);
  return entry;
}
try {
  ({ browser, owner } = await launchOwnedBrowser(input, output));
  for (const [profile, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
    ['phone', { width: 390, height: 844 }],
  ]) {
    const contexts = [],
      pages = [],
      fa = fault(),
      fr = fault(),
      trip = input.trips[profile],
      cases = input.cases[profile],
      race = input.seeds[profile].race;
    async function actor(a, f) {
      const ctx = await browser.newContext({
        viewport,
        locale: 'en-US',
        serviceWorkers: 'block',
        hasTouch: profile === 'phone',
        isMobile: profile === 'phone',
      });
      contexts.push(ctx);
      ctx.setDefaultTimeout(45000);
      await boundary(ctx, profile, f);
      const p = await ctx.newPage();
      pages.push(p);
      await login(p, servers.site, a);
      return p;
    }
    try {
      const a = await actor(input.actors[profile], fa),
        r = await actor(input.reviewers[profile], fr);
      assert.equal((await rows(a)).length, 0);
      assert.equal((await archives(a)).length, 0);
      assert.notEqual(
        JSON.parse(Buffer.from((await session(a)).access_token.split('.')[1], 'base64url')).session_id,
        cases.approved.command.scope.session_id
      );
      assert.notEqual((await session(a)).user.id, (await session(r)).user.id);
      record(profile, 'two_real_TOTP_signins_and_empty_author_device');
      let d = await yourProposal(a, trip, cases.approved.proposal_id);
      assert(
        (await d.getByRole('region', { name: 'Your original expense proposal', exact: true }).innerText()).includes(
          '90071992547409.93 EUR'
        )
      );
      assert.equal(await d.getByRole('button', { name: 'Withdraw proposal', exact: true }).count(), 0);
      await status(a, d, 'Approved');
      await archived(a, cases.approved, 'committed');
      await close(a, d);
      record(profile, 'new_device_recovers_exact_historical_approval_after_a_later_legitimate_edit');
      d = await yourProposal(a, trip, cases.rejected.proposal_id);
      await status(a, d, 'Rejected');
      await archived(a, cases.rejected, 'rejected');
      await close(a, d);
      record(profile, 'own_rejected_original_status_reconciles_without_resubmission');
      d = await yourProposal(a, trip, cases.pending.proposal_id);
      await status(a, d, 'Waiting for review');
      await archived(a, cases.pending, 'proposed');
      await confirmReachable(
        a,
        d,
        d.getByRole('button', { name: 'Withdraw proposal', exact: true }),
        viewport,
        output,
        profile + '-author-pending.png'
      );
      await withdraw(a, d);
      await until(async () => (await d.getByRole('status').allTextContents()).includes('Withdrawn'));
      await archived(a, cases.pending, 'cancelled');
      await close(a, d);
      record(profile, 'pending_create_is_retained_and_withdrawn_only_after_explicit_confirmation');
      d = await yourProposal(a, trip, cases.deletion.proposal_id);
      await withdraw(a, d);
      await until(async () => (await d.getByRole('status').allTextContents()).includes('Withdrawn'));
      await archived(a, cases.deletion, 'cancelled');
      await close(a, d);
      record(profile, 'unplanned_FX_deletion_withdrawal_preserves_the_expense_and_receipts');
      d = await yourProposal(a, trip, cases.lost.proposal_id);
      fa.lose = 'get_family_expense_fx_outcome_v1';
      await withdraw(a, d);
      await until(async () => fa.lost);
      await d.getByRole('alert').waitFor();
      assert.equal((await rows(a)).length, 1);
      const pending = (await archives(a)).find((e) => e.id === cases.lost.command.operation_id);
      assert.equal(pending.state, 'pending');
      assert.deepEqual(pending.row.body.command, cases.lost.command);
      await close(a, d);
      const saves = sends(profile).filter((c) => c.rpc === SAVE).length;
      await recover(a, trip, false);
      await archived(a, cases.lost, 'cancelled');
      assert.equal(sends(profile).filter((c) => c.rpc === SAVE).length, saves);
      record(profile, 'lost_committed_withdrawal_reply_survives_cold_reload_without_resend');
      await propose(
        a,
        trip,
        { id: race.expense_id, name: race.name },
        '90071992547410.03',
        'UI original proposal before competing approval'
      );
      const submitted = sends(profile)
        .filter((c) => c.rpc === SAVE)
        .at(-1).body.p_command;
      const history = await rpc(a, 'list_family_expense_fx_author_history_v1', {
        p_trip_id: trip,
        p_limit: 50,
        p_before_at: null,
        p_before_id: null,
      });
      const pendingRace = history.items.find((row) => row.expense_id === race.expense_id && row.resolution === null);
      assert(pendingRace);
      d = await yourProposal(a, trip, pendingRace.proposal_id);
      fa.holdName = 'get_family_expense_fx_outcome_v1';
      await withdraw(a, d);
      await until(async () => fa.held);
      const rd = await openPending(r, trip, {
        id: race.expense_id,
        name: race.name,
        proposal_id: pendingRace.proposal_id,
      });
      await decide(r, rd, true, 'Independent approval wins author withdrawal');
      await close(r, rd);
      fa.release();
      fa.release = null;
      await until(async () => (await d.getByRole('status').allTextContents()).includes('Approved'));
      assert.equal(await d.getByRole('button', { name: 'Withdraw proposal', exact: true }).count(), 0);
      assert(await d.getByRole('button', { name: 'Your proposal 1 · Approved', exact: true }).isVisible());
      await archived(a, { command: submitted }, 'committed');
      await close(a, d);
      record(profile, 'actual_UI_proposal_and_independent_approval_win_a_delayed_author_withdrawal');
      await selectCosts(r, trip);
      await r.getByRole('button', { name: 'Your expense proposals', exact: true }).click();
      const own = r.getByRole('dialog', { name: 'Your expense proposals', exact: true });
      await own.getByText('You have no expense proposals for this trip.', { exact: true }).waitFor();
      await close(r, own);
      record(profile, 'reviewer_history_does_not_disclose_another_authors_originals');
      const fresh = await actor(input.actors[profile], fault());
      assert.equal((await archives(fresh)).length, 0);
      const again = await yourProposal(fresh, trip, cases.lost.proposal_id);
      await status(fresh, again, 'Withdrawn');
      await archived(fresh, cases.lost, 'cancelled');
      await close(fresh, again);
      record(profile, 'a_second_fresh_device_recovers_the_same_withdrawn_original');
      assert.equal(sends(profile).filter((c) => c.rpc === SAVE).length, 1);
      assert.equal(sends(profile).filter((c) => c.rpc === REVIEW).length, 1);
      assert.equal((await rows(a)).length, 0);
      assert.equal((await rows(r)).length, 0);
      await save(output, profile + '-originals-private.json', await archives(a));
      record(profile, 'only_one_explicit_author_submission_and_one_review_no_recovery_resends');
    } catch (e) {
      for (let i = 0; i < pages.length; i++) {
        try {
          await pages[i].screenshot({ path: path.join(output, profile + '-failure-' + i + '.png'), fullPage: true });
          await save(output, profile + '-failure-' + i + '-private.json', {
            url: pages[i].url(),
            text: await pages[i].locator('body').innerText(),
            rows: await rows(pages[i]),
            archives: await archives(pages[i]),
          });
        } catch {}
      }
      throw e;
    } finally {
      fa.release?.();
      for (const ctx of contexts) await ctx.close();
    }
  }
  assert.equal(errors.length, 0, JSON.stringify(errors));
  assert.equal(external.length, 0, JSON.stringify(external));
  assert.equal(routingErrors.length, 0, JSON.stringify(routingErrors));
  await save(output, 'commands-private.json', commands);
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
    last_calls: calls.slice(-12),
  });
  throw e;
} finally {
  await browser?.close();
  await owner?.close();
  await servers.close();
}

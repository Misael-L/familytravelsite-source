/** Real compiled App expense edits and reviews; owned loopback services and synthetic people only. */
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
} from './helpers/compiledCopyApp302.mjs';
const file = path.resolve(process.argv[2]);
assert(
  file.startsWith('/private/tmp/family-expense-app302-site-') && path.basename(file) === 'browser-input-private.json'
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
      .filter(([k]) => ['expense_fx_commands', 'expense_fx_reviews'].includes(k))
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
  await d.getByRole('button', { name: /^Expense change proposal \d+$/ }).click();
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
      fc = fault(),
      trip = input.trips[profile],
      e = input.expenses[profile];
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
        r = await actor(input.reviewers[profile], fr),
        c = await actor(input.guests[profile], fc);
      record(profile, 'three_real_password_TOTP_sessions');
      const limited = await actor(input.limited[profile], fault());
      await selectCosts(limited, trip);
      await limited.getByRole('button', { name: 'Edit ' + e.name, exact: true }).click();
      const denied = limited.getByRole('dialog', { name: 'Edit expense', exact: true });
      await denied
        .getByText('You do not have permission to change or propose changes to this expense.', { exact: true })
        .waitFor();
      assert.equal(await denied.getByLabel('Total amount', { exact: true }).count(), 0);
      assert.equal((await rows(limited)).length, 0);
      await close(limited, denied);
      record(profile, 'limited_receipt_editor_denied_clearly_without_mutation');
      const baseline = await state(r, trip, e, '90071992547409.93', '1.25');
      let d = await edit(r, trip, e, '90071992547409.93', 'Direct edit preserves counts and receipt');
      await d.getByText('Keep the recorded conversion and its original target.', { exact: true }).waitFor();
      await confirmReachable(
        r,
        d,
        d.getByRole('button', { name: 'Save changes', exact: true }),
        viewport,
        output,
        profile + '-direct.png'
      );
      await submit(r, d);
      let current = await state(r, trip, e, '90071992547409.93', '1.25');
      assert.deepEqual(current.fx_state, baseline.fx_state);
      assert.deepEqual(current.receipts, baseline.receipts);
      record(profile, 'direct_note_edit_preserves_counts_receipts_and_exact_FX');
      d = await edit(r, trip, e, '90071992547409.93', 'Explicit replacement conversion');
      await d.getByLabel('Record a new conversion', { exact: true }).check();
      await d.getByLabel('Exchange rate', { exact: true }).fill('1.5');
      await d.getByLabel('Rate effective time (UTC, optional)', { exact: true }).fill('2026-12-07T12:34:56');
      await confirmReachable(
        r,
        d,
        d.getByRole('button', { name: 'Save changes', exact: true }),
        viewport,
        output,
        profile + '-replace.png'
      );
      await submit(r, d);
      current = await state(r, trip, e, '90071992547409.93', '1.5');
      assert.deepEqual(current.receipts, baseline.receipts);
      record(profile, 'explicit_conversion_replacement_preserves_counts_and_receipt');
      d = await edit(r, trip, e, '90071992547409.95', 'Lost committed edit reply');
      fr.lose = SAVE;
      fr.lost = false;
      await d.getByRole('button', { name: 'Save changes', exact: true }).click();
      await until(() => fr.lost);
      await held(r, d);
      const lost = (await rows(r))[0],
        n = sends(profile).length;
      await close(r, d);
      await recover(r, trip, false);
      assert.equal(sends(profile).length, n);
      assert((await archives(r)).some((x) => JSON.stringify(x.row.body) === JSON.stringify(lost.body)));
      await state(r, trip, e, '90071992547409.95', '1.5');
      record(profile, 'cold_lost_committed_edit_recovers_exact_original_without_resend');
      d = await edit(r, trip, e, '90071992547409.95', 'Unseen edit explicit original retry');
      fr.before = SAVE;
      fr.lost = false;
      await d.getByRole('button', { name: 'Save changes', exact: true }).click();
      await until(() => fr.lost);
      await held(r, d);
      const unseen = (await rows(r))[0],
        beforeRetry = sends(profile).length;
      await close(r, d);
      await r.reload();
      await r.getByRole('button', { name: 'Check original result: ' + subject(false), exact: true }).click();
      await until(
        async () =>
          await r.getByRole('button', { name: 'Retry original request: ' + subject(false), exact: true }).isEnabled()
      );
      assert.deepEqual((await rows(r))[0].body, unseen.body);
      assert.equal(sends(profile).length, beforeRetry);
      await r.getByRole('button', { name: 'Retry original request: ' + subject(false), exact: true }).click();
      await until(async () => !(await rows(r)).length);
      await costs(r);
      assert.equal(sends(profile).length, beforeRetry + 1);
      assert.deepEqual(sends(profile).at(-1).body, sends(profile).at(-2).body);
      await state(r, trip, e, '90071992547409.95', '1.5');
      record(profile, 'unseen_edit_cold_inspection_and_explicit_retry_use_same_JSON_and_operation');
      await propose(a, trip, e, '66.66', 'Independent rejection');
      d = await openPending(r, trip, e);
      await confirmReachable(
        r,
        d,
        d.getByRole('button', { name: 'Reject proposal', exact: true }),
        viewport,
        output,
        profile + '-reject.png'
      );
      await decide(r, d, false, 'Reject exact proposed edit');
      await close(r, d);
      await state(r, trip, e, '90071992547409.95', '1.5');
      record(profile, 'rejected_edit_preserves_live_money_counts_and_receipt');
      await propose(a, trip, e, '90071992547409.97', 'Independent lost approval');
      d = await openPending(r, trip, e);
      fr.lose = REVIEW;
      fr.lost = false;
      await d.getByRole('button', { name: 'Approve proposal', exact: true }).click();
      await until(() => fr.lost);
      await held(r, d);
      const approvalCount = sends(profile).length;
      await close(r, d);
      await recover(r, trip, true);
      assert.equal(sends(profile).length, approvalCount);
      await state(r, trip, e, '90071992547409.97', '1.5');
      record(profile, 'cold_lost_independent_approval_preserves_counts_and_does_not_reapply');
      d = await edit(c, trip, e, '90071992547410.01', 'Direct edit before the next proposal');
      await submit(c, d);
      await state(c, trip, e, '90071992547410.01', '1.5');
      await propose(a, trip, e, '42.00', 'Stale after explicit planning changes');
      await changeCounts(c, trip, e, 4, '2');
      await changeCounts(c, trip, e, 2, '3');
      await state(c, trip, e, '90071992547410.01', '1.5');
      record(profile, 'only_explicit_count_changes_advance_count_revision_and_stale_the_prior_Trip');
      d = await openPending(r, trip, e);
      await d.getByRole('button', { name: 'Approve proposal', exact: true }).click();
      await held(r, d);
      await state(c, trip, e, '90071992547410.01', '1.5');
      record(profile, 'stale_approval_is_refused_and_original_retained');
      await cancelReview(r, d);
      d = await openPending(r, trip, e);
      await decide(r, d, false, 'Fresh rejection after stopping stale approval');
      await close(r, d);
      record(profile, 'stopping_stale_review_does_not_resolve_author_proposal');
      await propose(a, trip, e, '88.88', 'Competing independent reviewers');
      d = await openPending(r, trip, e);
      const cd = await openPending(c, trip, e);
      fr.hold = true;
      await d.getByRole('button', { name: 'Approve proposal', exact: true }).click();
      await until(() => fr.held);
      await decide(c, cd, false, 'Competing rejection wins');
      await close(c, cd);
      fr.release();
      fr.release = null;
      await held(r, d);
      const losingCount = sends(profile).length;
      await close(r, d);
      await recover(r, trip, true);
      assert.equal(sends(profile).length, losingCount);
      const loser = (await archives(r)).find((x) => x.state === 'superseded');
      assert(loser);
      superseded.push(loser);
      assert.equal(loser.proof.outcome.status, 'superseded');
      assert.equal(loser.proof.outcome.acknowledgement, null);
      await state(r, trip, e, '90071992547410.01', '1.5');
      record(profile, 'competing_approval_has_own_superseded_original_and_no_borrowed_ack');
      for (const p of [a, r, c]) {
        await p.reload();
        await selectCosts(p, trip);
        assert.equal((await rows(p)).length, 0);
      }
      record(profile, 'all_pending_originals_terminal_after_cold_reload');
      await save(output, profile + '-originals-private.json', {
        author: await archives(a),
        reviewer: await archives(r),
        competitor: await archives(c),
      });
    } catch (e) {
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        await save(output, profile + '-failure-' + i + '-private.json', {
          url: p.url(),
          text: await p.locator('body').innerText(),
        }).catch(() => {});
        await p
          .screenshot({ path: path.join(output, profile + '-failure-' + i + '.png'), fullPage: true })
          .catch(() => {});
      }
      throw e;
    } finally {
      fr.release?.();
      for (const ctx of contexts) await ctx.close();
    }
  }
  assert.equal(errors.length, 0, JSON.stringify(errors));
  assert.equal(external.length, 0, JSON.stringify(external));
  assert.equal(routingErrors.length, 0, JSON.stringify(routingErrors));
  await save(output, 'commands-private.json', commands);
  await save(output, 'superseded-originals-private.json', superseded);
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

/** Exact schema302 compiled App: proposed corrections/Undo and observed settlements. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  artifactServers,
  closeDialog,
  confirmReachable,
  costs,
  launchOwnedBrowser,
  localRows,
  login,
  save,
  session,
  until,
} from './helpers/compiledPaymentsApp302.mjs';
const inputPath = path.resolve(process.argv[2]);
assert(
  inputPath.startsWith('/private/tmp/family-settlements-app302-site-') &&
    path.basename(inputPath) === 'browser-input-private.json'
);
const input = JSON.parse(await readFile(inputPath, 'utf8'));
assert.equal(input.api, 'http://127.0.0.1:58071');
assert.match(input.browserNonce, /^[a-f0-9]{32}$/);
const output = path.dirname(inputPath),
  checks = [],
  errors = [],
  external = [],
  blocked = [],
  commands = [],
  calls = [],
  routingErrors = [];
const record = (profile, name, ok = true) => {
  assert.equal(ok, true, name);
  assert(!checks.some((c) => c.profile === profile && c.name === name));
  checks.push({ profile, name });
  console.log(JSON.stringify({ profile, passed: name }));
};
const sends = (profile) => commands.filter((c) => c.profile === profile);
const servers = await artifactServers(input);
let browser, owner;
async function rpc(page, name, body) {
  const s = await session(page);
  assert(s?.access_token);
  const r = await fetch(input.api + '/rest/v1/rpc/' + name, {
    method: 'POST',
    headers: { apikey: input.publicKey, authorization: 'Bearer ' + s.access_token, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.equal(r.status, 200, name + ': ' + (r.status === 200 ? '' : await r.text()));
  return r.json();
}
const snapshot = (p, t) => rpc(p, 'get_family_settlement_snapshot_v1', { p_trip_id: t });
const allContext = (p, t) =>
  rpc(p, 'get_family_settlement_batch_context_v1', {
    p_trip_id: t,
    p_mode: 'all',
    p_selection: null,
    p_metadata: { settled_on: null, note: null },
  });
async function selectCosts(p, t) {
  await p.goto(servers.site + '/trips/' + t);
  await costs(p);
  await p.getByRole('button', { name: 'Add payment', exact: true }).waitFor();
}
async function review(d, undo = false) {
  await d.getByRole('button', { name: undo ? 'Review undo' : 'Review payment', exact: true }).click();
  await d.getByRole('region', { name: 'Payment review', exact: true }).waitFor();
}
async function confirm(d, publication = 'direct', undo = false) {
  await d
    .getByRole('button', {
      name: publication === 'propose' ? 'Submit proposal' : undo ? 'Confirm undo' : 'Record payment',
      exact: true,
    })
    .click();
  await d.waitFor({ state: 'detached' });
}
async function payment(p, a, peer) {
  await p.getByRole('button', { name: 'Add payment', exact: true }).click();
  const d = p.getByRole('dialog');
  await d.getByLabel('Payment amount', { exact: true }).waitFor();
  await d.getByLabel('From', { exact: true }).selectOption(peer.person);
  await d.getByLabel('To', { exact: true }).selectOption(a.person);
  await d.getByLabel('Currency', { exact: true }).selectOption('EUR');
  await d.getByLabel('Payment amount', { exact: true }).fill('1.23');
  await d.getByLabel('Exchange rate', { exact: true }).fill('1.25');
  await d.getByLabel('Payment date', { exact: true }).fill('2026-02-03');
  await d.getByLabel('Note', { exact: true }).fill('Original correction basis');
  await review(d);
  return d;
}
async function edit(p, a, peer, amount, note) {
  await p
    .getByRole('button', { name: `Edit payment from ${peer.name} to ${a.name}`, exact: true })
    .first()
    .click();
  const d = p.getByRole('dialog');
  await d.getByLabel('Payment action', { exact: true }).selectOption('propose');
  await d.getByLabel('Payment amount', { exact: true }).fill(amount);
  await d.getByLabel('Note', { exact: true }).fill(note);
  await review(d);
  return d;
}
async function undo(p, a, from, publication = 'direct') {
  await p
    .getByRole('button', { name: `Undo payment from ${from.name} to ${a.name}`, exact: true })
    .first()
    .click();
  const d = p.getByRole('dialog');
  await d.getByLabel('Payment action', { exact: true }).selectOption(publication);
  await review(d, true);
  return d;
}
async function settlement(p, a, peer, mode, note, publication = 'direct') {
  await p
    .getByRole('button', { name: mode === 'all' ? 'Settle all' : `Settle ${peer.name} to ${a.name}`, exact: true })
    .click();
  const d = p.getByRole('dialog');
  await d.getByLabel('Payment action', { exact: true }).selectOption(publication);
  await d.getByLabel('Payment date', { exact: true }).fill('2026-02-03');
  await d.getByLabel('Note', { exact: true }).fill(note);
  await review(d);
  return d;
}
async function proposal(p, row, note) {
  await p.getByRole('button', { name: 'Payment proposals', exact: true }).click();
  const d = p.getByRole('dialog', { name: 'Payment proposals', exact: true });
  const rows = d.getByRole('button', { name: new RegExp('^' + row + ' \\d+ · ') });
  await rows.first().waitFor();
  if (!note) {
    assert.equal(await rows.count(), 1);
    await rows.first().click();
    await d.getByRole('region', { name: 'Proposal details', exact: true }).waitFor();
    return d;
  }
  for (let i = 0; i < (await rows.count()); i++) {
    await rows.nth(i).click();
    const details = d.getByRole('region', { name: 'Proposal details', exact: true });
    await details.waitFor();
    if ((await details.innerText()).includes(note)) return d;
    await d.getByRole('button', { name: 'Back to proposals', exact: true }).click();
  }
  throw Error('Retained proposal not found');
}
async function decision(d, kind) {
  await d
    .getByRole('button', {
      name: kind === 'approve' ? 'Review approval' : kind === 'reject' ? 'Review rejection' : 'Review withdrawal',
      exact: true,
    })
    .click();
  await d
    .getByRole('button', {
      name: kind === 'approve' ? 'Confirm approval' : kind === 'reject' ? 'Confirm rejection' : 'Confirm withdrawal',
      exact: true,
    })
    .waitFor();
}
async function finishDecision(d, kind) {
  await d
    .getByRole('button', {
      name: kind === 'approve' ? 'Confirm approval' : kind === 'reject' ? 'Confirm rejection' : 'Confirm withdrawal',
      exact: true,
    })
    .click();
  await d
    .getByText(
      kind === 'approve' ? 'Proposal approved.' : kind === 'reject' ? 'Proposal rejected.' : 'Proposal withdrawn.',
      { exact: true }
    )
    .waitFor();
  await closeDialog(d);
}
async function recover(p, profile, t, subject, name, expected) {
  await until(async () => (await localRows(p, 'mutationQueue')).length === 1);
  const retained = (await localRows(p, 'mutationQueue'))[0],
    count = sends(profile).length;
  await p.reload();
  await p.getByRole('button', { name: 'Check original result: ' + subject, exact: true }).click();
  await until(async () => (await localRows(p, 'mutationQueue')).length === 0);
  await costs(p);
  assert(await expected(await snapshot(p, t)));
  record(
    profile,
    name,
    sends(profile).length === count && JSON.stringify(await localRows(p, 'syncMeta')).includes(retained.id)
  );
}
try {
  ({ browser, owner } = await launchOwnedBrowser(input, output));
  for (const [profile, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
    ['phone', { width: 390, height: 844 }],
  ]) {
    const context = await browser.newContext({
      viewport,
      locale: 'en-US',
      serviceWorkers: 'block',
      hasTouch: profile === 'phone',
      isMobile: profile === 'phone',
    });
    context.setDefaultTimeout(45000);
    const page = await context.newPage(),
      a = input.actors[profile],
      peer = input.reviewers[profile],
      guest = input.guests[profile],
      trip = input.trips[profile],
      fault = { lose: '', before: '', lost: false, hold: false, held: false, release: null };
    let peerContext, peerPage, other;
    async function boundary(ctx) {
      ctx.on('page', (p) => p.on('pageerror', (e) => errors.push({ profile, message: e.message })));
      await ctx.routeWebSocket('**/*', (ws) => {
        if (new URL(ws.url()).hostname !== '127.0.0.1') external.push(ws.url());
        ws.close();
      });
      ctx.on('response', (r) => {
        const u = new URL(r.url());
        if (u.origin === input.api) calls.push({ profile, path: u.pathname, status: r.status() });
      });
      await ctx.route('**/*', async (route) => {
        const req = route.request(),
          u = new URL(req.url());
        try {
          if ([servers.site, servers.other].includes(u.origin)) return route.continue();
          if (u.origin !== input.api) {
            assert(!req.headers().authorization && !req.headers().apikey);
            if (
              (u.origin === 'https://api.frankfurter.dev' && u.pathname === '/v2/rates') ||
              (u.origin === 'https://tile.openstreetmap.org' && /^\/\d+\/\d+\/\d+\.png$/.test(u.pathname))
            )
              blocked.push(u.origin + u.pathname);
            else external.push(u.origin + u.pathname);
            return route.abort();
          }
          const name = u.pathname.split('/').pop();
          if (
            req.method() === 'POST' &&
            [
              'save_family_payment_command_v1',
              'save_family_payment_governance_v1',
              'save_family_settlement_batch_v1',
              'save_family_settlement_governance_v1',
            ].includes(name)
          ) {
            const body = req.postDataJSON(),
              s = await session(req.frame().page());
            assert(s?.access_token);
            assert.equal(s.user.id, body.p_command.scope.user_id);
            commands.push({ profile, rpc: name, body, authenticated_user: s.user.id });
            if (fault.before === name) {
              fault.before = '';
              fault.lost = true;
              return route.abort('failed');
            }
            if (fault.lose === name || fault.hold) {
              const response = await route.fetch({ maxRetries: 0, maxRedirects: 0, timeout: 35000 });
              assert.equal(response.status(), 200, await response.text());
              if (fault.lose === name) {
                fault.lose = '';
                fault.lost = true;
                await response.dispose();
                return route.abort('failed');
              }
              fault.hold = false;
              fault.held = true;
              await new Promise((resolve) => {
                fault.release = resolve;
              });
              await route.fulfill({ response });
              await response.dispose();
              return;
            }
          }
          return route.continue();
        } catch (e) {
          routingErrors.push({ profile, path: u.pathname, message: String(e) });
          await route.abort('failed').catch(() => {});
        }
      });
    }
    await boundary(context);
    page.on('pageerror', (e) => errors.push({ profile, message: e.message }));
    try {
      await login(page, servers.site, a);
      await selectCosts(page, trip);
      record(profile, 'real_password_TOTP_and_three_person_exact_Costs');
      let d = await payment(page, a, peer);
      await confirm(d);
      let s = await snapshot(page, trip),
        basis = s.payments[0];
      assert.equal(s.payments.length, 1);
      assert.equal(basis.source.amount, '1.23');
      const paymentId = basis.id,
        fx = JSON.stringify(basis.fx);
      record(profile, 'one_real_foreign_payment_for_proposed_changes');
      d = await edit(page, a, peer, '2.34', 'Withdraw proposed correction');
      await confirm(d, 'propose');
      assert.equal((await snapshot(page, trip)).payments[0].source.amount, '1.23');
      d = await proposal(page, 'Change payment proposal', 'Withdraw proposed correction');
      assert.equal(await d.getByRole('button', { name: 'Review approval', exact: true }).count(), 0);
      await decision(d, 'withdraw');
      await finishDecision(d, 'withdraw');
      record(
        profile,
        'withdrawn_correction_preserves_original_payment_identity',
        (await snapshot(page, trip)).payments[0].id === paymentId
      );
      peerContext = await browser.newContext({
        viewport,
        locale: 'en-US',
        serviceWorkers: 'block',
        hasTouch: profile === 'phone',
        isMobile: profile === 'phone',
      });
      peerContext.setDefaultTimeout(45000);
      await boundary(peerContext);
      peerPage = await peerContext.newPage();
      await login(peerPage, servers.site, peer);
      d = await edit(page, a, peer, '3.45', 'Reject proposed correction');
      await confirm(d, 'propose');
      await selectCosts(peerPage, trip);
      d = await proposal(peerPage, 'Change payment proposal', 'Reject proposed correction');
      await decision(d, 'reject');
      await finishDecision(d, 'reject');
      record(
        profile,
        'independent_rejection_preserves_money_and_FX',
        (await snapshot(peerPage, trip)).payments[0].source.amount === '1.23' &&
          JSON.stringify((await snapshot(peerPage, trip)).payments[0].fx) === fx
      );
      await selectCosts(page, trip);
      d = await edit(page, a, peer, '2.34', 'Approved proposed correction');
      fault.lose = 'save_family_payment_governance_v1';
      fault.lost = false;
      await d.getByRole('button', { name: 'Submit proposal', exact: true }).click();
      await until(() => fault.lost);
      await recover(
        page,
        profile,
        trip,
        'Payment',
        'lost_correction_author_reply_recovers_proposal_without_effect',
        (x) => x.payments.length === 1 && x.payments[0].source.amount === '1.23'
      );
      await selectCosts(peerPage, trip);
      d = await proposal(peerPage, 'Change payment proposal', 'Approved proposed correction');
      assert((await d.innerText()).includes('2.34'));
      await decision(d, 'approve');
      await finishDecision(d, 'approve');
      s = await snapshot(peerPage, trip);
      record(
        profile,
        'approved_correction_keeps_ID_and_recorded_FX',
        s.payments.length === 1 &&
          s.payments[0].id === paymentId &&
          s.payments[0].source.amount === '2.34' &&
          JSON.stringify(s.payments[0].fx) === fx
      );
      for (const kind of ['withdraw', 'reject', 'approve']) {
        await selectCosts(page, trip);
        d = await undo(page, a, peer, 'propose');
        assert((await d.innerText()).includes('2.34 EUR'));
        await confirm(d, 'propose', true);
        assert.equal((await snapshot(page, trip)).payments.length, 1);
        const p = kind === 'withdraw' ? page : peerPage;
        await selectCosts(p, trip);
        d = await proposal(p, 'Remove payment proposal');
        assert((await d.innerText()).includes('2.34 EUR'));
        await decision(d, kind);
        if (kind === 'approve') {
          fault.lose = 'save_family_payment_governance_v1';
          fault.lost = false;
          await d.getByRole('button', { name: 'Confirm approval', exact: true }).click();
          await until(() => fault.lost);
          await recover(
            p,
            profile,
            trip,
            'Payment',
            'lost_proposed_Undo_approval_recovers_without_resend',
            (x) => x.payments.length === 0
          );
        } else {
          await finishDecision(d, kind);
          record(
            profile,
            'proposed_Undo_' + kind + '_retains_live_payment',
            (await snapshot(p, trip)).payments[0].id === paymentId
          );
        }
      }
      await selectCosts(page, trip);
      let c = await allContext(page, trip);
      assert.equal(c.transfers.length, 2);
      assert(c.transfers.some((t) => t.amount_minor === '11258999068426241'));
      record(profile, 'two_exact_debtor_flows_remain_after_proposed_Undo');
      // Settlement author loss, withdrawal and independent rejection do not publish transfers.
      d = await settlement(page, a, peer, 'all', 'Withdraw full settlement', 'propose');
      assert.equal(await d.getByRole('region', { name: 'Payment review', exact: true }).locator('li').count(), 2);
      await confirmReachable(
        page,
        d,
        d.getByRole('button', { name: 'Submit proposal', exact: true }),
        viewport,
        output,
        profile + '-proposed-all.png'
      );
      fault.lose = 'save_family_settlement_governance_v1';
      fault.lost = false;
      await d.getByRole('button', { name: 'Submit proposal', exact: true }).click();
      await until(() => fault.lost);
      await recover(
        page,
        profile,
        trip,
        'Settlement',
        'lost_settlement_author_reply_preserves_pending_two_transfer_proposal',
        (x) => x.payments.length === 0
      );
      d = await proposal(page, 'Full settlement proposal', 'Withdraw full settlement');
      assert.equal(await d.getByRole('button', { name: 'Review approval', exact: true }).count(), 0);
      await decision(d, 'withdraw');
      await finishDecision(d, 'withdraw');
      record(
        profile,
        'settlement_author_withdrawal_does_not_record_transfers',
        (await snapshot(page, trip)).payments.length === 0
      );
      d = await settlement(page, a, peer, 'quick', 'Reject quick settlement', 'propose');
      await confirm(d, 'propose');
      await selectCosts(peerPage, trip);
      d = await proposal(peerPage, 'Transfer proposal', 'Reject quick settlement');
      assert.equal(await d.getByRole('region', { name: 'Proposal details', exact: true }).locator('li').count(), 1);
      await decision(d, 'reject');
      await finishDecision(d, 'reject');
      record(
        profile,
        'independent_quick_settlement_rejection_has_no_transfer',
        (await snapshot(peerPage, trip)).payments.length === 0
      );
      await selectCosts(page, trip);
      d = await settlement(page, a, peer, 'all', 'Approve full settlement', 'propose');
      await confirm(d, 'propose');
      await selectCosts(peerPage, trip);
      d = await proposal(peerPage, 'Full settlement proposal', 'Approve full settlement');
      const count = sends(profile).length;
      await decision(d, 'approve');
      record(profile, 'two_transfer_review_does_not_dispatch_before_confirmation', sends(profile).length === count);
      fault.lose = 'save_family_settlement_governance_v1';
      fault.lost = false;
      await d.getByRole('button', { name: 'Confirm approval', exact: true }).click();
      await until(() => fault.lost);
      await recover(
        peerPage,
        profile,
        trip,
        'Settlement',
        'lost_full_settlement_approval_recovers_both_transfers_once',
        (x) => x.payments.length === 2
      );
      record(
        profile,
        'approved_full_settlement_clears_both_flows',
        (await allContext(peerPage, trip)).transfers.length === 0
      );
      // Undo published payments through the UI; immutable batch items stay in history.
      await selectCosts(page, trip);
      for (const person of [peer, guest]) {
        d = await undo(page, a, person);
        await confirm(d, 'direct', true);
      }
      record(
        profile,
        'Undo_of_governed_batch_payments_restores_two_flows',
        (await snapshot(page, trip)).payments.length === 0 && (await allContext(page, trip)).transfers.length === 2
      );
      d = await settlement(page, a, peer, 'quick', 'Direct quick settlement');
      await confirmReachable(
        page,
        d,
        d.getByRole('button', { name: 'Record payment', exact: true }),
        viewport,
        output,
        profile + '-direct-quick.png'
      );
      fault.lose = 'save_family_settlement_batch_v1';
      fault.lost = false;
      await d.getByRole('button', { name: 'Record payment', exact: true }).click();
      await until(() => fault.lost);
      await recover(
        page,
        profile,
        trip,
        'Settlement',
        'lost_direct_quick_reply_recovers_one_exact_transfer',
        (x) => x.payments.length === 1 && x.payments[0].source.amount === '112589990684262.41'
      );
      d = await undo(page, a, peer);
      await confirm(d, 'direct', true);
      d = await settlement(page, a, peer, 'all', 'Retry same complete batch');
      assert.equal(await d.getByRole('region', { name: 'Payment review', exact: true }).locator('li').count(), 2);
      fault.before = 'save_family_settlement_batch_v1';
      fault.lost = false;
      await d.getByRole('button', { name: 'Record payment', exact: true }).click();
      await until(() => fault.lost);
      await until(async () => (await localRows(page, 'mutationQueue')).length === 1);
      const unseen = sends(profile).at(-1).body.p_command,
        before = sends(profile).length;
      await page.reload();
      await page.getByRole('button', { name: 'Check original result: Settlement', exact: true }).click();
      await page.getByRole('button', { name: 'Retry original request: Settlement', exact: true }).waitFor();
      record(profile, 'unseen_full_batch_inspection_does_not_dispatch', sends(profile).length === before);
      await page.getByRole('button', { name: 'Retry original request: Settlement', exact: true }).click();
      await until(async () => (await localRows(page, 'mutationQueue')).length === 0);
      await costs(page);
      assert.deepEqual(sends(profile).at(-1).body.p_command, unseen);
      record(
        profile,
        'explicit_retry_preserves_exact_two_transfer_original',
        (await snapshot(page, trip)).payments.length === 2 && (await allContext(page, trip)).transfers.length === 0
      );
      for (const person of [peer, guest]) {
        d = await undo(page, a, person);
        await confirm(d, 'direct', true);
      }
      assert.equal((await snapshot(page, trip)).payments.length, 0);
      // A real quick batch commits while another actual tab holds an older full-batch review.
      d = await settlement(page, a, peer, 'quick', 'Competing quick settlement');
      other = await context.newPage();
      await selectCosts(other, trip);
      const otherDialog = await settlement(other, a, peer, 'all', 'Refused competing full settlement');
      fault.hold = true;
      fault.held = false;
      await d.getByRole('button', { name: 'Record payment', exact: true }).click();
      await until(() => fault.held);
      const during = sends(profile).length;
      await otherDialog.getByRole('button', { name: 'Record payment', exact: true }).click();
      await new Promise((resolve) => setTimeout(resolve, 500));
      record(profile, 'competing_full_batch_waits_without_dispatch', sends(profile).length === during);
      fault.release();
      fault.release = null;
      await d.waitFor({ state: 'detached' });
      await otherDialog
        .getByText('Payment not confirmed. Check the original request through Trip recovery.', { exact: true })
        .waitFor();
      assert.equal(sends(profile).length, during + 1);
      const refused = sends(profile).at(-1).body.p_command;
      assert.equal(refused.context.metadata.note, 'Refused competing full settlement');
      await until(() =>
        calls.some(
          (x) => x.profile === profile && x.path === '/rest/v1/rpc/save_family_settlement_batch_v1' && x.status === 409
        )
      );
      record(
        profile,
        'stale_full_batch_is_atomically_refused_after_quick_commit',
        (await snapshot(other, trip)).payments.length === 1
      );
      const cancelCount = sends(profile).length;
      await other.reload();
      await other.getByRole('button', { name: 'Check original result: Settlement', exact: true }).click();
      await other.getByRole('button', { name: 'Cancel original request: Settlement…', exact: true }).click();
      await other
        .getByRole('group', { name: 'Confirm cancellation of original save', exact: true })
        .getByRole('button', { name: 'Confirm cancellation', exact: true })
        .click();
      await until(async () => (await localRows(other, 'mutationQueue')).length === 0);
      await costs(other);
      const cancelled = await rpc(other, 'get_family_settlement_batch_outcome_v1', {
        p_command: refused,
        p_cancel: false,
      });
      record(
        profile,
        'explicit_cancellation_retires_stale_batch_without_retry',
        cancelled.status === 'cancelled' &&
          sends(profile).length === cancelCount &&
          (await snapshot(other, trip)).payments.length === 1
      );
      await other.close();
      other = null;
      await selectCosts(page, trip);
      d = await settlement(page, a, peer, 'all', 'Final remaining transfer');
      assert.equal(await d.getByRole('region', { name: 'Payment review', exact: true }).locator('li').count(), 1);
      await confirm(d);
      await page.reload();
      await costs(page);
      s = await snapshot(page, trip);
      c = await allContext(page, trip);
      record(
        profile,
        'final_full_settlement_clears_remaining_flow_without_replay',
        s.payments.length === 2 && c.transfers.length === 0
      );
      assert(s.payments.every((p) => p.to_person_id === a.person && p.source.currency_code === 'USD'));
      assert(s.payments.some((p) => p.from_person_id === peer.person && p.source.amount === '112589990684262.41'));
      assert(s.payments.some((p) => p.from_person_id === guest.person && p.source.amount === '25.03'));
      record(
        profile,
        'all_payment_and_settlement_reviews_use_independent_Auth_scope',
        sends(profile)
          .filter((x) => x.body.p_command.kind === 'review')
          .every((x) => x.authenticated_user === peer.id && x.body.p_command.scope.user_id === peer.id)
      );
      await page.getByText('No payments are needed.', { exact: true }).waitFor();
      await page.screenshot({ path: path.join(output, profile + '-final-settlement.png'), fullPage: true });
      await save(output, profile + '-final-model-private.json', s);
      assert.deepEqual(errors, []);
      assert.deepEqual(external, []);
      assert.deepEqual(routingErrors, []);
    } catch (e) {
      const pages = await Promise.all(
        [...context.pages(), ...(peerContext?.pages() ?? [])].map(async (p) => ({
          url: p.url(),
          text: (
            await p
              .locator('body')
              .innerText()
              .catch(() => '')
          ).slice(-18000),
        }))
      );
      await save(output, 'failure-private.json', {
        profile,
        error: String(e),
        pages,
        commands,
        calls,
        errors,
        external,
        routingErrors,
      });
      await page.screenshot({ path: path.join(output, 'failure-' + profile + '.png'), fullPage: true }).catch(() => {});
      throw e;
    } finally {
      fault.release?.();
      await peerContext?.close();
      await context.close();
    }
  }
  await save(output, 'commands-private.json', commands);
  await save(output, 'browser-proof.json', {
    format: 'family.settlements-app302-browser.v1',
    complete: true,
    check_count: checks.length,
    checks,
    uncaught_errors: errors,
    external_requests: external,
    routing_errors: routingErrors,
    blocked_optional_resources: blocked,
    service_calls: calls,
  });
} finally {
  if (browser) await browser.close();
  if (owner) await owner.close();
  await servers.close();
}

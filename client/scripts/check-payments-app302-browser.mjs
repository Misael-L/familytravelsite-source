/** Exact compiled Costs App with real Auth/REST, original journals and financial effects. */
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
  inputPath.startsWith('/private/tmp/family-payments-app302-site-') &&
    path.basename(inputPath) === 'browser-input-private.json'
);
const input = JSON.parse(await readFile(inputPath, 'utf8'));
assert.equal(input.api, 'http://127.0.0.1:58071');
assert.match(input.browserNonce, /^[a-f0-9]{32}$/);
const output = path.dirname(inputPath),
  results = [],
  errors = [],
  external = [],
  commands = [],
  calls = [],
  blocked = [],
  routingErrors = [];
const check = (profile, name, ok = true) => {
  assert.equal(ok, true, name);
  results.push({ profile, name });
  console.log(JSON.stringify({ profile, passed: name }));
};
const servers = await artifactServers(input);
let browser, owner;
const sends = (profile) => commands.filter((c) => c.profile === profile);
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
async function selectCosts(page, trip) {
  await page.goto(servers.site + '/trips/' + trip);
  await costs(page);
  await page.getByRole('button', { name: 'Add payment', exact: true }).waitFor();
}
async function snapshot(page, trip) {
  return rpc(page, 'get_family_settlement_snapshot_v1', { p_trip_id: trip });
}
async function openPayment(
  page,
  a,
  peer,
  { amount = '5.00', currency = 'USD', note = 'Synthetic payment', publication = 'direct' } = {}
) {
  await page.getByRole('button', { name: 'Add payment', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Add payment', exact: true });
  await d.getByLabel('Payment amount', { exact: true }).waitFor();
  await d.getByLabel('From', { exact: true }).selectOption(peer.person);
  await d.getByLabel('To', { exact: true }).selectOption(a.person);
  await d.getByLabel('Payment amount', { exact: true }).fill(amount);
  await d.getByLabel('Currency', { exact: true }).selectOption(currency);
  if (currency !== 'USD') await d.getByLabel('Exchange rate', { exact: true }).fill('1.25');
  await d.getByLabel('Payment date', { exact: true }).fill('2026-02-03');
  await d.getByLabel('Note', { exact: true }).fill(note);
  await d.getByLabel('Payment action', { exact: true }).selectOption(publication);
  return d;
}
async function reviewPayment(d, undo = false) {
  await d.getByRole('button', { name: undo ? 'Review undo' : 'Review payment', exact: true }).click();
  await d.getByRole('region', { name: 'Payment review', exact: true }).waitFor();
}
async function originalRecovery(page, profile, trip, expected, label = 'Payment', phase = 'author') {
  await until(async () => (await localRows(page, 'mutationQueue')).length === 1);
  const retained = (await localRows(page, 'mutationQueue'))[0],
    count = sends(profile).length;
  await page.reload();
  await page.getByRole('button', { name: 'Check original result: ' + label, exact: true }).click();
  await until(async () => (await localRows(page, 'mutationQueue')).length === 0);
  await costs(page);
  const s = await snapshot(page, trip);
  assert(expected(s));
  check(
    profile,
    'cold_' + phase + '_' + label + '_inspection_preserves_original_without_resend',
    sends(profile).length === count && JSON.stringify(await localRows(page, 'syncMeta')).includes(retained.id)
  );
}
async function proposal(page, note) {
  await page.getByRole('button', { name: 'Payment proposals', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Payment proposals', exact: true });
  const rows = d.getByRole('button', { name: /^New payment proposal \d+ · / });
  await rows.first().waitFor();
  for (let i = 0; i < (await rows.count()); i++) {
    await rows.nth(i).click();
    const details = d.getByRole('region', { name: 'Proposal details', exact: true });
    await details.waitFor();
    if ((await details.innerText()).includes(note)) return d;
    await d.getByRole('button', { name: 'Back to proposals', exact: true }).click();
  }
  throw Error('Exact retained proposal not found: ' + note);
}
try {
  ({ browser, owner } = await launchOwnedBrowser(input, output));
  for (const [profile, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
    ['phone', { width: 390, height: 844 }],
  ]) {
    const context = await browser.newContext({
      viewport,
      serviceWorkers: 'block',
      locale: 'en-US',
      hasTouch: profile === 'phone',
      isMobile: profile === 'phone',
    });
    context.setDefaultTimeout(45000);
    const page = await context.newPage(),
      actor = input.actors[profile],
      peer = input.reviewers[profile],
      trip = input.trips[profile];
    const faults = { lose: '', before: '', lost: false, hold: false, held: false, release: null };
    async function boundary(ctx) {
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
            commands.push({ profile, rpc: name, body, authenticated_user: s.user.id });
            if (faults.before === name) {
              faults.before = '';
              faults.lost = true;
              return route.abort('failed');
            }
            if (faults.lose === name || faults.hold) {
              const response = await route.fetch({ maxRetries: 0, maxRedirects: 0, timeout: 35000 });
              assert.equal(response.status(), 200, await response.text());
              if (faults.lose === name) {
                faults.lose = '';
                faults.lost = true;
                await response.dispose();
                return route.abort('failed');
              }
              faults.hold = false;
              faults.held = true;
              await new Promise((resolve) => {
                faults.release = resolve;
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
      ctx.on('response', (r) => {
        const u = new URL(r.url());
        if (u.origin === input.api) calls.push({ profile, path: u.pathname, status: r.status() });
      });
    }
    await boundary(context);
    page.on('pageerror', (e) => errors.push({ profile, message: e.message }));
    let reviewerContext;
    try {
      await login(page, servers.site, actor);
      await selectCosts(page, trip);
      check(profile, 'real_password_TOTP_and_current_exact_Costs_cohort');
      let d = await openPayment(page, actor, peer, {
        amount: '90071992547409.93',
        currency: 'EUR',
        note: 'Wide original',
      });
      const count = sends(profile).length;
      await reviewPayment(d);
      assert((await d.innerText()).includes('90071992547409.93 EUR'));
      assert((await d.locator('bdi[dir=ltr]').count()) > 0);
      check(profile, 'wide_manual_payment_review_has_no_send', sends(profile).length === count);
      await confirmReachable(
        page,
        d,
        d.getByRole('button', { name: 'Record payment', exact: true }),
        viewport,
        output,
        profile + '-wide-payment.png'
      );
      await d.getByRole('button', { name: 'Record payment', exact: true }).click();
      await d.waitFor({ state: 'detached' });
      let snap = await snapshot(page, trip),
        p = snap.payments[0];
      assert.equal(snap.payments.length, 1);
      assert.equal(p.source.amount, '90071992547409.93');
      assert.equal(p.source.currency_code, 'EUR');
      const firstId = p.id,
        firstFX = JSON.stringify(p.fx);
      check(profile, 'wide_foreign_payment_commits_exactly_once');
      await page
        .getByRole('button', { name: /^Edit payment from / })
        .first()
        .click();
      d = page.getByRole('dialog', { name: 'Edit payment', exact: true });
      await d.getByLabel('Note', { exact: true }).fill('Metadata-only correction');
      await reviewPayment(d);
      await d.getByRole('button', { name: 'Record payment', exact: true }).click();
      await d.waitFor({ state: 'detached' });
      snap = await snapshot(page, trip);
      p = snap.payments[0];
      check(
        profile,
        'metadata_edit_preserves_identity_exact_money_and_original_FX',
        p.id === firstId &&
          p.source.amount === '90071992547409.93' &&
          JSON.stringify(p.fx) === firstFX &&
          p.note === 'Metadata-only correction'
      );
      await page
        .getByRole('button', { name: /^Edit payment from / })
        .first()
        .click();
      d = page.getByRole('dialog', { name: 'Edit payment', exact: true });
      await d.getByLabel('Record a new conversion', { exact: true }).check();
      await d.getByLabel('Currency', { exact: true }).selectOption('KWD');
      await d.getByLabel('Payment amount', { exact: true }).fill('1.001');
      await d.getByLabel('Exchange rate', { exact: true }).fill('1.25');
      await reviewPayment(d);
      assert((await d.innerText()).includes('1.001 KWD'));
      await d.getByRole('button', { name: 'Record payment', exact: true }).click();
      await d.waitFor({ state: 'detached' });
      p = (await snapshot(page, trip)).payments[0];
      check(
        profile,
        'explicit_conversion_replacement_preserves_payment_identity',
        p.id === firstId && p.source.amount === '1.001' && p.source.currency_code === 'KWD'
      );
      await page
        .getByRole('button', { name: /^Undo payment from / })
        .first()
        .click();
      d = page.getByRole('dialog', { name: 'Undo payment', exact: true });
      await reviewPayment(d, true);
      await d.getByRole('button', { name: 'Confirm undo', exact: true }).click();
      await d.waitFor({ state: 'detached' });
      check(profile, 'undo_retains_history_without_live_payment', (await snapshot(page, trip)).payments.length === 0);
      d = await openPayment(page, actor, peer, { note: 'Lost successful reply' });
      await reviewPayment(d);
      faults.lose = 'save_family_payment_command_v1';
      faults.lost = false;
      await d.getByRole('button', { name: 'Record payment', exact: true }).click();
      await until(() => faults.lost);
      await originalRecovery(
        page,
        profile,
        trip,
        (s) => s.payments.length === 1 && s.payments[0].source.amount === '5.00'
      );
      // Abort before forwarding: the server has not received this original.
      d = await openPayment(page, actor, peer, { amount: '6.00', note: 'Unseen retry original' });
      await reviewPayment(d);
      faults.before = 'save_family_payment_command_v1';
      faults.lost = false;
      await d.getByRole('button', { name: 'Record payment', exact: true }).click();
      await until(() => faults.lost);
      await until(async () => (await localRows(page, 'mutationQueue')).length === 1);
      const unseen = sends(profile).at(-1).body.p_command;
      const beforeRetry = sends(profile).length;
      await page.reload();
      await page.getByRole('button', { name: 'Check original result: Payment', exact: true }).click();
      await page.getByRole('button', { name: 'Retry original request: Payment', exact: true }).waitFor();
      check(profile, 'unseen_original_inspection_does_not_dispatch', sends(profile).length === beforeRetry);
      await page.getByRole('button', { name: 'Retry original request: Payment', exact: true }).click();
      await until(async () => (await localRows(page, 'mutationQueue')).length === 0);
      await costs(page);
      assert.equal(sends(profile).at(-1).body.p_command.operation_id, unseen.operation_id);
      assert.deepEqual(sends(profile).at(-1).body.p_command, unseen);
      check(
        profile,
        'explicit_retry_sends_identical_unseen_original_once',
        (await snapshot(page, trip)).payments.length === 2
      );
      for (const [amount, note] of [
        ['3.00', 'Withdraw this payment'],
        ['4.00', 'Reject this payment'],
        ['2.00', 'Approve this payment'],
      ]) {
        d = await openPayment(page, actor, peer, { amount, note, publication: 'propose' });
        await reviewPayment(d);
        await d.getByRole('button', { name: 'Submit proposal', exact: true }).click();
        await d.waitFor({ state: 'detached' });
      }
      check(profile, 'three_proposals_do_not_publish_payments', (await snapshot(page, trip)).payments.length === 2);
      d = await proposal(page, 'Withdraw this payment');
      assert.equal(await d.getByRole('button', { name: 'Review approval', exact: true }).count(), 0);
      await d.getByRole('button', { name: 'Review withdrawal', exact: true }).click();
      await d.getByRole('button', { name: 'Confirm withdrawal', exact: true }).click();
      await d.getByText('Proposal withdrawn.', { exact: true }).waitFor();
      await closeDialog(d);
      check(profile, 'author_withdrawal_and_self_approval_refusal');
      reviewerContext = await browser.newContext({
        viewport,
        serviceWorkers: 'block',
        locale: 'en-US',
        hasTouch: profile === 'phone',
        isMobile: profile === 'phone',
      });
      reviewerContext.setDefaultTimeout(45000);
      await boundary(reviewerContext);
      const peerPage = await reviewerContext.newPage();
      await login(peerPage, servers.site, peer);
      await selectCosts(peerPage, trip);
      d = await proposal(peerPage, 'Reject this payment');
      await d.getByRole('button', { name: 'Review rejection', exact: true }).click();
      await d.getByRole('button', { name: 'Confirm rejection', exact: true }).click();
      await d.getByText('Proposal rejected.', { exact: true }).waitFor();
      await closeDialog(d);
      check(
        profile,
        'independently_authenticated_rejection_has_no_payment',
        (await snapshot(peerPage, trip)).payments.length === 2
      );
      d = await proposal(peerPage, 'Approve this payment');
      const reviewCount = sends(profile).length;
      await d.getByRole('button', { name: 'Review approval', exact: true }).click();
      check(profile, 'review_preparation_does_not_submit', sends(profile).length === reviewCount);
      await confirmReachable(
        peerPage,
        d,
        d.getByRole('button', { name: 'Confirm approval', exact: true }),
        viewport,
        output,
        profile + '-review-approval.png'
      );
      faults.lose = 'save_family_payment_governance_v1';
      faults.lost = false;
      await d.getByRole('button', { name: 'Confirm approval', exact: true }).click();
      await until(() => faults.lost);
      await originalRecovery(
        peerPage,
        profile,
        trip,
        (s) => s.payments.length === 3 && s.payments.some((p) => p.note === 'Approve this payment'),
        'Payment',
        'review'
      );
      check(
        profile,
        'review_commands_use_the_independent_authenticated_scope',
        sends(profile)
          .filter((c) => c.rpc === 'save_family_payment_governance_v1' && c.body.p_command.kind === 'review')
          .every((c) => c.authenticated_user === peer.id && c.body.p_command.scope.user_id === peer.id)
      );
      // Hold a real committed reply while another actual tab opens another form.
      await selectCosts(page, trip);
      d = await openPayment(page, actor, peer, { amount: '7.00', note: 'Competing actual tab' });
      await reviewPayment(d);
      const other = await context.newPage();
      await selectCosts(other, trip);
      let otherDialog = await openPayment(other, actor, peer, { amount: '8.00', note: 'Refused competing original' });
      await reviewPayment(otherDialog);
      faults.hold = true;
      faults.held = false;
      await d.getByRole('button', { name: 'Record payment', exact: true }).click();
      await until(() => faults.held);
      const competingCount = sends(profile).length;
      await otherDialog.getByRole('button', { name: 'Record payment', exact: true }).click();
      await new Promise((resolve) => setTimeout(resolve, 500));
      check(profile, 'competing_actual_tab_waits_without_dispatch', sends(profile).length === competingCount);
      faults.release();
      faults.release = null;
      await d.waitFor({ state: 'detached' });
      await otherDialog
        .getByText('Payment not confirmed. Check the original request through Trip recovery.', { exact: true })
        .waitFor();
      const refused = sends(profile).at(-1).body.p_command;
      assert.equal(sends(profile).length, competingCount + 1);
      assert.equal(refused.desired.note, 'Refused competing original');
      await until(() =>
        calls.some(
          (c) => c.profile === profile && c.path === '/rest/v1/rpc/save_family_payment_command_v1' && c.status === 409
        )
      );
      snap = await snapshot(other, trip);
      check(
        profile,
        'stale_competing_original_is_refused_atomically',
        snap.payments.length === 4 && !snap.payments.some((p) => p.note === 'Refused competing original')
      );
      await save(output, profile + '-competing-form-private.json', { text: await otherDialog.innerText() });
      await until(async () => (await localRows(other, 'mutationQueue')).length === 1);
      const refusedCount = sends(profile).length;
      await other.reload();
      await other.getByRole('button', { name: 'Check original result: Payment', exact: true }).click();
      await other.getByRole('button', { name: 'Cancel original request: Payment…', exact: true }).click();
      await other
        .getByRole('group', { name: 'Confirm cancellation of original save', exact: true })
        .getByRole('button', { name: 'Confirm cancellation', exact: true })
        .click();
      await until(async () => (await localRows(other, 'mutationQueue')).length === 0);
      await costs(other);
      const cancelled = await rpc(other, 'get_family_payment_outcome_v1', { p_command: refused, p_cancel: false });
      check(
        profile,
        'explicit_cancellation_closes_refused_original_without_retry',
        cancelled.status === 'cancelled' &&
          sends(profile).length === refusedCount &&
          (await snapshot(other, trip)).payments.length === 4
      );
      await other.close();
      await page.reload();
      await costs(page);
      snap = await snapshot(page, trip);
      check(
        profile,
        'cold_reload_does_not_replay_any_completed_payment',
        snap.payments.length === 4 && !snap.payments.some((p) => p.note === 'Refused competing original')
      );
      await page.screenshot({ path: path.join(output, profile + '-final-costs.png'), fullPage: true });
      assert.deepEqual(routingErrors, []);
      assert.deepEqual(errors, []);
      assert.deepEqual(external, []);
    } catch (e) {
      await save(output, 'failure-private.json', {
        profile,
        error: String(e),
        body: await page.locator('body').innerText(),
        errors,
        external,
        routingErrors,
        calls,
        commands,
      });
      await page.screenshot({ path: path.join(output, 'failure-' + profile + '.png'), fullPage: true }).catch(() => {});
      throw e;
    } finally {
      if (faults.release) faults.release();
      await reviewerContext?.close();
      await context.close();
    }
  }
  await save(output, 'commands-private.json', commands);
  await save(output, 'browser-proof.json', {
    format: 'family.payments-app302-browser.v1',
    complete: true,
    check_count: results.length,
    checks: results,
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

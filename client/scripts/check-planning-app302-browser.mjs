/** Real compiled App planning proposals; owned loopback services and synthetic people only. */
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
  file.startsWith('/private/tmp/family-planning-app302-site-') && path.basename(file) === 'browser-input-private.json'
);
const input = JSON.parse(await readFile(file, 'utf8')),
  output = path.dirname(file);
assert.equal(input.api, 'http://127.0.0.1:58071');
assert.match(input.browserNonce, /^[a-f0-9]{32}$/);
const SAVE = 'save_family_planning_governance_v1',
  OUTCOME = 'get_family_planning_governance_outcome_v1',
  DIRECT = 'save_family_expense_planning_command_v1';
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
const sends = (profile) => commands.filter((c) => c.profile === profile && c.rpc === SAVE);
const rows = (p) => localRows(p, 'mutationQueue');
const archives = async (p) =>
  (await localRows(p, 'syncMeta')).flatMap((m) => m.familyBookingCreationArchive?.planning_governance ?? []);
async function oracle(p, trip, expense) {
  const s = await session(p);
  const r = await fetch(input.api + '/rest/v1/rpc/get_family_planning_proposal_context_v1', {
    method: 'POST',
    headers: { apikey: input.publicKey, authorization: 'Bearer ' + s.access_token, 'content-type': 'application/json' },
    body: JSON.stringify({
      p_trip_id: trip,
      p_expense_id: expense,
      p_desired: { format: 'family.expense-planning-desired.v1', person_count: null, day_count: null },
    }),
  });
  const body = await r.text();
  assert.equal(r.status, 200, body);
  return JSON.parse(body).business.planning;
}
async function currentCounts(p, trip, eid, persons, days) {
  const b = await oracle(p, trip, eid);
  assert.deepEqual(b.desired, { format: 'family.expense-planning-desired.v1', person_count: persons, day_count: days });
  return b;
}
async function selectCosts(p, trip) {
  await p.goto(servers.site + '/trips/' + trip);
  await costs(p);
}
async function panel(p, trip, name) {
  await selectCosts(p, trip);
  await p.getByRole('button', { name: 'Planning proposals · ' + name, exact: true }).click();
  const d = p.getByRole('region', { name: 'Planning proposals', exact: true });
  await d.getByRole('button', { name: 'Load pending proposals', exact: true }).waitFor();
  return d;
}
async function form(d, persons, days) {
  await d.getByRole('button', { name: 'Load proposal form', exact: true }).click();
  await d.getByLabel('Persons', { exact: true }).fill(String(persons));
  await d.getByLabel('Days', { exact: true }).fill(String(days));
}
async function terminal(p, d, status) {
  await d.getByText(status, { exact: true }).last().waitFor();
  await until(
    async () =>
      !(await rows(p)).length && (await d.getByRole('button', { name: 'Load proposal form', exact: true }).isEnabled())
  );
}
async function propose(p, trip, e, persons, days, f) {
  const d = await panel(p, trip, e.name);
  await form(d, persons, days);
  await d.getByRole('button', { name: 'Submit proposal', exact: true }).click();
  if (!f?.before && !f?.lose) await terminal(p, d, 'Awaiting review');
  return d;
}
async function openPending(p, trip, e) {
  const d = await panel(p, trip, e.name);
  await d.getByRole('button', { name: 'Load pending proposals', exact: true }).click();
  await d.getByRole('button', { name: 'Open proposal', exact: true }).click();
  await d.getByRole('region', { name: 'Proposal', exact: true }).waitFor();
  return d;
}
async function withdraw(p, d) {
  await d.getByRole('button', { name: 'Withdraw proposal', exact: true }).click();
  await terminal(p, d, 'Withdrawn');
}
async function recover(p, trip, e, status) {
  await p.reload();
  await p.getByRole('button', { name: 'Check original result: Planning proposals', exact: true }).click();
  await until(async () => !(await rows(p)).length);
  await costs(p);
  await p.getByRole('button', { name: 'Planning proposals · ' + e.name, exact: true }).click();
  const d = p.getByRole('region', { name: 'Planning proposals', exact: true });
  if (status !== 'Change stopped. Its history is preserved.')
    await d.getByRole('button', { name: 'Refresh proposal status', exact: true }).click();
  await terminal(p, d, status);
  return d;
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
      if (req.method() === 'POST' && [SAVE, DIRECT].includes(name)) {
        const body = req.postDataJSON(),
          s = await session(req.frame().page());
        assert.equal(s.user.id, body.p_command.scope.user_id);
        commands.push({ profile, rpc: name, body, authenticated_user: s.user.id });
        if (f.before === name) {
          f.before = '';
          f.lost = true;
          return route.abort('failed');
        }
        if (f.hold && name === SAVE) {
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
      await selectCosts(a, trip);
      const beforeReads = calls.filter((x) =>
        [
          'get_family_planning_proposal_context_v1',
          'get_family_planning_proposal_v1',
          'get_family_planning_proposals_v1',
        ].includes(x.name)
      ).length;
      await a.getByRole('button', { name: 'Planning proposals · ' + e.name, exact: true }).click();
      let d = a.getByRole('region', { name: 'Planning proposals', exact: true });
      await d.getByRole('button', { name: 'Load proposal form', exact: true }).waitFor();
      record(
        profile,
        'opening_panel_does_not_implicitly_load_context_or_proposals',
        calls.filter((x) =>
          [
            'get_family_planning_proposal_context_v1',
            'get_family_planning_proposal_v1',
            'get_family_planning_proposals_v1',
          ].includes(x.name)
        ).length === beforeReads
      );
      await form(d, 4, 5);
      await confirmReachable(
        a,
        d,
        d.getByRole('button', { name: 'Submit proposal', exact: true }),
        viewport,
        output,
        profile + '-proposal.png'
      );
      fa.lose = SAVE;
      fa.lost = false;
      await d.getByRole('button', { name: 'Submit proposal', exact: true }).click();
      await until(() => fa.lost);
      await until(async () => await d.getByRole('button', { name: 'Check saved result', exact: true }).isEnabled());
      const original = (await rows(a))[0],
        n = sends(profile).length;
      d = await recover(a, trip, e, 'Awaiting review');
      record(
        profile,
        'cold_lost_submission_recovers_without_resend',
        sends(profile).length === n && JSON.stringify(await archives(a)).includes(JSON.stringify(original.body))
      );
      record(
        profile,
        'author_cannot_approve_own_proposal',
        !(await d.getByRole('button', { name: 'Approve counts', exact: true }).count())
      );
      await currentCounts(r, trip, e.id, 2, 3);
      record(profile, 'submission_does_not_publish_counts');
      await withdraw(a, d);
      await currentCounts(r, trip, e.id, 2, 3);
      record(profile, 'author_withdrawal_preserves_live_counts');
      d = await propose(a, trip, e, 4, 5);
      let rd = await openPending(r, trip, e);
      await rd.getByLabel('Review note (optional)', { exact: true }).fill('Independent rejection');
      await rd.getByRole('button', { name: 'Reject proposal', exact: true }).click();
      await terminal(r, rd, 'Rejected');
      await currentCounts(r, trip, e.id, 2, 3);
      record(profile, 'independent_rejection_preserves_counts_and_note');
      d = await propose(a, trip, e, 4, 5);
      rd = await openPending(r, trip, e);
      await rd.getByLabel('Review note (optional)', { exact: true }).fill('Independent exact approval');
      await confirmReachable(
        r,
        rd,
        rd.getByRole('button', { name: 'Approve counts', exact: true }),
        viewport,
        output,
        profile + '-review.png'
      );
      fr.lose = SAVE;
      fr.lost = false;
      await rd.getByRole('button', { name: 'Approve counts', exact: true }).click();
      await until(() => fr.lost);
      await until(async () => await rd.getByRole('button', { name: 'Check saved result', exact: true }).isEnabled());
      const reviewCount = sends(profile).length;
      rd = await recover(r, trip, e, 'Approved');
      await currentCounts(r, trip, e.id, 4, 5);
      record(profile, 'lost_independent_approval_recovers_without_reapplying', sends(profile).length === reviewCount);
      fa.before = SAVE;
      fa.lost = false;
      d = await panel(a, trip, e.name);
      await form(d, 6, 7);
      await d.getByRole('button', { name: 'Submit proposal', exact: true }).click();
      await until(() => fa.lost);
      await until(async () => await d.getByRole('button', { name: 'Retry saved change', exact: true }).isEnabled());
      const unknown = (await rows(a))[0],
        attemptCount = sends(profile).length;
      await d.getByRole('button', { name: 'Check saved result', exact: true }).click();
      await until(async () => await d.getByRole('button', { name: 'Retry saved change', exact: true }).isEnabled());
      assert.deepEqual((await rows(a))[0].body, unknown.body);
      assert.equal(sends(profile).length, attemptCount);
      await d.getByRole('button', { name: 'Retry saved change', exact: true }).click();
      await terminal(a, d, 'Awaiting review');
      const retry = sends(profile).filter((x) => x.body.p_command.operation_id === unknown.id);
      record(
        profile,
        'unknown_submission_requires_exact_explicit_retry',
        retry.length === 2 && JSON.stringify(retry[0].body) === JSON.stringify(retry[1].body)
      );
      await withdraw(a, d);
      fa.before = SAVE;
      fa.lost = false;
      d = await panel(a, trip, e.name);
      await form(d, 6, 7);
      await d.getByRole('button', { name: 'Submit proposal', exact: true }).click();
      await until(() => fa.lost);
      await until(async () => await d.getByRole('button', { name: 'Stop saved change', exact: true }).isEnabled());
      fa.lose = OUTCOME;
      fa.lost = false;
      await d.getByRole('button', { name: 'Stop saved change', exact: true }).click();
      await until(() => fa.lost);
      const cancelledCount = sends(profile).length;
      d = await recover(a, trip, e, 'Change stopped. Its history is preserved.');
      record(
        profile,
        'lost_cancellation_recovers_without_submission_or_rearming',
        sends(profile).length === cancelledCount &&
          !(await d.getByRole('button', { name: 'Retry saved change', exact: true }).count())
      );
      await currentCounts(r, trip, e.id, 4, 5);
      fa.lose = SAVE;
      fa.lost = false;
      d = await panel(a, trip, e.name);
      await form(d, 6, 7);
      await d.getByRole('button', { name: 'Submit proposal', exact: true }).click();
      await until(() => fa.lost);
      await until(async () => await d.getByRole('button', { name: 'Stop saved change', exact: true }).isEnabled());
      await d.getByRole('button', { name: 'Stop saved change', exact: true }).click();
      await terminal(a, d, 'Awaiting review');
      record(profile, 'stopping_a_stored_submission_does_not_withdraw_proposal');
      await withdraw(a, d);
      d = await propose(a, trip, e, 8, 9);
      await selectCosts(r, trip);
      await r.getByRole('button', { name: 'Planning counts · ' + e.name, exact: true }).click();
      const direct = r.getByRole('region', { name: 'Planning counts', exact: true });
      await direct.getByRole('button', { name: 'Load current counts', exact: true }).click();
      await direct.getByLabel('Persons', { exact: true }).fill('6');
      await direct.getByLabel('Days', { exact: true }).fill('7');
      await direct.getByRole('button', { name: 'Save counts', exact: true }).click();
      await direct.getByText('Change saved. Refresh to see current counts.', { exact: true }).waitFor();
      await until(async () => !(await rows(r)).length);
      rd = await openPending(r, trip, e);
      await rd
        .getByText('The expense or counts changed. Reject or withdraw this proposal and create a new one.', {
          exact: true,
        })
        .waitFor();
      record(
        profile,
        'changed_basis_disables_approval_but_preserves_rejection',
        (await rd.getByRole('button', { name: 'Approve counts', exact: true }).isDisabled()) &&
          (await rd.getByRole('button', { name: 'Reject proposal', exact: true }).isEnabled())
      );
      await rd.getByRole('button', { name: 'Reject proposal', exact: true }).click();
      await terminal(r, rd, 'Rejected');
      await currentCounts(r, trip, e.id, 6, 7);
      d = await propose(a, trip, e, 9, 10);
      rd = await openPending(r, trip, e);
      const cd = await openPending(c, trip, e);
      fr.hold = true;
      await rd.getByRole('button', { name: 'Approve counts', exact: true }).click();
      await until(() => fr.held);
      await cd.getByLabel('Review note (optional)', { exact: true }).fill('Competing rejection');
      await cd.getByRole('button', { name: 'Reject proposal', exact: true }).click();
      await terminal(c, cd, 'Rejected');
      fr.release();
      fr.release = null;
      await until(async () => await rd.getByRole('button', { name: 'Check saved result', exact: true }).isEnabled());
      await rd.getByRole('button', { name: 'Check saved result', exact: true }).click();
      await rd
        .getByText('Another request resolved the proposal. This request did not apply.', { exact: true })
        .waitFor();
      await terminal(r, rd, 'Rejected');
      const loser = (await archives(r)).find((x) => x.state === 'superseded');
      assert(loser);
      superseded.push(loser);
      record(
        profile,
        'competing_independent_review_is_superseded_without_borrowed_ack',
        loser.proof.outcome.status === 'superseded' && loser.proof.outcome.acknowledgement === null
      );
      await currentCounts(r, trip, e.id, 6, 7);
      record(profile, 'losing_approval_does_not_change_counts');
      for (const p of [a, r, c]) {
        await p.reload();
        await selectCosts(p, trip);
        assert.equal((await rows(p)).length, 0);
      }
      record(profile, 'all_originals_terminal_after_cold_reload');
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

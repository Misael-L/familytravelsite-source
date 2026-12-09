/** One immutable whole App, real local Auth/REST/Storage and real browser IndexedDB/Web Locks. */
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
  openProposal,
  openRemoval,
  save,
  session,
  until,
} from './helpers/compiledRemovalApp.mjs';
const inputPath = path.resolve(process.argv[2]);
assert(
  inputPath.startsWith('/private/tmp/family-removal-app301-site-') &&
    path.basename(inputPath) === 'browser-input-private.json'
);
const input = JSON.parse(await readFile(inputPath, 'utf8'));
assert.equal(input.api, 'http://127.0.0.1:58071');
assert.match(input.browserNonce, /^[a-f0-9]{32}$/);
const output = path.dirname(inputPath),
  results = [],
  errors = [],
  external = [],
  calls = [],
  commands = [],
  blocked = [],
  routingErrors = [];
const check = (profile, name, ok = true) => {
  assert.equal(ok, true, name);
  results.push({ profile, name });
  console.log(JSON.stringify({ profile, passed: name }));
};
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
  assert.equal(r.status, 200, name);
  return r.json();
}
const saves = (profile) =>
  commands.filter((c) => c.profile === profile && c.rpc === 'save_family_expense_fx_delete_v2');
const allWrites = (profile) => commands.filter((c) => c.profile === profile).length;
async function selectCosts(page, trip) {
  await page.goto(servers.site + '/trips/' + trip);
  await costs(page);
}
async function logout(page, profile) {
  await page.goto(servers.site + '/dashboard');
  const mobile = page.getByRole('button', { name: 'Profile', exact: true });
  if (profile === 'phone') {
    await mobile.waitFor({ state: 'visible' });
    await mobile.click();
  } else await page.locator('nav:visible').getByRole('button').last().click();
  await page
    .getByRole('button', { name: /^Log ?out$/i })
    .last()
    .click();
  await page.waitForURL((url) => url.pathname === '/login');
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
      reviewer = input.reviewers[profile],
      trip = input.trips[profile],
      items = input.expenses[profile];
    let lose = '',
      lost = false,
      hold = false,
      releaseReply,
      held = false;
    const observe = (p) => p.on('pageerror', (e) => errors.push({ profile, message: e.message }));
    observe(page);
    await context.routeWebSocket('**/*', (ws) => {
      if (new URL(ws.url()).hostname !== '127.0.0.1') external.push(ws.url());
      ws.close();
    });
    context.on('response', (response) => {
      const req = response.request(),
        u = new URL(req.url());
      if (u.origin === input.api)
        calls.push({ profile, path: u.pathname, method: req.method(), status: response.status() });
    });
    await context.route('**/*', async (route) => {
      const req = route.request(),
        u = new URL(req.url());
      try {
        if ([servers.site, servers.other].includes(u.origin)) return route.continue();
        if (u.origin !== input.api) {
          assert(!req.headers().authorization && !req.headers().apikey);
          if (
            (u.origin === 'https://api.frankfurter.dev' && u.pathname === '/v2/rates') ||
            (u.origin === 'https://tile.openstreetmap.org' && /^\/\d+\/\d+\/\d+\.png$/.test(u.pathname))
          ) {
            blocked.push({ profile, origin: u.origin, path: u.pathname });
          } else external.push(u.origin + u.pathname);
          return route.abort();
        }
        const name = u.pathname.split('/').pop();
        if (
          req.method() === 'POST' &&
          ['save_family_expense_fx_delete_v2', 'review_family_expense_fx_delete_v2'].includes(name)
        ) {
          const body = req.postDataJSON();
          commands.push({ profile, rpc: name, body });
          if (lose === name) {
            const response = await route.fetch({ maxRetries: 0, maxRedirects: 0, timeout: 35000 });
            assert.equal(response.status(), 200, await response.text());
            lose = '';
            lost = true;
            await response.dispose();
            return route.abort('failed');
          }
          if (hold && name === 'save_family_expense_fx_delete_v2') {
            hold = false;
            const response = await route.fetch({ maxRetries: 0, maxRedirects: 0, timeout: 35000 });
            assert.equal(response.status(), 200, await response.text());
            held = true;
            await new Promise((resolve) => {
              releaseReply = resolve;
            });
            await route.fulfill({ response });
            await response.dispose();
            return;
          }
        }
        return route.continue();
      } catch (error) {
        routingErrors.push({ profile, path: u.pathname, message: String(error) });
        await route.abort('failed').catch(() => {});
      }
    });
    try {
      await login(page, servers.site, actor);
      check(profile, 'real_password_and_TOTP_login');
      await selectCosts(page, trip);
      let dialog = await openRemoval(page, items[0].name),
        confirm = dialog.getByRole('button', { name: 'Remove expense', exact: true });
      check(profile, 'saved_wide_money_FX_receipt_and_planning_visible_before_send', allWrites(profile) === 0);
      await confirmReachable(page, dialog, confirm, viewport, output, profile + '-direct-removal.png');
      await confirm.click();
      await dialog.waitFor({ state: 'detached' });
      check(
        profile,
        'direct_removal_uses_one_v2_original',
        saves(profile).length === 1 && saves(profile)[0].body.p_command.format === 'family.expense-fx-delete.v2'
      );
      let snapshot = await rpc(page, 'get_family_expense_snapshot_v3', { p_trip_id: trip });
      check(profile, 'direct_removal_is_in_fresh_cohort', !snapshot.entries.some((e) => e.state.id === items[0].id));
      dialog = await openRemoval(page, items[1].name);
      lose = 'save_family_expense_fx_delete_v2';
      lost = false;
      await dialog.getByRole('button', { name: 'Remove expense', exact: true }).click();
      await until(() => lost);
      await until(async () => (await localRows(page, 'mutationQueue')).length === 1);
      const retained = (await localRows(page, 'mutationQueue'))[0],
        count = allWrites(profile);
      check(profile, 'lost_real_commit_preserves_original');
      await page.reload();
      const inspect = page.getByRole('button', {
        name: 'Check original result: Expense in another currency',
        exact: true,
      });
      await inspect.waitFor();
      await inspect.click();
      await until(async () => (await localRows(page, 'mutationQueue')).length === 0);
      await costs(page);
      check(profile, 'cold_recovery_does_not_resend', allWrites(profile) === count);
      const meta = await localRows(page, 'syncMeta');
      check(profile, 'cold_recovery_preserves_operation_evidence', JSON.stringify(meta).includes(retained.id));
      for (const index of [2, 3, 4]) {
        dialog = await openRemoval(page, items[index].name, 'propose');
        await dialog.getByRole('button', { name: 'Submit removal proposal', exact: true }).click();
        await dialog.waitFor({ state: 'detached' });
      }
      dialog = await openProposal(page, items[2].name);
      check(
        profile,
        'Direct_authority_review_and_author_withdrawal_controls_are_available',
        (await dialog.getByRole('button', { name: 'Approve proposal', exact: true }).isEnabled()) &&
          (await dialog.getByRole('button', { name: 'Withdraw proposal', exact: true }).isEnabled())
      );
      await dialog.getByRole('button', { name: 'Withdraw proposal', exact: true }).click();
      await dialog.getByText('Withdrawn', { exact: true }).last().waitFor();
      await closeDialog(dialog);
      check(
        profile,
        'author_withdrawal_is_v2_and_retains_expense',
        commands.some(
          (c) =>
            c.profile === profile &&
            c.rpc === 'review_family_expense_fx_delete_v2' &&
            c.body.p_command.decision === 'withdraw'
        )
      );
      const reviewContext = await browser.newContext({
        viewport,
        serviceWorkers: 'block',
        locale: 'en-US',
        hasTouch: profile === 'phone',
        isMobile: profile === 'phone',
      });
      reviewContext.setDefaultTimeout(45000);
      const reviewPage = await reviewContext.newPage();
      observe(reviewPage);
      // Apply the same actual-service boundary and fault handling to the independent reviewer.
      await reviewContext.routeWebSocket('**/*', (ws) => {
        if (new URL(ws.url()).hostname !== '127.0.0.1') external.push(ws.url());
        ws.close();
      });
      await reviewContext.route('**/*', async (route) => {
        const req = route.request(),
          u = new URL(req.url());
        try {
          if (u.origin === servers.site) return route.continue();
          if (u.origin !== input.api) {
            assert(!req.headers().authorization && !req.headers().apikey);
            if (
              (u.origin === 'https://api.frankfurter.dev' && u.pathname === '/v2/rates') ||
              (u.origin === 'https://tile.openstreetmap.org' && /^\/\d+\/\d+\/\d+\.png$/.test(u.pathname))
            ) {
              blocked.push({ profile, origin: u.origin, path: u.pathname });
            } else external.push(u.origin + u.pathname);
            return route.abort();
          }
          const name = u.pathname.split('/').pop();
          if (name === 'review_family_expense_fx_delete_v2' && req.method() === 'POST') {
            commands.push({ profile, rpc: name, body: req.postDataJSON() });
            if (lose === name) {
              const response = await route.fetch({ maxRetries: 0, maxRedirects: 0, timeout: 35000 });
              assert.equal(response.status(), 200, await response.text());
              lose = '';
              lost = true;
              await response.dispose();
              return route.abort('failed');
            }
          }
          return route.continue();
        } catch (error) {
          routingErrors.push({ profile, path: u.pathname, message: String(error) });
          await route.abort('failed').catch(() => {});
        }
      });
      try {
        await login(reviewPage, servers.site, reviewer);
        await selectCosts(reviewPage, trip);
        dialog = await openProposal(reviewPage, items[3].name);
        confirm = dialog.getByRole('button', { name: 'Approve proposal', exact: true });
        await confirmReachable(reviewPage, dialog, confirm, viewport, output, profile + '-review.png');
        lose = 'review_family_expense_fx_delete_v2';
        lost = false;
        await confirm.click();
        await until(() => lost);
        await until(async () => (await localRows(reviewPage, 'mutationQueue')).length === 1);
        const reviewsBefore = allWrites(profile);
        await reviewPage.reload();
        await reviewPage
          .getByRole('button', { name: 'Check original result: Review of an expense in another currency', exact: true })
          .click();
        await until(async () => (await localRows(reviewPage, 'mutationQueue')).length === 0);
        await costs(reviewPage);
        check(profile, 'lost_reviewer_reply_recovers_without_resend', allWrites(profile) === reviewsBefore);
        dialog = await openProposal(reviewPage, items[4].name);
        await dialog.getByRole('button', { name: 'Reject proposal', exact: true }).click();
        await dialog
          .getByText('Expense proposal rejected. Current expenses have been refreshed.', { exact: true })
          .waitFor();
        await closeDialog(dialog);
        check(profile, 'independent_rejection_retains_saved_expense');
      } catch (error) {
        await save(output, profile + '-review-failure-private.json', {
          message: String(error),
          text: (await reviewPage.locator('body').innerText()).slice(0, 22000),
        });
        await reviewPage.screenshot({ path: path.join(output, profile + '-review-failure.png'), fullPage: true });
        throw error;
      } finally {
        await reviewContext.close();
      }
      // Positive approval must precede the unrelated removal that changes its captured collection.
      await selectCosts(page, trip);
      const peer = await context.newPage();
      observe(peer);
      await selectCosts(peer, trip);
      const peerDialog = await openRemoval(peer, items[6].name);
      dialog = await openRemoval(page, items[6].name);
      hold = true;
      held = false;
      await dialog.getByRole('button', { name: 'Remove expense', exact: true }).click();
      await until(() => held);
      const beforeCompete = saves(profile).length;
      await peerDialog.getByRole('button', { name: 'Remove expense', exact: true }).click();
      await new Promise((resolve) => setTimeout(resolve, 500));
      check(profile, 'competing_tab_cannot_send_while_original_is_held', saves(profile).length === beforeCompete);
      releaseReply();
      releaseReply = undefined;
      await dialog.waitFor({ state: 'detached' });
      await peerDialog
        .getByText('Removal not confirmed. Check the original request through Trip recovery.', { exact: true })
        .waitFor();
      check(profile, 'stale_competing_tab_never_resends_removed_row', saves(profile).length === beforeCompete);
      await peer.reload();
      await costs(peer);
      assert.equal(await peer.getByRole('button', { name: 'Remove ' + items[6].name, exact: true }).count(), 0);
      await peer.close();
      snapshot = await rpc(page, 'get_family_expense_snapshot_v3', { p_trip_id: trip });
      check(
        profile,
        'only_direct_approved_and_cross_tab_removals_apply',
        snapshot.entries.length === 3 &&
          snapshot.entries.every((e) => [items[2].id, items[4].id, items[5].id].includes(e.state.id))
      );
      check(
        profile,
        'remaining_wide_money_and_FX_unchanged',
        snapshot.entries.every((e) => e.state.total_minor === '9007199254740993' && e.fx.rate === '1.25000000')
      );
      const token = (await session(page)).access_token,
        original = await fetch(input.api + '/storage/v1/object/authenticated/trip-files/' + input.files[profile], {
          headers: { apikey: input.publicKey, authorization: 'Bearer ' + token },
        });
      assert.equal(original.status, 200);
      check(
        profile,
        'original_private_receipt_bytes_preserved',
        (await original.text()) === 'Synthetic compiled removal receipt\n'
      );
      const other = await context.newPage();
      observe(other);
      await other.goto(servers.other + '/trips/' + trip);
      await other.waitForURL((url) => url.pathname === '/login');
      await other.locator('input[type=email]').waitFor();
      check(profile, 'another_website_origin_does_not_inherit_private_session', !(await session(other)));
      await other.close();
      await selectCosts(page, trip);
      dialog = await openRemoval(page, items[5].name);
      const logoutPage = await context.newPage();
      observe(logoutPage);
      await logout(logoutPage, profile);
      await until(async () => !(await session(page)));
      await until(async () => (await page.getByRole('button', { name: 'Remove expense', exact: true }).count()) === 0);
      await login(logoutPage, servers.site, reviewer);
      check(profile, 'cross_tab_account_change_retires_old_removal', allWrites(profile) === 9);
      await logoutPage.close();
      check(profile, 'no_uncaught_App_errors', !errors.some((e) => e.profile === profile));
    } catch (error) {
      releaseReply?.();
      await save(output, profile + '-failure-private.json', {
        message: String(error),
        url: page.url(),
        text: (await page.locator('body').innerText()).slice(0, 22000),
        calls,
        commands,
        errors,
        external,
        routingErrors,
      });
      await page.screenshot({ path: path.join(output, profile + '-failure.png'), fullPage: true });
      throw error;
    } finally {
      await context.close();
    }
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  assert.deepEqual(routingErrors, []);
  for (const [name, sha] of Object.entries(input.manifest)) {
    const { hash } = await import('./helpers/compiledRemovalApp.mjs');
    assert.equal(hash(await readFile(path.join(input.artifact, name))), sha);
  }
  await save(output, 'commands-private.json', commands);
  await save(output, 'browser-proof.json', {
    format: 'family.removal-app301-browser.v1',
    complete: true,
    checks: results,
    check_count: results.length,
    profiles: ['desktop', 'phone'],
    uncaught_errors: errors,
    external_requests: external,
    blocked_public_widgets: blocked,
    actual_compiled_App: true,
    real_UI_Auth_REST_Storage_IndexedDB_Web_Locks: true,
    cross_tab_competition_and_private_end: true,
  });
} finally {
  await save(output, 'browser-diagnostics-private.json', { errors, external, calls, routingErrors });
  await browser?.close();
  await owner?.close();
  await servers.close();
}

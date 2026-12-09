/** Exact compiled App, real local Auth/REST/Storage, synthetic data only. */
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
import { openRemoval } from './helpers/compiledRemovalApp.mjs';
const file = path.resolve(process.argv[2]);
assert(
  file.startsWith('/private/tmp/family-copy-app302-site-') && path.basename(file) === 'browser-input-private.json'
);
const input = JSON.parse(await readFile(file, 'utf8')),
  output = path.dirname(file);
assert.equal(input.api, 'http://127.0.0.1:58071');
assert.match(input.browserNonce, /^[a-f0-9]{32}$/);
const checks = [],
  errors = [],
  external = [],
  blocked = [],
  routingErrors = [],
  commands = [],
  calls = [],
  servers = await artifactServers(input);
const record = (profile, name, ok = true) => {
  assert.equal(ok, true, name);
  assert(!checks.some((c) => c.profile === profile && c.name === name));
  checks.push({ profile, name });
  console.log(JSON.stringify({ profile, passed: name }));
};
const COPY = 'copy_family_trip_with_removal_history_v2',
  OUTCOME = 'get_family_trip_removal_copy_outcome_v3';
let browser, owner;
async function copyDialog(page, profile, fresh = false) {
  await page.goto(servers.site + '/dashboard');
  const title = 'Compiled settlements ' + profile;
  const parent = page
    .getByText(title, { exact: true })
    .first()
    .locator('xpath=ancestor::*[.//button[@aria-label="Duplicate"]][1]');
  await parent.getByRole('button', { name: 'Duplicate', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Copy this trip?', exact: true });
  await until(
    async () =>
      (await d
        .getByRole('button', { name: fresh ? 'Prepare another copy' : 'Copy trip', exact: true })
        .isEnabled()
        .catch(() => false)) ||
      (await d
        .getByRole('button', { name: 'Check saved result', exact: true })
        .isEnabled()
        .catch(() => false)) ||
      (await d
        .getByRole('button', { name: 'Refresh copied trip', exact: true })
        .isEnabled()
        .catch(() => false))
  );
  if (fresh) await d.getByRole('button', { name: 'Prepare another copy', exact: true }).click();
  return d;
}
const journal = async (page) =>
  (await localRows(page, 'syncMeta')).find((m) => m.key === 'family-booking-creation-archive')
    ?.familyBookingCreationArchive;
const rawRow = async (page) => (await localRows(page, 'mutationQueue'))[0];
try {
  ({ browser, owner } = await launchOwnedBrowser(input, output));
  for (const [profile, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
    ['phone', { width: 390, height: 844 }],
  ]) {
    const ctx = await browser.newContext({
      viewport,
      locale: 'en-US',
      serviceWorkers: 'block',
      hasTouch: profile === 'phone',
      isMobile: profile === 'phone',
    });
    ctx.setDefaultTimeout(45000);
    const page = await ctx.newPage(),
      fault = { before: '', lose: '', lost: false, confirm: false, destination: null, confirmBlocked: 0 },
      a = input.actors[profile],
      trip = input.trips[profile];
    page.on('pageerror', (e) => errors.push({ profile, message: e.message }));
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
        calls.push({ profile, path: u.pathname, method: req.method() });
        if (
          fault.confirm &&
          fault.destination &&
          req.method() === 'GET' &&
          u.pathname === '/rest/v1/trips' &&
          u.searchParams.get('id') === 'eq.' + fault.destination
        ) {
          fault.confirmBlocked++;
          return route.abort('failed');
        }
        if (
          req.method() === 'POST' &&
          [COPY, 'save_family_expense_fx_delete_v2', 'save_family_expense_planning_command_v1'].includes(name)
        ) {
          const body = req.postDataJSON(),
            s = await session(page);
          assert.equal(body.p_command.scope.user_id, s.user.id);
          commands.push({ profile, rpc: name, body, authenticated_user: s.user.id });

          if (fault.before === name) {
            fault.before = '';
            fault.lost = true;
            return route.abort('failed');
          }
        }
        if (req.method() === 'POST' && name === COPY && fault.confirm) {
          const response = await route.fetch({ maxRetries: 0, maxRedirects: 0, timeout: 35000 });
          assert.equal(response.status(), 200, await response.text());
          const ack = await response.json();
          assert.match(ack.destination_trip_id, /^[a-f0-9-]{36}$/);
          fault.destination = ack.destination_trip_id;
          await route.fulfill({ response });
          await response.dispose();
          return;
        }
        if (req.method() === 'POST' && fault.lose === name) {
          const response = await route.fetch({ maxRetries: 0, maxRedirects: 0, timeout: 35000 });
          assert.equal(response.status(), 200, await response.text());
          fault.lose = '';
          fault.lost = true;
          await response.dispose();
          return route.abort('failed');
        }
        return route.continue();
      } catch (e) {
        routingErrors.push({ profile, path: u.pathname, message: String(e) });
        return route.abort('failed').catch(() => {});
      }
    });
    try {
      await login(page, servers.site, a);
      record(profile, 'actual_password_TOTP_and_dashboard');
      await page.goto(servers.site + '/trips/' + trip);
      await costs(page);
      await page
        .getByRole('button', { name: 'Planning counts · ' + input.expenses[profile][0].name, exact: true })
        .click();
      const p = page.getByRole('region', { name: 'Planning counts', exact: true });
      await p.getByRole('button', { name: 'Load current counts', exact: true }).click();
      await p.getByLabel('Persons', { exact: true }).fill('4');
      await p.getByLabel('Days', { exact: true }).fill('5');
      await p.getByRole('button', { name: 'Save counts', exact: true }).click();
      await until(
        async () =>
          commands.some((c) => c.profile === profile && c.rpc === 'save_family_expense_planning_command_v1') &&
          (await localRows(page, 'mutationQueue')).length === 0
      );
      record(profile, 'inline_planning_counts_saved_through_real_command');
      await page.reload();
      await costs(page);
      const remove = await openRemoval(page, input.expenses[profile][1].name);
      await remove.getByRole('button', { name: 'Remove expense', exact: true }).click();
      await remove.waitFor({ state: 'detached' });
      record(profile, 'real_planning_aware_removal_before_copy');
      const startCount = () => commands.filter((c) => c.profile === profile && c.rpc === COPY).length;
      let d = await copyDialog(page, profile);
      await d
        .getByText(
          'Earlier expense removals and reviews are kept as frozen source history. They are not performed again.',
          { exact: true }
        )
        .waitFor();
      await confirmReachable(
        page,
        d,
        d.getByRole('button', { name: 'Copy trip', exact: true }),
        viewport,
        output,
        profile + '-copy.png'
      );
      await d.getByRole('button', { name: 'Copy trip', exact: true }).click();
      await d.waitFor({ state: 'detached' });
      record(profile, 'copy_uses_v2_and_confirms_fresh_destination');
      d = await copyDialog(page, profile, true);
      fault.lose = COPY;
      fault.lost = false;
      await d.getByRole('button', { name: 'Copy trip', exact: true }).click();
      await until(() => fault.lost);
      await until(async () => await d.getByRole('button', { name: 'Retry saved copy', exact: true }).isEnabled());
      const held = await rawRow(page),
        count = startCount();
      assert.equal(held.body.format, 'family.trip-planning-copy-original.v2');
      await page.reload();
      d = await copyDialog(page, profile);
      await d.getByRole('button', { name: 'Check saved result', exact: true }).click();
      await d.waitFor({ state: 'detached' });
      record(profile, 'cold_lost_commit_inspection_never_resends', startCount() === count);
      record(
        profile,
        'original_bytes_retained_after_confirmation',
        JSON.stringify(await localRows(page, 'syncMeta')).includes(JSON.stringify(held.body))
      );
      d = await copyDialog(page, profile, true);
      fault.before = COPY;
      fault.lost = false;
      await d.getByRole('button', { name: 'Copy trip', exact: true }).click();
      await until(() => fault.lost);
      await until(async () => await d.getByRole('button', { name: 'Retry saved copy', exact: true }).isEnabled());
      const unknown = await rawRow(page);
      await d.getByRole('button', { name: 'Check saved result', exact: true }).click();
      await until(async () => await d.getByRole('button', { name: 'Retry saved copy', exact: true }).isEnabled());
      assert.deepEqual((await rawRow(page)).body, unknown.body);
      await d.getByRole('button', { name: 'Retry saved copy', exact: true }).click();
      await d.waitFor({ state: 'detached' });
      const resends = commands.filter(
        (c) => c.profile === profile && c.rpc === COPY && c.body.p_command.operation_id === unknown.id
      );
      record(
        profile,
        'explicit_unknown_retry_uses_same_original_after_inspection',
        resends.length === 2 && JSON.stringify(resends[0].body) === JSON.stringify(resends[1].body)
      );
      d = await copyDialog(page, profile, true);
      fault.before = COPY;
      fault.lost = false;
      await d.getByRole('button', { name: 'Copy trip', exact: true }).click();
      await until(() => fault.lost);
      await until(async () => await d.getByRole('button', { name: 'Stop saved copy', exact: true }).isEnabled());
      const stopping = await rawRow(page);
      fault.lose = OUTCOME;
      fault.lost = false;
      await d.getByRole('button', { name: 'Stop saved copy', exact: true }).click();
      await until(() => fault.lost);
      await page.reload();
      d = await copyDialog(page, profile);
      await d.getByRole('button', { name: 'Check saved result', exact: true }).click();
      await d
        .getByText('This request was cancelled and cannot create a new trip. Its history remains saved.', {
          exact: true,
        })
        .waitFor();
      record(
        profile,
        'lost_stop_is_recovered_without_rearming_or_copy',
        !(await d.getByRole('button', { name: 'Retry saved copy', exact: true }).count()) &&
          commands.filter(
            (c) => c.profile === profile && c.rpc === COPY && c.body.p_command.operation_id === stopping.id
          ).length === 1
      );
      await d.getByRole('button', { name: 'Close', exact: true }).last().click();
      await d.waitFor({ state: 'detached' });
      d = await copyDialog(page, profile, true);
      fault.confirm = true;
      await d.getByRole('button', { name: 'Copy trip', exact: true }).click();
      await d.getByRole('button', { name: 'Refresh copied trip', exact: true }).waitFor();
      const doneCount = startCount();
      record(profile, 'failed_current_destination_read_keeps_committed_copy', fault.confirmBlocked > 0);
      fault.confirm = false;
      await d.getByRole('button', { name: 'Refresh copied trip', exact: true }).click();
      await d.waitFor({ state: 'detached' });
      record(profile, 'confirmation_retry_never_repeats_copy', startCount() === doneCount);
      await page.reload();
      record(
        profile,
        'all_originals_terminal_and_no_legacy_writer',
        !(await localRows(page, 'mutationQueue')).length &&
          !calls.some((c) => c.profile === profile && c.path.includes('copy_family_trip_with_planning_v1'))
      );
      await save(output, profile + '-retained-originals-private.json', await localRows(page, 'syncMeta'));
    } catch (e) {
      await save(output, profile + '-failure-view-private.json', {
        url: page.url(),
        text: await page.locator('body').innerText(),
      });
      await page.screenshot({ path: path.join(output, profile + '-failure.png'), fullPage: true });
      throw e;
    } finally {
      await ctx.close();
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
    real_RPC_calls: calls.length,
  });
} catch (e) {
  await save(output, 'browser-failure-private.json', {
    message: String(e),
    stack: e.stack,
    checks,
    errors,
    external,
    routingErrors,
    last_calls: calls.slice(-10),
  });
  throw e;
} finally {
  await browser?.close();
  await owner?.close();
  await servers.close();
}

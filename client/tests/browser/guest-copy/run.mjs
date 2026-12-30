/* global window, document, innerWidth */
import console from 'node:console';
import process from 'node:process';
import { URL } from 'node:url';
// Shared dialog in desktop/phone Chromium, genuine owned Auth/RPC/IndexedDB.
// Development fixture with narrow header/list projections, not whole-App or release acceptance.
import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
const file = path.resolve(process.argv[2] ?? '');
assert.match(file, /^\/private\/tmp\/family-guest-copy-dialog322-[^/]+\/browser-input-private.json$/);
const c = JSON.parse(await readFile(file, 'utf8')),
  out = path.dirname(file);
assert.equal(c.api, 'http://127.0.0.1:58071');
assert.equal(c.site, 'http://127.0.0.1:5796');
assert.match(c.browserNonce, /^[a-f0-9]{32}$/);
const checks = [],
  errors = [],
  external = [],
  wire = [];
let browser, owner;
const record = (profile, name) => {
  checks.push({ profile, name });
  console.log(JSON.stringify({ profile, name, passed: true }));
};
const snapshot = (page) => page.evaluate(() => window.guestCopyProbe.snapshot());
try {
  owner = await chromium.launchServer({
    channel: 'chrome',
    headless: true,
    host: '127.0.0.1',
    args: ['--disable-background-networking', '--disable-sync', '--family-qa-owner=' + c.browserNonce],
  });
  const parts = execFileSync('/bin/ps', ['-o', 'pid=,ppid=,pgid=,uid=,lstart=', '-p', String(owner.process().pid)], {
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C' },
  })
    .trim()
    .split(/\s+/);
  const [pid, parent_pid, pgid, uid] = parts.slice(0, 4).map(Number);
  assert.equal(parent_pid, process.pid);
  assert.equal(pgid, pid);
  assert.equal(uid, process.getuid());
  await writeFile(
    out + '/chromium-owner-private.json',
    JSON.stringify({
      format: 'family-booking-chromium-owner.v1',
      nonce: c.browserNonce,
      parent_pid,
      pid,
      pgid,
      uid,
      lstart: parts.slice(4).join(' '),
    }) + '\n',
    { mode: 0o600 }
  );
  browser = await chromium.connect(owner.wsEndpoint());
  for (const [profile, viewport] of [
    ['desktop', { width: 1440, height: 1000 }],
    ['phone', { width: 390, height: 844 }],
  ]) {
    const context = await browser.newContext({
      viewport,
      locale: 'en-US',
      hasTouch: profile === 'phone',
      isMobile: profile === 'phone',
      serviceWorkers: 'block',
    });
    context.setDefaultTimeout(20000);
    let fault = '',
      missingPeople = false;
    const calls = [];
    await context.addInitScript(
      (input) => {
        window.guestCopyInput = input;
      },
      {
        api: c.api,
        user: c.user,
        person: c.person,
        family: c.family,
        trip: c.trip,
        native_user: profile === 'desktop' ? 322601 : 322602,
        session: c.owner_session,
      }
    );
    await context.route('**/*', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (url.origin === c.site) return route.continue();
      if (url.origin !== c.api) {
        external.push(url.origin);
        return route.abort();
      }
      const name = url.pathname.split('/').pop();
      calls.push(name);
      if (request.method() === 'POST' && name === 'copy_family_trip_with_guest_identities_v3') {
        wire.push({ profile, name, command: request.postDataJSON().p_command });
        if (fault === 'before-save') {
          fault = '';
          return route.abort();
        }
        if (fault === 'after-save') {
          fault = '';
          const r = await route.fetch();
          assert.equal(r.status(), 200);
          return route.abort();
        }
      }
      if (
        request.method() === 'POST' &&
        name === 'get_family_trip_guest_copy_outcome_v3' &&
        request.postDataJSON().p_cancel &&
        fault === 'after-cancel'
      ) {
        fault = '';
        const r = await route.fetch();
        assert.equal(r.status(), 200);
        return route.abort();
      }
      if (request.method() === 'POST' && name === 'get_family_trip_people_view_v1' && missingPeople)
        return route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'fixture_people_unavailable', message: 'Destination people unavailable' }),
        });
      return route.continue();
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => errors.push({ profile, message: error.message }));
    const load = async () => {
      await page.goto(c.site + '/tests/browser/guest-copy/index.html');
      await page.getByRole('button', { name: 'Open copy dialog', exact: true }).waitFor();
    };
    const click = async (name) => {
      const b = page.getByRole('dialog').getByRole('button', { name, exact: true });
      await expect(b).toBeEnabled();
      await b.click();
    };
    const open = async () => {
      await page.getByRole('button', { name: 'Open copy dialog', exact: true }).click();
      await page.getByRole('dialog').waitFor();
    };
    const close = async () => {
      await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).last().click();
      await page.getByRole('dialog').waitFor({ state: 'detached' });
    };
    const saves = () => calls.filter((n) => n === 'copy_family_trip_with_guest_identities_v3').length;
    const newCopy = async () => {
      await open();
      await click('Prepare another copy');
    };
    try {
      await load();
      const db = (await snapshot(page)).database,
        before = calls.length;
      await open();
      await expect(page.getByRole('dialog').getByRole('button', { name: 'Copy trip', exact: true })).toBeEnabled();
      assert.equal(calls.length, before);
      record(profile, 'opening_reads_only_local_originals');
      await expect(
        page.getByText(
          'Family members stay linked. Each guest is copied separately for the new trip. Attendance and booking travelers are kept.'
        )
      ).toBeVisible();
      await page.getByRole('dialog').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      const box = await page.getByRole('dialog').boundingBox();
      assert(box && box.x >= 0 && box.x + box.width <= viewport.width + 1);
      assert(box.y >= 0 && box.y + box.height <= viewport.height + 1);
      const footer = await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Copy trip', exact: true })
        .boundingBox();
      assert(footer && footer.y >= 0 && footer.y + footer.height <= viewport.height + 1);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: out + '/' + profile + '-dialog.png' });
      record(profile, 'guest_explanation_and_dialog_fit_viewport');
      await click('Copy trip');
      await page.getByText('Copied trip confirmed', { exact: true }).waitFor();
      assert.equal(saves(), 1);
      assert(calls.includes('get_family_trip_people_view_v1'));
      assert.equal((await snapshot(page)).queue.length, 0);
      record(profile, 'shared_dialog_saves_and_reads_current_people_before_success');
      await newCopy();
      fault = 'after-save';
      await click('Copy trip');
      await page.getByRole('alert').waitFor();
      assert.equal(fault, '');
      const held = (await snapshot(page)).queue[0];
      assert(held);
      const sent = saves();
      await close();
      await load();
      assert.equal((await snapshot(page)).database, db);
      const beforeOpen = calls.length;
      await open();
      await page.getByRole('button', { name: 'Check saved result', exact: true }).waitFor();
      assert.equal(calls.length, beforeOpen);
      assert.equal(saves(), sent);
      record(profile, 'cold_page_reload_preserves_attempt_without_replay');
      await click('Check saved result');
      await page.getByText('Copied trip confirmed', { exact: true }).waitFor();
      assert.equal(saves(), sent);
      assert.deepEqual((await snapshot(page)).entries.find((e) => e.entry.id === held.id).entry.row, held);
      record(profile, 'explicit_inspection_recovers_commit_without_second_copy');
      await newCopy();
      missingPeople = true;
      await click('Copy trip');
      await page.getByRole('alert').waitFor();
      await page.getByRole('button', { name: 'Refresh copied trip', exact: true }).waitFor();
      assert.equal((await snapshot(page)).queue.length, 0);
      assert.equal(await page.getByText('Copied trip confirmed', { exact: true }).count(), 0);
      const copies = saves();
      missingPeople = false;
      await click('Refresh copied trip');
      await page.getByText('Copied trip confirmed', { exact: true }).waitFor();
      assert.equal(saves(), copies);
      record(profile, 'failed_destination_people_read_preserves_commit_and_refresh_never_copies_again');
      await newCopy();
      fault = 'before-save';
      await click('Copy trip');
      await page.getByRole('alert').waitFor();
      fault = 'after-cancel';
      await click('Stop saved copy');
      await page
        .getByText('Cancellation is not confirmed. Check the saved result; this request will not be resent.', {
          exact: true,
        })
        .waitFor();
      assert.equal(await page.getByRole('button', { name: 'Retry saved copy', exact: true }).count(), 0);
      assert.equal(fault, '');
      await close();
      await load();
      await open();
      await click('Check saved result');
      await page
        .getByText('This request was cancelled and cannot create a new trip. Its history remains saved.', {
          exact: true,
        })
        .waitFor();
      assert.equal((await snapshot(page)).queue.length, 0);
      record(profile, 'lost_cancellation_reply_cold_recovers_without_resend');
      await close();
      await page.evaluate(() => window.guestCopyProbe.prepare());
      await page.evaluate(() => window.guestCopyProbe.offline(true));
      const network = calls.length;
      await open();
      await click('Withdraw unsubmitted copy');
      await page
        .getByText('This unsubmitted request was withdrawn. Its original remains saved on this device.', {
          exact: true,
        })
        .waitFor();
      assert.equal(calls.length, network);
      record(profile, 'offline_withdrawal_needs_no_Auth_or_RPC');
      await close();
      await page.evaluate(() => window.guestCopyProbe.offline(false));
      await open();
      await page.keyboard.press('Tab');
      assert(await page.getByRole('dialog').evaluate((el) => el.contains(document.activeElement)));
      await page.evaluate(() => window.guestCopyProbe.expire());
      await page.getByText('This view ended. Reopen Copy trip in your current account.', { exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Copy trip', exact: true }).count(), 0);
      record(profile, 'session_end_hides_originals_and_keyboard_focus_stays_in_dialog');
      assert.equal(errors.filter((e) => e.profile === profile).length, 0);
      record(profile, 'no_unhandled_browser_errors');
    } catch (error) {
      await writeFile(
        out + '/' + profile + '-failure-private.json',
        JSON.stringify(
          { error: String(error), body: await page.locator('body').innerText(), calls, errors, external },
          null,
          2
        ),
        { mode: 0o600 }
      );
      await page.screenshot({ path: out + '/' + profile + '-failure.png' });
      throw error;
    } finally {
      await context.close();
    }
  }
  assert.deepEqual(external, []);
  const proof = {
    format: 'family.guest-copy-dialog-browser322.v1',
    complete: true,
    checks,
    check_count: checks.length,
    real_Auth_RPC_IDB_WebLocks: true,
    whole_App: false,
    exact_compiled_artifact: false,
    external_requests: external,
    errors,
  };
  await writeFile(out + '/browser-proof.json', JSON.stringify(proof, null, 2) + '\n', { mode: 0o600 });
  await writeFile(out + '/wire-private.json', JSON.stringify(wire, null, 2) + '\n', { mode: 0o600 });
  console.log(JSON.stringify({ complete: true, checks: checks.length }));
} finally {
  await browser?.close();
  await owner?.close();
}

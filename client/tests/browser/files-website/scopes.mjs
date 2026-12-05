/* global fetch, performance */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import path from 'node:path';

export function scopeHooks() {
  let block = false,
    hold = null;
  const blocked = [];
  const releases = new Set();
  return {
    blocked,
    blockSelection() {
      block = true;
    },
    holdBytes() {
      assert.equal(hold, null);
      let entered = false, release;
      const wait = new Promise((resolve) => {
        release = resolve;
      });
      releases.add(release);
      hold = { entered: () => { entered = true; }, wait };
      return { reached: () => entered, release };
    },
    async before(route, url) {
      if (block && url.pathname.endsWith('/execute_family_trip_file_selection_v1')) {
        block = false;
        blocked.push(route.request().postDataJSON().p_command);
        await route.abort('failed');
        return true;
      }
      return false;
    },
    async after(url, request) {
      if (hold && request.method() === 'GET' && url.pathname.startsWith('/storage/v1/object/sign/trip-files/')) {
        const next = hold;
        hold = null;
        next.entered();
        await next.wait;
      }
    },
    assertDrained() {
      assert.equal(hold, null);
      assert.equal(block, false);
    },
    dispose() { for (const release of releases) release(); },
  };
}

export async function runScopes({
  page,
  context,
  f,
  actor,
  phone,
  profile,
  out,
  expect,
  record,
  facts,
  section,
  closeSheet,
  hooks,
  requests,
  selections,
  token,
  signIn,
  loseSelectionReply,
  observations,
}) {
  const name = `Scope original ${profile}.png`;
  const bytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==',
    'base64'
  );
  const image = () => page.getByRole('img', { name, exact: true }).first();
  const ready = () =>
    expect
      .poll(async () => (await facts()).active.files.some((r) => r.context.state.original_name === name))
      .toBe(true);
  const row = () =>
    page
      .getByText(name, { exact: true })
      .first()
      .locator(
        phone
          ? 'xpath=ancestor::div[./button[@aria-label]][1]'
          : 'xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," group ")][1]'
      );
  const quiet = () => expect(page.locator('.nomad-toast')).toHaveCount(0, { timeout: 20000 });
  const closePreview = () => page.getByRole('button', { name: 'Close', exact: true }).last().click();
  const denials = () => requests.filter(r => r.profile === profile && r.status === 403).length;
  const executeCount = () => selections.filter((r) => r.profile === profile).length;
  const control = async (action) => {
    const r = await context.request.post(f.api + '/__fixture/scope', {
      headers: { 'x-fixture-control': f.scope_control },
      data: { profile, action },
    });
    assert.equal(r.status(), 200);
  };
  const deniedBlob = async (value) =>
    expect
      .poll(() =>
        page.evaluate(async (url) => {
          try {
            return (await fetch(url)).ok;
          } catch {
            return false;
          }
        }, value)
      )
      .toBe(false);
  const open = async () => {
    await quiet();
    await page.getByText(name, { exact: true }).first().click();
  };
  const openReady = async () => {
    await open();
    await expect(image()).toBeVisible();
    await expect.poll(() => image().evaluate((img) => img.naturalWidth)).toBe(1);
    const url = await image().getAttribute('src');
    assert.ok(url.startsWith('blob:'));
    return url;
  };
  const trash = async () => {
    await quiet();
    if (phone) {
      await row().getByRole('button', { name: 'More options', exact: true }).click();
      await page
        .getByRole('dialog', { name, exact: true })
        .getByRole('button', { name: 'Delete', exact: true })
        .click();
      await page
        .getByRole('dialog', { name: 'Delete', exact: true })
        .getByRole('button', { name: 'Delete', exact: true })
        .click();
    } else await row().getByRole('button', { name: 'Delete', exact: true }).click();
  };
  const cancel = async (dismiss) => {
    await page.getByRole('button', { name: 'Cancel original file selection…', exact: true }).click();
    const group = page.getByRole('group', { name: 'Confirm cancellation of original save', exact: true });
    await expect(group).toBeVisible();
    await group
      .getByRole('button', { name: dismiss ? 'Keep original save' : 'Confirm cancellation', exact: true })
      .click();
  };
  const logout = async (tab) => {
    if (phone) await tab.getByRole('button', { name: 'Profile', exact: true }).click();
    else await tab.locator('nav button').filter({ has: tab.locator('.lucide-chevron-down') }).last().click();
    await tab.getByRole('button', { name: /^Log ?out$/i }).click();
    await expect(tab.locator('input[type=email]')).toBeVisible();
  };

  // The selection case leaves Trash open; return to the native file chooser.
  if (await page.getByRole('dialog').filter({ visible: true }).count()) await closeSheet();
  if (!phone && await page.getByRole('button', { name: 'Empty Trash', exact: true }).isVisible())
    await page.getByRole('button', { name: 'Trash', exact: true }).first().click();
  await section();
  if (phone) {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Upload', exact: true }).click();
    await (await chooser).setFiles({ name, mimeType: 'image/png', buffer: bytes });
  } else await page.locator('input[type=file]').first().setInputFiles({ name, mimeType: 'image/png', buffer: bytes });
  await ready();
  if (!phone && (await page.getByRole('dialog').filter({ visible: true }).count())) await closeSheet();
  await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  record(profile, 'native scope original upload uses actual private Storage bytes');

  hooks.blockSelection();
  const count = executeCount();
  await trash();
  await expect(page.getByRole('button', { name: 'Check original selected file results', exact: true })).toBeVisible();
  await cancel(true);
  assert.equal(executeCount(), count);
  await cancel(false);
  await expect(page.getByRole('button', { name: 'Check original selected file results', exact: true })).toHaveCount(0);
  const retainedMenu = page.getByRole('dialog', { name, exact: true });
  if (phone && await retainedMenu.isVisible()) {
    await retainedMenu.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(retainedMenu).toHaveCount(0);
  }
  await section();
  await ready();
  assert.equal(executeCount(), count);
  record(profile, 'native two-step cancellation leaves an unreceived selection unapplied');
  const command = hooks.blocked[0];
  assert.ok(command);
  const replay = await context.request.post(f.api + '/rest/v1/rpc/execute_family_trip_file_selection_v1', {
    headers: { apikey: f.anonymous_gateway_jwt, Authorization: 'Bearer ' + token() },
    data: { p_command: command },
  });
  assert.equal(replay.status(), 409);
  await ready();
  observations.push({ profile, cancelled_command: command, cancelled_replay_status: replay.status() });
  record(profile, 'independent exact cancelled selection replay is refused by real SQL');

  const closed = hooks.holdBytes();
  await open();
  await expect.poll(closed.reached).toBe(true);
  await closePreview();
  closed.release();
  await expect(image()).toHaveCount(0);
  await quiet();
  await expect(image()).toHaveCount(0);
  record(profile, 'closing a pending native preview refuses its late private response');

  // Establish a same-document router history entry by opening the native Trip card.
  await page.goto(f.logical_site + '/dashboard');
  await page.getByText(`Files website ${profile}`, { exact: true }).first().click();
  await section();
  const routed = await openReady();
  const routeDocument = await page.evaluate(() => performance.timeOrigin);
  await page.goBack();
  await expect(page).toHaveURL(/\/dashboard/);
  assert.equal(await page.evaluate(() => performance.timeOrigin), routeDocument);
  await expect(image()).toHaveCount(0);
  await deniedBlob(routed);
  record(profile, 'browser Back through the native Trip route revokes the prior preview lease');
  await page.getByText(`Files website ${profile}`, { exact: true }).first().click();
  await section();

  const late = hooks.holdBytes();
  await open();
  await expect.poll(late.reached).toBe(true);
  await control('suspend');
  late.release();
  await expect(image()).toHaveCount(0);
  await expect.poll(() => requests.filter((r) => r.profile === profile && r.status === 403).length).toBeGreaterThan(0);
  await quiet();
  await expect(image()).toHaveCount(0);
  record(profile, 'real membership suspension during byte delivery refuses late preview publication');
  await page.reload();
  await expect(page.getByText(/This family membership is suspended/)).toBeVisible();
  await page.screenshot({ path: path.join(out, profile + '-membership-denied.png'), fullPage: true });
  await expect(page.getByText(name, { exact: true })).toHaveCount(0);
  await control('restore');
  await page.goto(f.logical_site + '/trips/' + actor.trip_id);
  await section();
  await ready();
  record(profile, 'cold denied membership cannot open prior files and reinstatement reloads fresh authority');

  const signedOut = await openReady();
  const accountDocument = await page.evaluate(() => performance.timeOrigin);
  const tab = await context.newPage();
  await tab.goto(f.logical_site + '/dashboard');
  await logout(tab);
  await expect(page.locator('input[type=email]')).toBeVisible();
  assert.equal(await page.evaluate(() => performance.timeOrigin), accountDocument);
  await expect(image()).toHaveCount(0);
  await deniedBlob(signedOut);
  await tab.close();
  record(profile, 'native logout in another tab retires the original account preview');
  const beforeOther = denials();
  await signIn(f.other_actor);
  await page.goto(f.logical_site + '/trips/' + actor.trip_id);
  await expect.poll(denials).toBeGreaterThan(beforeOther);
  await expect(page.getByText(name, { exact: true })).toHaveCount(0);
  await page.goto(f.logical_site + '/dashboard');
  await logout(page);
  record(profile, 'a different signed-in Family cannot acquire the prior account Trip files');
  await signIn(actor);
  await page.goto(f.logical_site + '/trips/' + actor.trip_id);
  await section();
  await ready();
  const renewed = await openReady();
  assert.notEqual(renewed, signedOut);
  await closePreview();
  await deniedBlob(renewed);
  record(profile, 'returning owner acquires a new private lease through fresh sign-in and membership');

  const beforeCommitted = executeCount();
  loseSelectionReply();
  await trash();
  await expect
    .poll(async () => (await facts()).trash.files.some((r) => r.state.file.original_name === name))
    .toBe(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Check original selected file results', exact: true })).toBeVisible();
  await cancel(false);
  await expect(page.getByRole('button', { name: 'Check original selected file results', exact: true })).toHaveCount(0);
  assert.equal(executeCount(), beforeCommitted + 1);
  await section();
  await page.getByRole('button', { name: 'Trash', exact: true }).first().click();
  await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Empty Trash', exact: true }).first()).toBeEnabled();
  const restoredControls = page.getByText(name, { exact: true }).first().locator(phone
    ? 'xpath=ancestor::div[./div/button[@aria-label="Restore"]][1]'
    : 'xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," group ")][1]');
  await expect(restoredControls.getByRole('button', { name: 'Restore', exact: true })).toBeEnabled();
  await page.screenshot({ path: path.join(out, profile + '-scope-recovery.png'), fullPage: true });
  record(profile, 'native cancel inspection preserves a completed selection without another execute');
  hooks.assertDrained();
}

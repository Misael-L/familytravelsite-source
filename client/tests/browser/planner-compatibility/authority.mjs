import assert from 'node:assert/strict';

// Primary-profile role/session acceptance without a QA bridge or injected store state.
export async function qualifyAuthority(h) {
  const {
    page,
    actor,
    stranger,
    profile,
    expect,
    rows,
    trip,
    editTransport,
    canonical,
    login,
    signout,
    peer,
    writes,
    statuses,
    setPhase,
    site,
  } = h;
  const record = (label) => h.record(profile, label);
  const load = async (target, account) => {
    await target.goto(site + '/login');
    await login(target, account);
    await target.goto(site + '/trips/' + actor.config.trip_id);
  };
  const workspace = async () => {
    await page.getByRole('button', { name: 'Lodgings · Trash · Family review', exact: true }).click();
    await expect(page.getByRole('region', { name: 'Active lodgings', exact: true })).toBeVisible();
  };
  const stay = (packet) => packet.lodgings.stays.find((x) => x.calendar.stay_id === actor.config.stay_id);
  const note = (packet) =>
    packet.transport.booking_view.bookings.find((x) => x.record.id === actor.config.normalized_id).record.notes;
  setPhase('owner-draft');
  await trip();
  const original = stay(await canonical());
  await editTransport(page);
  await page.getByLabel('Booking notes', { exact: true }).fill('Unsaved primary owner draft');
  const unsaved = writes.length;
  await signout();
  assert.equal(writes.length, unsaved);
  await expect(page.getByLabel('Booking notes', { exact: true })).toHaveCount(0);
  record('primary candidate actual global sign-out closes an unsaved private editor without writing it');

  setPhase('child');
  await load(page, actor.child);
  await page.getByRole('button', { name: 'Transports', exact: true }).click();
  const child = await canonical();
  assert.equal(child.scope.person_id, actor.child.person);
  await page.getByText('Normalized native flight', { exact: true }).first().click();
  const detail = page.getByRole('dialog', { name: 'Normalized native flight', exact: true });
  await expect(detail.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: profile === 'phone' ? 'Add transport' : 'Transport', exact: true })
  ).toHaveCount(0);
  await detail.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('button', { name: 'Plan', exact: true }).first().click();
  await expect(page.getByRole('button', { name: 'Choose dates', exact: true })).toHaveCount(0);
  record(
    'primary travelling child reads the complete planner while direct transport/date authoring remains unavailable'
  );
  await workspace();
  await page
    .getByRole('region', { name: 'Active lodgings', exact: true })
    .getByRole('article')
    .filter({ hasText: 'Day 1 – Day 3' })
    .getByRole('button', { name: 'Edit Synthetic lodging', exact: true })
    .click();
  await page.getByLabel('Stay notes', { exact: true }).fill('Primary child proposed lodging');
  await page.getByLabel('Save as', { exact: true }).selectOption('direct');
  const denied = writes.length;
  await page.getByRole('button', { name: 'Save lodging', exact: true }).click();
  await expect(
    page.getByText('You cannot publish this lodging directly. Choose Propose for Family review if available.', {
      exact: true,
    })
  ).toBeVisible();
  assert.equal(writes.length, denied);
  assert.equal((await rows(page)).length, 0);
  assert.deepEqual(stay(await canonical()).fields, original.fields);
  assert.deepEqual(stay(await canonical()).calendar.dates, original.calendar.dates);
  assert.deepEqual(stay(await canonical()).booking, original.booking);
  record('primary candidate refuses child direct lodging publication before creating or sending an original');
  await page.getByLabel('Save as', { exact: true }).selectOption('propose');
  await page.getByRole('button', { name: 'Save lodging', exact: true }).click();
  await expect(page.getByRole('form', { name: 'Edit lodging', exact: true })).toHaveCount(0, { timeout: 30000 });
  await expect(
    page.getByText('Proposed for Family review. The published itinerary is unchanged.', { exact: true })
  ).toBeVisible();
  assert.deepEqual(stay(await canonical()).fields, original.fields);
  assert.deepEqual(stay(await canonical()).calendar.dates, original.calendar.dates);
  assert.deepEqual(stay(await canonical()).booking, original.booking);
  assert.equal((await rows(page)).length, 0);
  await page
    .getByRole('region', { name: 'Family lodging proposals', exact: true })
    .getByRole('button', { name: 'View proposal', exact: true })
    .click();
  await expect(page.getByRole('region', { name: 'Review lodging proposal', exact: true })).toContainText(
    'Primary child proposed lodging'
  );
  await expect(page.getByRole('button', { name: 'Approve full lodging proposal', exact: true })).toHaveCount(0);
  await expect(page.getByLabel('Family review note', { exact: true })).toBeDisabled();
  record(
    'primary child can submit and inspect the full lodging proposal while published facts and approval authority stay unchanged'
  );
  await signout();

  setPhase('owner-review');
  await load(page, actor);
  await workspace();
  await page
    .getByRole('region', { name: 'Family lodging proposals', exact: true })
    .getByRole('button', { name: 'Review proposal', exact: true })
    .click();
  await page.getByLabel('Family review note', { exact: true }).fill('Primary owner reviewed the whole proposal');
  await page.getByRole('button', { name: 'Approve full lodging proposal', exact: true }).click();
  await expect(
    page.getByText('The full lodging proposal was approved. The current planner is refreshed.', { exact: true })
  ).toBeVisible({ timeout: 30000 });
  const approved = stay(await canonical());
  assert.equal(approved.fields.notes, 'Primary child proposed lodging');
  assert.equal(approved.calendar.stay_id, original.calendar.stay_id);
  assert.equal(approved.calendar.trip_id, original.calendar.trip_id);
  assert.deepEqual(approved.calendar.dates, original.calendar.dates);
  assert.ok(approved.calendar.stay_revision > original.calendar.stay_revision);
  assert.deepEqual(approved.booking, original.booking);
  assert.equal(approved.fields.check_in_window_end_day_offset, 1);
  assert.equal((await rows(page)).length, 0);
  record(
    'primary owner approves the full proposal while retaining day/stay identity and independent hotel booking facts'
  );
  await page
    .getByRole('dialog', { name: 'Lodgings', exact: true })
    .getByRole('button', { name: 'Close', exact: true })
    .click();

  setPhase('concurrent');
  await editTransport(page);
  await page.getByLabel('Booking notes', { exact: true }).fill('Stale primary owner draft must not overwrite');
  const other = await peer('concurrent-owner');
  try {
    await load(other.page, actor);
    await editTransport(other.page);
    await other.page.getByLabel('Booking notes', { exact: true }).fill('Concurrent primary owner note');
    await other.page.getByRole('button', { name: 'Save transport', exact: true }).click();
    await expect(other.page.getByLabel('Booking notes', { exact: true })).toHaveCount(0, { timeout: 30000 });
    assert.equal(note(await canonical()), 'Concurrent primary owner note');
    setPhase('stale');
    await page.getByRole('button', { name: 'Save transport', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Retry original transport save', exact: true })).toBeEnabled({
      timeout: 30000,
    });
    await expect(page.getByLabel('Booking notes', { exact: true })).toBeDisabled();
    assert.equal((await rows(page)).length, 1);
    assert.equal(note(await canonical()), 'Concurrent primary owner note');
    record('primary concurrent owner commit refuses and retains a stale original without overwriting current data');
    await page.getByRole('button', { name: 'Cancel original booking save…', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click();
    await expect(page.getByLabel('Booking notes', { exact: true })).toHaveCount(0, { timeout: 30000 });
    assert.equal((await rows(page)).length, 0);
    assert.equal(note(await canonical()), 'Concurrent primary owner note');
    record('primary explicit stale-save cancellation refreshes the current canonical planner');
  } finally {
    await other.close();
  }
  await signout();

  setPhase('foreign');
  const beforeForeign = writes.length;
  await load(page, stranger);
  await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeVisible({ timeout: 45000 });
  await expect(page.getByLabel('Booking notes', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Primary child proposed lodging', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Lodgings · Trash · Family review', exact: true })).toHaveCount(0);
  assert.equal(writes.length, beforeForeign);
  record('primary foreign-Family sign-in cannot publish private trip data or expose native controls');
  await signout();

  setPhase('revoked');
  await load(page, actor);
  const revoker = await peer('global-revoker');
  try {
    await load(revoker.page, actor);
    await signout(revoker.page);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Could not start the app', exact: true })).toBeVisible({
      timeout: 45000,
    });
    await expect(page.getByRole('button', { name: 'Try again', exact: true })).toBeVisible();
    await expect(page.getByText('Primary child proposed lodging', { exact: true })).toHaveCount(0);
    assert.ok(
      statuses.some(
        (x) =>
          x.profile === profile &&
          x.phase === profile + ':revoked' &&
          x.path === '/rest/v1/rpc/get_my_auth_bootstrap' &&
          x.status === 403
      )
    );
    record('primary cold startup blocks a server-revoked session before private planner publication');
    await page.getByRole('button', { name: 'Log out', exact: true }).click();
    await expect(page.locator('input[type=email]')).toBeVisible({ timeout: 30000 });
    setPhase('reauthenticated');
    await load(page, actor);
    await expect(page.getByRole('button', { name: 'Transports', exact: true })).toBeVisible({ timeout: 45000 });
    const restored = await canonical();
    assert.equal(stay(restored).fields.notes, 'Primary child proposed lodging');
    assert.equal(note(restored), 'Concurrent primary owner note');
    record('primary blocked-startup logout and fresh MFA restore only current authorized canonical data');
    await signout();
  } finally {
    await revoker.close();
  }
}

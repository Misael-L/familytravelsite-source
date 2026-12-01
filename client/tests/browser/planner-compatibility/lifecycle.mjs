import assert from 'node:assert/strict';

// All originals and decisions below are created by actual product controls.
export async function qualifyLifecycle(h) {
  const {
    page,
    context,
    actor,
    profile,
    expect,
    work,
    rows,
    trip,
    editTransport,
    canonical,
    login,
    signout,
    writes,
    cancellations,
    faults,
    changeVariant,
    setPhase,
    site,
  } = h;
  const record = (label) => h.record(profile, label);
  const clear = async (pending = false) => {
    const controls = page.getByRole('button', { name: 'Clear cache', exact: true });
    await expect(controls).toHaveCount(1);
    await expect(page.getByText('Loading…', { exact: true })).toHaveCount(0, { timeout: 30000 });
    if (pending) await expect(controls).toBeEnabled({ timeout: 30000 });
    if (!(await controls.isEnabled())) return false;
    await controls.click();
    await expect(controls).toHaveCount(2);
    await controls.last().click();
    await expect(controls).toHaveCount(1);
    return true;
  };
  const archive = (snapshot, domain, id, state) =>
    snapshot.some((x) =>
      x.journal?.familyBookingCreationArchive?.[domain]?.some((e) => e.id === id && e.state === state)
    );
  const resume = async () => {
    changeVariant('candidate');
    await page.goto(site + '/login');
    await login(page, actor);
    await trip();
  };
  const retain = async (kind, note) => {
    changeVariant('candidate');
    await trip();
    if (kind === 'transport') {
      await editTransport(page);
      await page.getByLabel('Booking notes', { exact: true }).fill(note);
    } else {
      await page.getByRole('button', { name: 'Lodgings · Trash · Family review', exact: true }).click();
      await page
        .getByRole('region', { name: 'Active lodgings', exact: true })
        .getByRole('article')
        .filter({ hasText: 'Day 1 – Day 3' })
        .getByRole('button', { name: 'Edit Synthetic lodging', exact: true })
        .click();
      await page.getByLabel('Stay notes', { exact: true }).fill(note);
    }
    const count = faults.length;
    h.setFault(kind === 'transport' ? 'save_family_transport_document_v1' : 'change_family_stay_v1');
    await page
      .getByRole('button', { name: kind === 'transport' ? 'Save transport' : 'Save lodging', exact: true })
      .click();
    await expect.poll(() => faults.length).toBe(count + 1);
    await expect(
      page.getByRole('button', {
        name: kind === 'transport' ? 'Retry original transport save' : 'Retry original lodging save',
        exact: true,
      })
    ).toBeEnabled({ timeout: 30000 });
    const pending = await rows(page);
    assert.equal(pending.length, 1);
    assert.equal(pending[0].schemaVersion, kind === 'transport' ? 4 : 6);
    return pending[0];
  };
  const unchangedPublished = async (kind) => {
    const packet = await canonical();
    if (kind === 'transport')
      assert.equal(
        packet.transport.booking_view.bookings.find((x) => x.record.id === actor.config.normalized_id).record.notes,
        'Compat retained transport note'
      );
    else
      assert.equal(
        packet.lodgings.stays.find((x) => x.calendar.stay_id === actor.config.stay_id).fields.notes,
        'Compat retained lodging note'
      );
  };
  for (const kind of ['transport', 'lodging']) {
    setPhase('cleanup-' + kind);
    const domain = kind === 'transport' ? 'transport_document' : 'stay_management';
    const cancelButton = kind === 'transport' ? 'Cancel original booking save…' : 'Cancel original planner save…';
    const original = await retain(kind, 'Cancelled ' + kind + ' draft must never publish');
    const before = await work(page),
      sent = writes.length,
      beforeCancels = cancellations.length;
    changeVariant('prior');
    await page.goto(site + '/settings?tab=offline');
    assert.equal(await clear(true), true, 'Pending original must make the actual old cache control available');
    assert.deepEqual(await work(page), before);
    assert.equal(writes.length, sent);
    assert.equal(cancellations.length, beforeCancels);
    record('frozen production cache clear preserves the whole pending ' + kind + ' original and journal');

    changeVariant('candidate');
    await trip();
    await page.getByRole('button', { name: cancelButton, exact: true }).click();
    await page.getByRole('button', { name: 'Keep original save', exact: true }).click();
    assert.deepEqual(await work(page), before);
    assert.equal(cancellations.length, beforeCancels);
    record('dismissing ' + kind + ' cancellation retains the exact original without sending a cancellation');
    await page.getByRole('button', { name: cancelButton, exact: true }).click();
    h.dropCancellation(
      kind === 'transport' ? 'get_family_transport_document_outcome_v1' : 'get_family_stay_change_outcome_v1'
    );
    const losses = faults.length;
    await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click();
    await expect.poll(() => faults.length).toBe(losses + 1);
    await expect(page.getByRole('button', { name: 'Retry original cancellation', exact: true })).toBeEnabled({
      timeout: 30000,
    });
    const armed = await work(page);
    assert.deepEqual((await rows(page))[0], original);
    assert.ok(archive(armed, domain, original.id, 'pending'));
    assert.equal(writes.length, sent);
    record('real ' + kind + ' cancellation commits but its reply is lost, leaving the exact armed original retained');

    changeVariant('prior');
    await trip();
    await expect(page.getByRole('button', { name: 'Export retained work', exact: true })).toBeVisible({
      timeout: 45000,
    });
    await context.setOffline(true);
    await context.setOffline(false);
    await page.evaluate(() => globalThis.document.dispatchEvent(new globalThis.Event('visibilitychange')));
    await page.waitForTimeout(1000);
    assert.deepEqual(await work(page), armed);
    const afterCancel = cancellations.length;
    await signout();
    assert.deepEqual(await work(page), armed);
    assert.equal(writes.length, sent);
    assert.equal(cancellations.length, afterCancel);
    record('frozen startup/reconnect and actual sign-out keep the armed ' + kind + ' cancellation opaque');
    await resume();
    await page.getByRole('button', { name: 'Retry original cancellation', exact: true }).click();
    await expect.poll(async () => (await rows(page)).length, { timeout: 30000 }).toBe(0);
    const terminal = await work(page);
    assert.ok(archive(terminal, domain, original.id, 'cancelled'));
    assert.equal(writes.length, sent);
    await unchangedPublished(kind);
    record('candidate settles the same ' + kind + ' cancellation after old sign-out without executing the draft');

    changeVariant('prior');
    await page.goto(site + '/settings?tab=offline');
    const cleared = await clear();
    assert.deepEqual(await work(page), terminal);
    record(
      'frozen archive-only ' +
        kind +
        ' cache control ' +
        (cleared ? 'completes' : 'stays disabled') +
        ' while preserving terminal decisions'
    );
    await signout();
    assert.deepEqual(await work(page), terminal);
    await resume();
    await expect(page.getByRole('button', { name: 'Transports', exact: true })).toBeVisible({ timeout: 45000 });
    assert.deepEqual(await work(page), terminal);
    record('frozen archive-only sign-out and fresh candidate MFA preserve complete ' + kind + ' terminal history');

    const earlier = await retain(kind, 'Earlier session ' + kind + ' draft must never publish');
    const earlierWork = await work(page),
      beforeRetry = writes.length;
    changeVariant('prior');
    await trip();
    await expect(page.getByRole('button', { name: 'Export retained work', exact: true })).toBeVisible({
      timeout: 45000,
    });
    await signout();
    assert.deepEqual(await work(page), earlierWork);
    await resume();
    await page
      .getByRole('button', {
        name: kind === 'transport' ? 'Retry original booking save' : 'Retry original stay save',
        exact: true,
      })
      .click();
    await expect(page.getByText(/earlier sign-in/).first()).toBeVisible();
    assert.equal(writes.length, beforeRetry);
    assert.deepEqual(await work(page), earlierWork);
    record('successor real MFA sign-in retains but cannot execute the earlier-session ' + kind + ' original');
    await page.getByRole('button', { name: cancelButton, exact: true }).click();
    await page.getByRole('button', { name: 'Confirm cancellation', exact: true }).click();
    await expect.poll(async () => (await rows(page)).length, { timeout: 30000 }).toBe(0);
    assert.ok(archive(await work(page), domain, earlier.id, 'cancelled'));
    assert.equal(writes.length, beforeRetry);
    await unchangedPublished(kind);
    record('same actor explicitly cancels the earlier-session ' + kind + ' original without publishing its draft');
  }
}

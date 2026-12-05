/* global document, innerWidth */
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import path from 'node:path';

/** Ordinary native controls; independent API reads/replays use the same real fixture actor. */
export async function runSelections({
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
  selections,
  loseSelectionReply,
  token,
}) {
  const names = ['Free original', 'Booking original', 'Day original'].map((n) => `${n} ${profile}.pdf`);
  const readCalendar = async () => {
    const response = await context.request.post(f.api + '/rest/v1/rpc/get_family_trip_calendar_v1', {
      headers: { apikey: f.anonymous_gateway_jwt, Authorization: 'Bearer ' + token() },
      data: { p_trip_id: actor.trip_id },
    });
    assert.equal(response.status(), 200);
    return response.json();
  };
  const row = (name) =>
    page
      .getByText(name, { exact: true })
      .first()
      .locator(
        phone
          ? 'xpath=ancestor::div[./button[@aria-label]][1]'
          : 'xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," group ")][1]'
      );
  const trashRow = (name) =>
    page
      .getByText(name, { exact: true })
      .first()
      .locator(
        phone
          ? 'xpath=ancestor::div[./div/button[@aria-label="Restore"]][1]'
          : 'xpath=ancestor::div[contains(concat(" ",normalize-space(@class)," ")," group ")][1]'
      );
  const dismissToasts = async () => {
    // Let native notifications finish instead of repeatedly clicking their animated exit controls.
    await expect(page.locator('.nomad-toast')).toHaveCount(0, { timeout: 20000 });
  };
  const picker = async (name) => {
    if (phone) {
      await row(name).getByRole('button', { name: 'More options', exact: true }).click();
      await page.getByRole('dialog', { name, exact: true }).getByRole('button', { name: 'Link', exact: true }).click();
    } else await row(name).getByRole('button', { name: 'Assign', exact: true }).click();
    return page.getByRole('dialog').filter({ visible: true }).last();
  };
  const toggleLink = async (name, label, kind, target, present) => {
    const dialog = await picker(name),
      button = dialog.getByRole('button', { name: label, exact: true });
    await expect(button).toBeEnabled();
    await dismissToasts();
    await button.click();
    await expect
      .poll(async () =>
        (await facts()).active.files
          .find((r) => r.context.state.original_name === name)
          ?.context.state.links.some((l) => l.kind === kind && l.target_id === target)
      )
      .toBe(present);
    if (kind === 'day') await expect(button).toHaveAttribute('aria-pressed', String(present));
    else await expect(button.locator('.lucide-check')).toHaveCount(present ? 1 : 0);
    await expect(button).toBeEnabled();
    await closeSheet();
  };
  const plan = async () => {
    if (phone) {
      await page.getByRole('navigation').getByRole('button', { name: 'Plan', exact: true }).click();
      await page.getByRole('button', { name: 'Plan', exact: true }).first().click();
    } else await page.getByRole('button', { name: 'Plan', exact: true }).first().click();
    await expect(page.getByRole('button', { name: 'Reorder days', exact: true }).first()).toBeVisible();
    if (phone) await expect(page.getByText('Day 0', { exact: true })).toHaveCount(0);
  };
  const deleteDay = async () => {
    await page.getByRole('button', { name: 'Reorder days', exact: true }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Reorder days', exact: true });
    await dialog.getByRole('button', { name: 'Delete day', exact: true }).first().click();
    const confirmation = phone ? page.getByRole('dialog', { name: /^Delete / }) : dialog;
    await expect(
      confirmation.getByText(
        'This day can be restored with Undo while the calendar remains unchanged. Linked files and bookings are kept.',
        { exact: true }
      )
    ).toBeVisible();
    await expect(confirmation).not.toContainText('This cannot be undone.');
    await confirmation.evaluate(async (panel) => {
      await Promise.all(
        panel.getAnimations({ subtree: true }).map((animation) => animation.finished.catch(() => undefined))
      );
    });
    await page.screenshot({ path: path.join(out, profile + '-recoverable-day-confirmation.png'), fullPage: true });
    await confirmation.getByRole('button', { name: 'Delete day', exact: true }).click();
    await expect.poll(async () => (await readCalendar()).observation.days.length).toBe(2);
    await expect(page.getByRole('button', { name: 'Undo', exact: true }).first()).toBeEnabled();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();
    await expect(dialog).toHaveCount(0);
    if (phone) {
      await expect(page.getByText('Day 0', { exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Rename day', exact: true })).toHaveCount(0);
    }
  };
  const trash = async (name) => {
    if (phone) {
      await row(name).getByRole('button', { name: 'More options', exact: true }).click();
      await page
        .getByRole('dialog', { name, exact: true })
        .getByRole('button', { name: 'Delete', exact: true })
        .click();
      await page
        .getByRole('dialog', { name: 'Delete', exact: true })
        .getByRole('button', { name: 'Delete', exact: true })
        .click();
    } else await row(name).getByRole('button', { name: 'Delete', exact: true }).click();
    await expect
      .poll(async () => (await facts()).trash.files.some((r) => r.state.file.original_name === name))
      .toBe(true);
    await expect(page.getByText(name, { exact: true })).toHaveCount(0);
  };
  const openTrash = async () => {
    await page.getByRole('button', { name: 'Trash', exact: true }).first().click();
    await expect(page.getByRole('button', { name: 'Empty Trash', exact: true }).first()).toBeVisible();
  };
  const empty = async () => {
    await dismissToasts();
    if (!phone) page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'Empty Trash', exact: true }).first().click();
    if (phone)
      await page
        .getByRole('dialog', { name: 'Empty Trash', exact: true })
        .getByRole('button', { name: 'Empty Trash', exact: true })
        .click();
  };
  const showResult = async (confirmed, unchanged) => {
    const summary = page.getByText(`Latest file selection: ${confirmed} confirmed, ${unchanged} unchanged`, {
      exact: true,
    });
    await expect(summary).toBeVisible();
    const details = summary.locator('xpath=ancestor::details[1]');
    if ((await details.getAttribute('open')) === null) await summary.click();
    await expect(details.locator('li')).toHaveCount(3);
    return details;
  };

  await section();
  for (const [index, name] of names.entries()) {
    const data = { name, mimeType: 'application/pdf', buffer: Buffer.from(`%PDF-1.4\n% retained ${name}\n%%EOF`) };
    if (phone) {
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Upload', exact: true }).click();
      await (await chooser).setFiles(data);
    } else await page.locator('input[type=file]').first().setInputFiles(data);
    if (index === 0) {
      await expect(page.getByRole('region', { name: 'Uploads kept on this device' })).toBeVisible();
      await page.getByRole('button', { name: 'Retry original upload', exact: true }).click();
    }
    await expect.poll(async () => (await facts()).active.files.length).toBe(index + 1);
    await expect(page.getByRole('region', { name: 'Uploads kept on this device' })).toHaveCount(0);
    if (!phone && (await page.getByRole('dialog').filter({ visible: true }).count())) await closeSheet();
    await expect(row(name)).toBeVisible();
  }
  record(profile, 'three native originals finalized without replacing retained bytes');
  await toggleLink(names[1], 'Synthetic booking', 'reservation', actor.booking_id, true);
  await toggleLink(names[2], 'Day 1', 'day', actor.day_id, true);
  record(profile, 'native booking and day references on distinct originals');
  await plan();
  await deleteDay();
  await expect
    .poll(
      async () =>
        (await facts()).lifecycle.files.find((r) => r.state.file.original_name === names[2])?.state.day_recovery_held
    )
    .toBe(true);
  record(profile, 'native day deletion retains its original file link for Undo');
  await page.getByRole('button', { name: 'Undo', exact: true }).first().click();
  await expect
    .poll(async () => (await readCalendar()).observation.days.map((d) => d.id).includes(actor.day_id))
    .toBe(true);
  await expect
    .poll(async () =>
      (await facts()).active.files
        .find((r) => r.context.state.original_name === names[2])
        ?.context.state.links.some((l) => l.kind === 'day' && l.target_id === actor.day_id)
    )
    .toBe(true);
  record(profile, 'native Undo restores the same day and its file link');
  await deleteDay();
  await section();
  for (const name of names) await trash(name);
  await openTrash();
  await expect.poll(async () => (await facts()).trash.files.length).toBe(3);
  const protectedRows = (await facts()).trash.files;
  assert.equal(protectedRows.find((r) => r.state.file.original_name === names[1]).state.file.links.length, 1);
  assert.equal(protectedRows.find((r) => r.state.file.original_name === names[2]).state.day_recovery_held, true);
  record(profile, 'Trash keeps both live booking references and unconsumed day Undo');
  await empty();
  const firstDetails = await showResult(1, 2);
  await expect(
    firstDetails.getByText(names[0] + ': Deletion requested; cleanup is separate', { exact: true })
  ).toBeVisible();
  for (const name of names.slice(1))
    await expect(firstDetails.getByText(name + ': Still attached or retained for Undo', { exact: true })).toBeVisible();
  const first = selections.filter((x) => x.profile === profile && x.command.action === 'purge').at(-1);
  assert.ok(first);
  assert.equal(first.receipt.bytes_deleted, false);
  assert.deepEqual(
    first.receipt.results.map((r) => r.file_id),
    first.command.files.map((r) => r.file_id)
  );
  assert.equal(first.receipt.results.filter((r) => r.status === 'committed').length, 1);
  assert.equal(first.receipt.results.filter((r) => r.reason === 'references').length, 2);
  record(profile, 'complete partial Empty Trash result names every selected original');
  await page.screenshot({ path: path.join(out, profile + '-partial-selection.png'), fullPage: true });
  await trashRow(names[1]).getByRole('button', { name: 'Restore', exact: true }).click();
  await expect
    .poll(async () => (await facts()).active.files.some((r) => r.context.state.original_name === names[1]))
    .toBe(true);
  const restored = (await facts()).active.files.find((r) => r.context.state.original_name === names[1]);
  assert.equal(restored.context.state.links[0].target_id, actor.booking_id);
  if (phone) await closeSheet();
  else await page.getByRole('button', { name: 'Trash', exact: true }).first().click();
  record(profile, 'native Restore preserves the booking attachment');
  await toggleLink(names[1], 'Synthetic booking', 'reservation', actor.booking_id, false);
  await trash(names[1]);
  const beforeReplay = await facts();
  const replay = await context.request.post(f.api + '/rest/v1/rpc/execute_family_trip_file_selection_v1', {
    headers: { apikey: f.anonymous_gateway_jwt, Authorization: 'Bearer ' + token() },
    data: { p_command: first.command },
  });
  assert.equal(replay.status(), 200);
  assert.deepEqual(await replay.json(), first.receipt);
  assert.deepEqual(await facts(), beforeReplay);
  record(profile, 'independent exact original replay never reapplies a newly unblocked file');
  await openTrash();
  loseSelectionReply();
  await empty();
  await expect
    .poll(() => selections.filter((x) => x.profile === profile && x.command.action === 'purge').length)
    .toBe(2);
  const latest = selections.filter((x) => x.profile === profile && x.command.action === 'purge').at(-1);
  assert.notEqual(latest.command.operation_id, first.command.operation_id);
  assert.equal(latest.receipt.results.filter((r) => r.status === 'committed').length, 2);
  assert.equal(latest.receipt.results.filter((r) => r.reason === 'references').length, 1);
  record(profile, 'a fresh explicit selection queues only the newly unblocked original');
  await page.reload();
  await page.getByRole('button', { name: 'Check original selected file results', exact: true }).click();
  await section();
  assert.equal(selections.filter((x) => x.profile === profile && x.command.action === 'purge').length, 2);
  await openTrash();
  const finalDetails = await showResult(2, 1);
  await expect(
    finalDetails.getByText(names[2] + ': Still attached or retained for Undo', { exact: true })
  ).toBeVisible();
  record(profile, 'cold partial-result recovery preserves every item without a second execute');
  const final = await facts();
  assert.equal(final.active.files.length, 0);
  assert.equal(final.trash.files.filter((r) => r.state.phase === 'purge_queued').length, 2);
  assert.equal(final.trash.files.find((r) => r.state.file.original_name === names[2]).state.day_recovery_held, true);
  record(profile, 'held Undo original remains in Trash with no purge admission');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  record(profile, 'partial result and Trash viewport fit');
  await page.screenshot({ path: path.join(out, profile + '-selection-recovered.png'), fullPage: true });
}

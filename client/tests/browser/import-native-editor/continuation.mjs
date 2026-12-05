/* global window */
import assert from 'node:assert/strict';
import path from 'node:path';
export async function runImportContinuations({ page, expect, checks, profile, out, open, confirm }) {
  const confirmSeparate = async () => {
    await expect(page.getByRole('button', { name: 'Create separate review entry' })).toBeDisabled();
    await page
      .getByRole('checkbox', { name: 'I want a separate review entry and understand earlier work stays read only.' })
      .check();
    await page.getByRole('button', { name: 'Create separate review entry' }).click();
    await expect(page.getByLabel('Decision · Title', { exact: true })).toBeEnabled();
    await expect(page.getByLabel('Decision · Title', { exact: true })).toHaveValue('');
    await expect(page.getByRole('button', { name: 'Open native booking details' })).toBeDisabled();
  };
  const sourceConfirm = async () => {
    for (const label of await page.evaluate(() => window.importBrowser.sourceFields()))
      await page.getByLabel('Decision · ' + label, { exact: true }).selectOption('use');
    await page.getByRole('checkbox', { name: 'I checked these extracted fields and chose every follow-up.' }).check();
    await page.getByRole('button', { name: 'Keep source review', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Open native booking details' })).toBeEnabled();
  };
  const saveNew = async () => {
    await page.getByRole('button', { name: 'Open native booking details' }).click();
    await expect(page.getByRole('button', { name: 'Keep booking details', exact: true })).toBeVisible();
    await confirm();
    await page.getByRole('button', { name: 'Confirm and save complete booking' }).click();
    await expect(page.getByText('Booking saved; the Trip was refreshed.', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start another attempt…' })).toHaveCount(0);
  };
  await page.evaluate(() => window.importBrowser.boot('ordinary'));
  await open();
  await page.getByLabel('Booking notes', { exact: true }).fill('Earlier family discussion remains available.');
  await page.getByRole('button', { name: 'Keep booking details', exact: true }).click();
  await expect(
    page.getByText('Booking details kept. Confirm each source field before saving.', { exact: true })
  ).toBeVisible();
  await page.getByRole('button', { name: 'Back to source review' }).click();
  await page.getByRole('button', { name: /Open import ·/ }).click();
  await page.getByRole('button', { name: /Imported source booking/ }).click();
  await page.getByRole('button', { name: 'Review source again…' }).click();
  await confirmSeparate();
  await page.getByText('Earlier kept work · entry 1', { exact: true }).click();
  await expect(page.getByText('Earlier family discussion remains available.', { exact: true })).toBeVisible();
  await page.screenshot({ path: path.join(out, profile + '-earlier-work.png') });
  checks.push(profile + '/re-review-explicit-and-earlier-edits-readable');
  await sourceConfirm();
  await page.reload();
  await page.waitForFunction(() => window.importBrowser);
  await page.evaluate(() => window.importBrowser.boot('ordinary', true));
  await open();
  await expect(page.getByLabel('Booking notes', { exact: true })).toHaveValue('');
  await expect(page.getByRole('button', { name: 'Confirm and save complete booking' })).toBeDisabled();
  checks.push(profile + '/cold-chain-reopen-and-fresh-confirmation');
  await confirm();
  await page.getByRole('button', { name: 'Confirm and save complete booking' }).click();
  await expect(page.getByText('Booking saved; the Trip was refreshed.', { exact: true })).toBeVisible();
  assert.deepEqual(await page.evaluate(() => window.importBrowser.historyStats()), {
    entries: 2,
    documents: 1,
    links: 1,
    bound: 1,
    distinctOperations: true,
    distinctReservations: true,
  });
  checks.push(profile + '/re-reviewed-entry-saves-with-shared-original-document');
  for (const kind of ['ordinary', 'hotel', 'transport']) {
    await page.evaluate((k) => window.importBrowser.boot(k), kind);
    await open();
    await confirm();
    await page.evaluate(() => window.importBrowser.blockOutcome(true));
    await page.getByRole('button', { name: 'Confirm and save complete booking' }).click();
    await expect(page.getByRole('button', { name: 'Check original save' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start another attempt…' })).toHaveCount(0);
    await page.evaluate(() => window.importBrowser.blockOutcome(false));
    await page.getByRole('button', { name: 'Check original save' }).click();
    await expect(
      page.getByText('No confirmed result yet. Keep or resolve this original operation.', { exact: true })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Cancel unconfirmed save' }).click();
    await expect(
      page.getByText('The unconfirmed save is cancelled; its original work is kept.', { exact: true })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Start another attempt…' }).click();
    await confirmSeparate();
    await sourceConfirm();
    await saveNew();
    assert.deepEqual(await page.evaluate(() => window.importBrowser.historyStats()), {
      entries: 2,
      documents: 1,
      links: 1,
      bound: 2,
      distinctOperations: true,
      distinctReservations: true,
    });
    checks.push(profile + '/' + kind + '/cancelled-original-kept-and-new-attempt-saved');
  }
  await page.evaluate(() => window.importBrowser.boot('ordinary', false, true));
  await open();
  await confirm();
  await page.getByRole('button', { name: 'Confirm and save complete booking' }).click();
  await expect(page.getByRole('button', { name: 'Check original save' })).toBeVisible();
  await page.getByRole('button', { name: 'Check original save' }).click();
  await expect(page.getByText('The booking is awaiting Family review.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start another attempt…' })).toHaveCount(0);
  await page.evaluate(() => window.importBrowser.rejectCurrent());
  await page.getByRole('button', { name: 'Check original save' }).click();
  await expect(
    page.getByText('The booking proposal was rejected; its original work is kept.', { exact: true })
  ).toBeVisible();
  await page.getByRole('button', { name: 'Start another attempt…' }).click();
  await confirmSeparate();
  checks.push(profile + '/rejection-permits-separate-confirmation-proposed-does-not');
}

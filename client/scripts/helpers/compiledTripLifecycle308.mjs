import assert from 'node:assert/strict';
import { localRows, save, until } from './compiledRemovalApp.mjs';
const SAVE = 'save_family_trip_lifecycle_v1';
const dialog = (p) => p.getByRole('dialog', { name: /^(?:Archive trip|Unarchive trip|Move to Trash|Restore trip)$/ });
const sends = (commands, profile) => commands.filter((c) => c.profile === profile && c.rpc === SAVE);
const archivedFilter = (p) =>
  p.getByRole('button', { name: 'Archived', exact: true }).or(p.getByRole('tab', { name: 'Archived', exact: true }));
async function dashboard(p, site) {
  await p.goto(site + '/dashboard');
  await archivedFilter(p).waitFor();
}
async function open(p, profile, title, label) {
  if (profile === 'phone') {
    const list = p.getByRole('button', { name: 'List view', exact: true });
    if (await list.count()) await list.click();
    const card = p
      .locator('[data-long-press]')
      .filter({ has: p.getByText(title, { exact: true }) })
      .first();
    await card.dispatchEvent('contextmenu');
    await p.getByRole('button', { name: label, exact: true }).last().click();
  } else {
    const card = p
      .locator('.trip-card, .hero-trip')
      .filter({ has: p.getByRole('heading', { name: title, exact: true }) })
      .first();
    await card.getByRole('button', { name: label, exact: true }).click();
  }
  await dialog(p).waitFor();
}
async function click(p, label) {
  const button = dialog(p).getByRole('button', { name: label, exact: true });
  await (label === 'Close' ? button.last() : button).click();
}
async function finish(p, label) {
  await click(p, label);
  await dialog(p).waitFor({ state: 'detached' });
  await until(async () => !(await localRows(p, 'mutationQueue')).length);
}
export async function qualifyTripLifecycle({ page: p, profile, site, case: c, fault: f, commands, record, output }) {
  const title = c.lifecycle_title;
  await dashboard(p, site);
  await p.getByText(title, { exact: true }).first().waitFor();
  const initial = sends(commands, profile).length;
  await open(p, profile, title, 'Archive');
  const box = await dialog(p).boundingBox(),
    view = p.viewportSize();
  assert(box.x >= 0 && box.x + box.width <= view.width + 1);
  assert.equal(sends(commands, profile).length, initial);
  await finish(p, 'Archive trip');
  await archivedFilter(p).click();
  await p.getByText(title, { exact: true }).first().waitFor();
  await open(p, profile, title, 'Restore');
  await finish(p, 'Unarchive trip');
  await dashboard(p, site);
  await open(p, profile, title, 'Delete');
  await finish(p, 'Move to Trash');
  await p.getByRole('button', { name: 'My Trips · Trash', exact: true }).click();
  const trash = p.getByRole('dialog', { name: 'My Trips · Trash', exact: true });
  const item = trash.locator('li').filter({ has: p.getByText(title, { exact: true }) });
  await item.getByRole('button', { name: 'Restore', exact: true }).click();
  await p.getByRole('dialog', { name: 'Restore trip', exact: true }).waitFor();
  await click(p, 'Restore trip');
  await p.getByRole('dialog', { name: 'Restore trip', exact: true }).waitFor({ state: 'detached' });
  if (await trash.count()) {
    await p.keyboard.press('Escape');
    await trash.waitFor({ state: 'detached' });
  }
  record(profile, 'compiled_dashboard_archive_unarchive_Trash_and_shared_restore_use_observed_requests');
  assert.equal(sends(commands, profile).length, initial + 4);
  await dashboard(p, site);
  f.lose = SAVE;
  f.lost = false;
  await open(p, profile, title, 'Archive');
  await click(p, 'Archive trip');
  await dialog(p).getByRole('alert').waitFor();
  await until(async () => f.lost);
  const original = (await localRows(p, 'mutationQueue'))[0],
    count = sends(commands, profile).length;
  assert(original);
  await p.reload();
  await p.getByText(title, { exact: true }).first().waitFor();
  await open(p, profile, title, 'Archive');
  assert.deepEqual((await localRows(p, 'mutationQueue'))[0], original);
  await finish(p, 'Check saved result');
  assert.equal(sends(commands, profile).length, count);
  record(profile, 'compiled_cold_reload_recovers_exact_lost_reply_without_another_send');
  await archivedFilter(p).click();
  await open(p, profile, title, 'Restore');
  await finish(p, 'Unarchive trip');
  await dashboard(p, site);
  f.before = SAVE;
  f.lost = false;
  await open(p, profile, title, 'Archive');
  await click(p, 'Archive trip');
  await dialog(p).getByRole('alert').waitFor();
  await click(p, 'Check saved result');
  await dialog(p)
    .getByText('No confirmed result was found. Your original request is still saved.', { exact: true })
    .waitFor();
  await click(p, 'Cancel saved action');
  await dialog(p).getByText('This action was cancelled and cannot be sent.', { exact: true }).waitFor();
  await click(p, 'Close');
  await dialog(p).waitFor({ state: 'detached' });
  assert.equal(sends(commands, profile).length, count + 2);
  assert(!(await localRows(p, 'mutationQueue')).length);
  record(profile, 'compiled_unknown_outcome_is_cancelled_explicitly_without_replay');
  const meta = (await localRows(p, 'syncMeta')).find((r) => r.tripId === -4).familyBookingCreationArchive;
  assert.equal(meta.format, 'family.original-command-archive.v25');
  assert(meta.trip_lifecycle.some((e) => e.state === 'cancelled'));
  assert(meta.trip_lifecycle.filter((e) => e.state === 'committed').length >= 6);
  await save(output, profile + '-lifecycle-originals-private.json', meta.trip_lifecycle);
  await p.screenshot({ path: output + '/' + profile + '-lifecycle-dashboard.png' });
  record(profile, 'compiled_lifecycle_history_is_retained_in_its_source_owned_archive');
}
export async function holdTripLifecycleWithPending({ page: p, profile, site, case: c, commands, record }) {
  const before = await localRows(p, 'mutationQueue'),
    count = sends(commands, profile).length;
  assert(before.length > 0);
  await dashboard(p, site);
  // A pending edit must block lifecycle on that same Trip. Another Trip's
  // original is preserved independently rather than becoming global authority.
  await open(p, profile, c.title, 'Archive');
  await click(p, 'Archive trip');
  await dialog(p).getByRole('alert').waitFor();
  assert.deepEqual(await localRows(p, 'mutationQueue'), before);
  assert.equal(sends(commands, profile).length, count);
  await click(p, 'Close');
  await dialog(p).waitFor({ state: 'detached' });
  record(profile, 'compiled_lifecycle_control_preserves_an_unresolved_financial_original');
}

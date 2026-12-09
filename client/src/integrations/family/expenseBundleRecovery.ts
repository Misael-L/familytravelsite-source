import { parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import { offlineSourceOwner } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { encodeOriginalWork } from '../../sync/originalWorkArchive';
import { costsQualificationEnabled } from './completeCostsProfile';
import { creationAffects } from './creationIntentQueue';
import { checkedExpenseBundleArchiveEntry, expenseBundleArchiveSnapshot } from './expenseBundleArchive';
import { expenseBundleFailure } from './expenseBundleOriginal';
import { expenseCommandQualificationEnabled } from './expenseReadQualification';
import type { ExpenseRecoveryView } from './expenseRecovery';
import { originalRecoveryCodec } from './originalRecoveryCodec';
import { sameOriginalStayRow as same, type OriginalStayOwner } from './originalStayIntentQueue';
import { packingDependencyHash } from './packingBagDependencyContract';
export const expenseBundleRecoveryQualificationEnabled = () =>
  costsQualificationEnabled(
    () =>
      expenseCommandQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_EXPENSE_BUNDLE_RECOVERY_QUALIFICATION === 'local-original-v1'
  );
type Domain = 'expense_bundles' | 'expense_bundle_reviews';
type Entry = { domain: Domain; entry: OriginalCommandEntry };
function refuse(): never {
  throw expenseBundleFailure();
}
const codec = originalRecoveryCodec('family.expense-bundle-recovery.v1', refuse);
function view(raw: ExpenseRecoveryView) {
  codec.keys(raw, 'native_trip,scope,source_url');
  const scope = parseExpenseScope(raw.scope),
    origin = new URL(raw.source_url);
  if (
    origin.origin !== raw.source_url ||
    !['http:', 'https:'].includes(origin.protocol) ||
    !Number.isSafeInteger(raw.native_trip) ||
    !raw.native_trip
  )
    refuse();
  return { ...structuredClone(raw), scope };
}
function belongs(e: Entry, target: ExpenseRecoveryView) {
  const p = checkedExpenseBundleArchiveEntry(e.entry).original;
  const d: Domain = p.format === 'family.expense-bundle-intent.v1' ? 'expense_bundles' : 'expense_bundle_reviews';
  return (
    e.domain === d &&
    p.source_url === target.source_url &&
    e.entry.row.tripId === target.native_trip &&
    same({ ...p.command.scope, session_id: target.scope.session_id }, target.scope)
  );
}
const domain = (entry: OriginalCommandEntry): Domain =>
  checkedExpenseBundleArchiveEntry(entry).original.format === 'family.expense-bundle-intent.v1'
    ? 'expense_bundles'
    : 'expense_bundle_reviews';
function current(owner: OriginalStayOwner, target: ExpenseRecoveryView, fence: () => void) {
  return () => {
    owner.assertCurrent();
    fence();
    const verified = offlineSourceOwner();
    if (
      !verified ||
      verified.source !== target.source_url ||
      verified.user_id !== target.scope.user_id ||
      verified.person_id !== target.scope.person_id ||
      verified.family_id !== target.scope.family_id
    )
      refuse();
    if (!expenseBundleRecoveryQualificationEnabled()) refuse();
  };
}
export async function exportExpenseBundleRecovery(
  owner: OriginalStayOwner,
  raw: ExpenseRecoveryView,
  fence: () => void
) {
  const target = view(raw),
    assertCurrent = current(owner, target, fence);
  assertCurrent();
  const before = await expenseBundleArchiveSnapshot(owner);
  assertCurrent();
  const entries = before.entries.map((entry) => ({ domain: domain(entry), entry })).filter((e) => belongs(e, target));
  if (!entries.length) refuse();
  return codec.encode({ ...target, entries }, assertCurrent);
}
/** Explicit journal-only restoration. It inserts no executable queue row, uploads
 * no bytes and grants no current read/write authority from historical proof. */
export async function restoreExpenseBundleRecovery(
  owner: OriginalStayOwner,
  raw: ExpenseRecoveryView,
  text: string,
  fence: () => void
) {
  const target = view(raw),
    assertCurrent = current(owner, target, fence);
  assertCurrent();
  const data = codec.keys(await codec.read(text, assertCurrent), 'entries,native_trip,scope,source_url');
  const prior = view({
    source_url: data.source_url,
    scope: data.scope,
    native_trip: data.native_trip,
  } as ExpenseRecoveryView);
  if (
    prior.source_url !== target.source_url ||
    prior.native_trip !== target.native_trip ||
    !same({ ...prior.scope, session_id: target.scope.session_id }, target.scope) ||
    !Array.isArray(data.entries) ||
    !data.entries.length ||
    data.entries.length > 1000
  )
    refuse();
  const incoming: Entry[] = data.entries.map((raw) => {
    const e = codec.keys(raw, 'domain,entry');
    if (!['expense_bundles', 'expense_bundle_reviews'].includes(e.domain as string)) refuse();
    return e as Entry;
  });
  let checked = originalCommandMetadata(undefined, 'expense_bundles', []);
  for (const d of ['expense_bundles', 'expense_bundle_reviews'] as const)
    checked = originalCommandMetadata(
      checked,
      d,
      incoming.filter((e) => e.domain === d).map((e) => e.entry)
    );
  await encodeOriginalWork(checked, assertCurrent);
  assertCurrent();
  for (const e of incoming) {
    if (!belongs(e, target) || e.entry.row_sha256 !== (await packingDependencyHash(e.entry.row, true))) refuse();
    assertCurrent();
  }
  const before = await expenseBundleArchiveSnapshot(owner);
  assertCurrent();
  if (
    before.rows.some(
      (r) => creationAffects(r, target.scope.trip_id, target.native_trip) || incoming.some((e) => e.entry.id === r.id)
    )
  )
    refuse();
  const merged = [...before.entries];
  for (const e of incoming) {
    const old = merged.find((x) => x.id === e.entry.id);
    if (old) {
      if (!same(old, e.entry)) refuse();
    } else merged.push(structuredClone(e.entry));
  }
  let next = before.meta;
  for (const d of ['expense_bundles', 'expense_bundle_reviews'] as const)
    next = originalCommandMetadata(
      next,
      d,
      merged.filter((e) => domain(e) === d)
    );
  if (!next) refuse();
  await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, async () => {
    const rows = await owner.db.mutationQueue.toArray(),
      meta = await owner.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
    assertCurrent();
    if (!same(rows, before.rows) || !same(meta, before.meta)) refuse();
    await owner.db.syncMeta.put(next);
    assertCurrent();
  });
  assertCurrent();
  return { restored: merged.length - before.entries.length, automatic_replay: false as const };
}

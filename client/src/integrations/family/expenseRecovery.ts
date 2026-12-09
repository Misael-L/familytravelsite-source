import { parseExpenseScope, type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { encodeOriginalWork } from '../../sync/originalWorkArchive';
import { creationAffects } from './creationIntentQueue';
import { checkedExpenseArchiveEntry, expenseArchiveSnapshot } from './expenseCommandArchive';
import { expenseCommandFailure } from './expenseCommandOriginal';
import { expenseCommandQualificationEnabled } from './expenseReadQualification';
import { originalRecoveryCodec } from './originalRecoveryCodec';
import { sameOriginalStayRow as same, type OriginalStayOwner } from './originalStayIntentQueue';
import { packingDependencyHash } from './packingBagDependencyContract';

const codec = originalRecoveryCodec('family.expense-recovery.v1', refuse),
  keys = codec.keys;
export type ExpenseRecoveryView = { source_url: string; scope: ExpenseScope; native_trip: number };
function refuse(): never {
  throw expenseCommandFailure(
    'This expense recovery file does not match the current original account and Trip. Nothing was changed.'
  );
}
function view(raw: ExpenseRecoveryView) {
  if (!raw || Object.keys(raw).sort().join(',') !== 'native_trip,scope,source_url') refuse();
  const scope = parseExpenseScope(raw.scope),
    u = new URL(raw.source_url);
  if (
    u.origin !== raw.source_url ||
    !['http:', 'https:'].includes(u.protocol) ||
    !Number.isSafeInteger(raw.native_trip) ||
    raw.native_trip === 0
  )
    refuse();
  return { ...structuredClone(raw), scope };
}
function belongs(entry: OriginalCommandEntry, target: ExpenseRecoveryView) {
  const p = checkedExpenseArchiveEntry(entry).original;
  return (
    p.source_url === target.source_url &&
    entry.row.tripId === target.native_trip &&
    same({ ...p.command.scope, session_id: target.scope.session_id }, target.scope)
  );
}
/** Caller supplies the current checked view fence; this local-only API installs no transport. */
export async function exportExpenseRecovery(owner: OriginalStayOwner, raw: ExpenseRecoveryView, fence: () => void) {
  const target = view(raw),
    assertCurrent = () => {
      owner.assertCurrent();
      fence();
      if (!expenseCommandQualificationEnabled()) refuse();
    };
  assertCurrent();
  const before = await expenseArchiveSnapshot(owner);
  assertCurrent();
  const entries = before.entries.filter((e) => belongs(e, target));
  if (!entries.length) refuse();
  const data = { ...target, entries };
  return codec.encode(data, assertCurrent);
}
async function readRecoveryFile(text: string, target: ExpenseRecoveryView, assertCurrent: () => void) {
  const decoded = await codec.read(text, assertCurrent);
  const data = keys(decoded, 'entries,native_trip,scope,source_url');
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
  // The generic journal parser checks bounds, entry shape and duplicate operation IDs.
  const incoming = originalCommandMetadata(undefined, 'expense_commands', data.entries as OriginalCommandEntry[]);
  await encodeOriginalWork(incoming, assertCurrent);
  assertCurrent();
  for (const e of data.entries as OriginalCommandEntry[]) {
    if (!belongs(e, target) || e.row_sha256 !== (await packingDependencyHash(e.row, true))) refuse();
    assertCurrent();
  }
  return data.entries as OriginalCommandEntry[];
}
/** Explicit preservation import only. Never inserts an executable queue row or publishes a cached expense. */
export async function restoreExpenseRecovery(
  owner: OriginalStayOwner,
  raw: ExpenseRecoveryView,
  text: string,
  fence: () => void
) {
  const target = view(raw),
    assertCurrent = () => {
      owner.assertCurrent();
      fence();
      if (!expenseCommandQualificationEnabled()) refuse();
    };
  assertCurrent();
  const incomingEntries = await readRecoveryFile(text, target, assertCurrent);
  const before = await expenseArchiveSnapshot(owner);
  assertCurrent();
  if (before.rows.some((r) => creationAffects(r, target.scope.trip_id, target.native_trip))) refuse();
  const entries = [...before.entries];
  for (const e of incomingEntries) {
    const old = entries.find((x) => x.id === e.id);
    if (old) {
      if (!same(old, e)) refuse();
    } else entries.push(structuredClone(e));
  }
  // Merging checks collisions with every other command domain and never downgrades
  // or overwrites an existing proof, even when an imported outcome looks newer.
  const next = originalCommandMetadata(before.meta, 'expense_commands', entries);
  await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, async () => {
    const rows = await owner.db.mutationQueue.toArray(),
      meta = await owner.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
    assertCurrent();
    if (!same(rows, before.rows) || !same(meta, before.meta)) refuse();
    await owner.db.syncMeta.put(next);
    assertCurrent();
  });
  assertCurrent();
  return { restored: entries.length - before.entries.length, automatic_replay: false as const };
}

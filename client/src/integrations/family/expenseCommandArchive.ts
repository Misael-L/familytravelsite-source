import { parseExpenseOriginal, type ExpenseOriginal } from '@family/backend/lib/costs/expenseCommandClient';
import type { ExpenseOutcome } from '@family/backend/lib/costs/expenseContract';
import type { QueuedMutation } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandDomains,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { packingDependencyProtectedIds } from '../../db/packingDependencyProtection';
import { checkedExpenseResult, expenseCommandFailure, expenseCommandQueue } from './expenseCommandOriginal';
import { sameOriginalStayRow as same, type OriginalStayOwner } from './originalStayIntentQueue';
import { packingDependencyHash } from './packingBagDependencyContract';

const changed = (): never => {
  throw expenseCommandFailure('Expense recovery work changed or is unsupported. Nothing was removed.');
};
function originalRow(row: QueuedMutation) {
  const p = parseExpenseOriginal(row.body);
  if (
    !Number.isSafeInteger(row.tripId) ||
    row.tripId === 0 ||
    row.status === 'syncing' ||
    !expenseCommandQueue.matches(row, p, row.tripId)
  )
    changed();
  return p;
}
export function checkedExpenseArchiveEntry(entry: OriginalCommandEntry) {
  const p = originalRow(entry.row);
  if (entry.id !== p.command.operation_id) changed();
  const raw = entry.proof as { format?: unknown; outcome?: unknown; previous_outcome?: unknown } | null;
  if (entry.state === 'pending' && raw === null) return { original: p, outcome: null, cancelling: true };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) changed();
  const pending = entry.state === 'pending';
  if (
    Object.keys(raw).sort().join(',') !== (pending ? 'format,previous_outcome' : 'format,outcome') ||
    raw.format !== (pending ? 'family.expense-cancellation.v1' : 'family.expense-command-proof.v1')
  )
    changed();
  const result = checkedExpenseResult(pending ? raw.previous_outcome : raw.outcome, p);
  if (
    (pending && result.status !== 'proposed') ||
    (!pending && (result.status === 'unknown' || result.status !== entry.state))
  )
    changed();
  return { original: p, outcome: result, cancelling: pending };
}
export async function expenseArchiveSnapshot(owner: OriginalStayOwner) {
  owner.assertCurrent();
  const before = await owner.db.transaction('r', owner.db.mutationQueue, owner.db.syncMeta, async () => ({
    rows: await owner.db.mutationQueue.toArray(),
    meta: await owner.db.syncMeta.get(KEY),
  }));
  owner.assertCurrent();
  const entries = originalCommandDomains(before.meta)?.expense_commands;
  if (!entries) changed();
  for (const e of entries) {
    checkedExpenseArchiveEntry(e);
    if (e.row_sha256 !== (await packingDependencyHash(e.row, true))) changed();
    owner.assertCurrent();
  }
  return { ...before, entries };
}
type Snapshot = Awaited<ReturnType<typeof expenseArchiveSnapshot>>;
export function checkedExpenseArchiveTransition(entry: OriginalCommandEntry, result: ExpenseOutcome) {
  const prior = checkedExpenseArchiveEntry(entry);
  if (result.status === 'unknown') {
    if (entry.state === 'pending' && prior.outcome === null) return;
    changed();
  }
  if (
    prior.outcome?.acknowledgement?.proposal_id &&
    result.acknowledgement?.proposal_id !== prior.outcome.acknowledgement.proposal_id
  )
    changed();
  if (
    !['pending', 'proposed'].includes(entry.state) &&
    (result.status !== entry.state || !same(result.acknowledgement, prior.outcome?.acknowledgement))
  )
    changed();
  if (
    result.status === 'proposed' &&
    prior.outcome &&
    !same(result.acknowledgement, prior.outcome.acknowledgement)
  )
    changed();
}
export function expenseArchivedOriginal(before: Snapshot, original: ExpenseOriginal, native: number) {
  const p = parseExpenseOriginal(original),
    entry = before.entries.find((e) => e.id === p.command.operation_id);
  if (
    entry &&
    (!expenseCommandQueue.matches(entry.row, p, native) ||
      !same(checkedExpenseArchiveEntry(entry).original, p))
  )
    changed();
  return entry ? structuredClone(entry) : undefined;
}
function decisionEntry(
  row: QueuedMutation,
  old: OriginalCommandEntry | undefined,
  result: ExpenseOutcome | null,
  hash: string
): OriginalCommandEntry {
  const prior = old ? checkedExpenseArchiveEntry(old) : undefined;
  if (old && !['pending', 'proposed'].includes(old.state)) {
    if (!result) changed();
    return old;
  }
  if (old && result?.status === 'proposed') {
    if (old.state === 'pending' && !prior?.outcome)
      return {
        ...old,
        proof: { format: 'family.expense-cancellation.v1', previous_outcome: structuredClone(result) },
      };
    return old;
  }
  if (result)
    return {
      id: row.id,
      row: structuredClone(row),
      row_sha256: hash,
      state: result.status as OriginalCommandEntry['state'],
      proof: { format: 'family.expense-command-proof.v1', outcome: structuredClone(result) },
    };
  if (old?.state === 'pending') return old;
  return {
    id: row.id,
    row: structuredClone(row),
    row_sha256: hash,
    state: 'pending',
    proof: prior?.outcome
      ? { format: 'family.expense-cancellation.v1', previous_outcome: structuredClone(prior.outcome) }
      : null,
  };
}
/**
 * null durably arms an explicit cancellation before its network request. A
 * checked acceptance moves the exact row out of the active queue atomically.
 * The journal proves original acceptance only, never current permission/state.
 */
export async function preserveExpenseDecision(
  owner: OriginalStayOwner,
  before: Snapshot,
  row: QueuedMutation,
  raw: ExpenseOutcome | null
) {
  const p = originalRow(row),
    old = before.entries.find((e) => e.id === row.id),
    live = before.rows.find((r) => r.id === row.id);
  if (
    (!old && !live) ||
    (old && !same(old.row, row)) ||
    (live && !same(live, row)) ||
    packingDependencyProtectedIds(before.rows).has(row.id)
  )
    changed();
  const result = raw === null ? null : checkedExpenseResult(raw, p);
  if (result?.status === 'unknown') changed();
  if (old && result) checkedExpenseArchiveTransition(old, result);
  const hash = old?.row_sha256 ?? (await packingDependencyHash(row, true));
  const entry = decisionEntry(row, old, result, hash);
  owner.assertCurrent();
  checkedExpenseArchiveEntry(entry);
  const next = originalCommandMetadata(before.meta, 'expense_commands', [
    ...before.entries.filter((e) => e.id !== row.id),
    entry,
  ]);
  await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, async () => {
    owner.assertCurrent();
    const rows = await owner.db.mutationQueue.toArray(),
      meta = await owner.db.syncMeta.get(KEY);
    owner.assertCurrent();
    if (!same(rows, before.rows) || !same(meta, before.meta)) changed();
    await owner.db.syncMeta.put(next);
    if (result && live) await owner.db.mutationQueue.delete(row.id);
    owner.assertCurrent();
  });
  owner.assertCurrent();
  return structuredClone(entry);
}

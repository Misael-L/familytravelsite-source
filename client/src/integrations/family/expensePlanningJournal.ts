import { expenseIdentity, parseExpenseScope, type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import type { QueuedMutation } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandBlocks,
  originalCommandDomains,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { packingDependencyProtectedIds } from '../../db/packingDependencyProtection';
import { createRetainedPlannerRow, creationAffects } from './creationIntentQueue';
import {
  assertExpensePlanningOwner,
  checkedExpensePlanningOutcome,
  expensePlanningFailure,
  expensePlanningOriginalUrl,
  expensePlanningQueue,
  parseExpensePlanningOriginal,
  sameExpensePlanningOutcome,
  type ExpensePlanningOriginal,
} from './expensePlanningOriginal';
import type { OriginalStayOwner } from './originalStayIntentQueue';
import { dependencyIdentity, packingDependencyHash } from './packingBagDependencyContract';

const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);
const attempt = 'family.expense-planning-attempt.v1',
  proof = 'family.expense-planning-proof.v1',
  withdrawal = 'family.expense-planning-withdrawal.v1',
  cancellation = 'family.expense-planning-cancellation-pending.v1';
const marker = (v: unknown, format: string) =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).join(',') === 'format' &&
  (v as { format: unknown }).format === format;
export function checkedExpensePlanningEntry(entry: OriginalCommandEntry) {
  const p = parseExpensePlanningOriginal(entry.row.body),
    native = entry.row.tripId;
  if (
    entry.id !== p.command.operation_id ||
    !Number.isSafeInteger(native) ||
    native === 0 ||
    entry.row.status === 'syncing' ||
    !expensePlanningQueue.matches(entry.row, p, native)
  )
    throw expensePlanningFailure();
  if (entry.state === 'pending' && entry.proof === null)
    return { original: p, phase: 'prepared' as const, outcome: null };
  if (entry.state === 'pending' && marker(entry.proof, attempt))
    return { original: p, phase: 'attempted' as const, outcome: null };
  if (entry.state === 'pending' && marker(entry.proof, cancellation))
    return { original: p, phase: 'cancellation_pending' as const, outcome: null };
  if (entry.state === 'cancelled' && marker(entry.proof, withdrawal))
    return { original: p, phase: 'withdrawn' as const, outcome: null };
  const saved = entry.proof as { format?: unknown; outcome?: unknown } | null;
  if (
    !['committed', 'cancelled'].includes(entry.state) ||
    !saved ||
    typeof saved !== 'object' ||
    Array.isArray(saved) ||
    Object.keys(saved).sort().join(',') !== 'format,outcome' ||
    saved.format !== proof
  )
    throw expensePlanningFailure();
  const outcome = checkedExpensePlanningOutcome(saved.outcome, p);
  if (outcome.status === 'unknown' || entry.state !== outcome.status) throw expensePlanningFailure();
  return { original: p, phase: outcome.status, outcome };
}
/** Read every count-change entry and its immutable row digest before using any journal transition. */
export async function readExpensePlanningJournal(owner: OriginalStayOwner) {
  owner.assertCurrent();
  const before = await owner.db.transaction(
    'r',
    owner.db.mutationQueue,
    owner.db.syncMeta,
    owner.db.importFiles,
    async () => ({
      rows: await owner.db.mutationQueue.toArray(),
      meta: await owner.db.syncMeta.get(KEY),
      imports: await owner.db.importFiles.count(),
    })
  );
  owner.assertCurrent();
  const domains = originalCommandDomains(before.meta);
  if (!domains) throw expensePlanningFailure();
  const protectedIds = packingDependencyProtectedIds(before.rows);
  for (const entry of domains.expense_planning_commands) {
    const checked = checkedExpensePlanningEntry(entry);
    assertExpensePlanningOwner(owner, checked.original, entry.row.tripId);
    if (protectedIds.has(entry.id) || entry.row_sha256 !== (await packingDependencyHash(entry.row, true)))
      throw expensePlanningFailure();
    owner.assertCurrent();
    const live = before.rows.find((r) => r.id === entry.id);
    if (
      ['prepared', 'attempted', 'cancellation_pending'].includes(checked.phase)
        ? !live || !same(live, entry.row)
        : !!live
    )
      throw expensePlanningFailure();
  }
  return { ...before, entries: structuredClone(domains.expense_planning_commands) };
}
type Snapshot = Awaited<ReturnType<typeof readExpensePlanningJournal>>;
async function write(
  owner: OriginalStayOwner,
  before: Snapshot,
  entry: OriginalCommandEntry,
  remove = false,
  add?: QueuedMutation
) {
  const domains = originalCommandDomains(before.meta);
  if (!domains) throw expensePlanningFailure();
  const entries = domains.expense_planning_commands.filter((e) => e.id !== entry.id);
  entries.push(structuredClone(entry));
  const next = originalCommandMetadata(before.meta, 'expense_planning_commands', entries);
  await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, owner.db.importFiles, async () => {
    owner.assertCurrent();
    if (
      !same(await owner.db.syncMeta.get(KEY), before.meta) ||
      !same(await owner.db.mutationQueue.toArray(), before.rows) ||
      (await owner.db.importFiles.count()) !== before.imports
    )
      throw expensePlanningFailure();
    owner.assertCurrent();
    if (add) await owner.db.mutationQueue.add(add);
    if (remove) await owner.db.mutationQueue.delete(entry.id);
    await owner.db.syncMeta.put(next);
    owner.assertCurrent();
  });
  owner.assertCurrent();
  return structuredClone(entry);
}
/** Local persistence only. The authenticated dispatcher must separately qualify admission and the current trip's file/reference state. */
export async function retainExpensePlanning(owner: OriginalStayOwner, raw: ExpensePlanningOriginal, native: number) {
  const p = assertExpensePlanningOwner(owner, raw, native),
    before = await readExpensePlanningJournal(owner),
    id = p.command.operation_id;
  const existing = before.entries.find((e) => e.id === id);
  if (existing) {
    if (!expensePlanningQueue.matches(existing.row, p, native)) throw expensePlanningFailure();
    return structuredClone(existing);
  }
  if (
    before.imports ||
    originalCommandBlocks(before.meta, id) ||
    before.rows.some((r) => r.id === id || creationAffects(r, p.command.scope.trip_id, native))
  )
    throw expensePlanningFailure();
  const row = createRetainedPlannerRow(id, native, expensePlanningOriginalUrl(p), p, before.rows),
    hash = await packingDependencyHash(row, true);
  owner.assertCurrent();
  return write(owner, before, { id, row, row_sha256: hash, state: 'pending', proof: null }, false, row);
}
async function expectedEntry(owner: OriginalStayOwner, expected: OriginalCommandEntry) {
  const saved = structuredClone(expected);
  const before = await readExpensePlanningJournal(owner),
    entry = before.entries.find((e) => e.id === saved.id);
  if (!entry || !same(entry, saved)) throw expensePlanningFailure();
  return { before, entry, checked: checkedExpensePlanningEntry(entry) };
}
/** Commit before the initial send. A qualified explicit retry keeps this same marker and exact operation; it never rearms or replaces the original. */
export async function markExpensePlanningAttempted(
  owner: OriginalStayOwner,
  expected: OriginalCommandEntry,
  currentScope: ExpenseScope
) {
  const scope = parseExpenseScope(currentScope);
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase !== 'prepared' || expenseIdentity(scope) !== expenseIdentity(checked.original.command.scope))
    throw expensePlanningFailure();
  return write(owner, before, { ...entry, proof: { format: attempt } });
}
/** Local withdrawal is available only before the durable attempt marker; there is no inferred server cancellation. */
export async function withdrawPreparedExpensePlanning(owner: OriginalStayOwner, expected: OriginalCommandEntry) {
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase !== 'prepared') throw expensePlanningFailure();
  return write(owner, before, { ...entry, state: 'cancelled', proof: { format: withdrawal } }, true);
}
/** Persist before explicit cancellation dispatch. This state never permits a send. */
export async function markExpensePlanningCancellationPending(owner: OriginalStayOwner, expected: OriginalCommandEntry) {
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase === 'cancellation_pending') return entry;
  if (!['prepared', 'attempted'].includes(checked.phase)) throw expensePlanningFailure();
  return write(owner, before, { ...entry, proof: { format: cancellation } });
}
/** Unknown observations keep the pending original intact; only authoritative
 * terminal evidence atomically removes its queue row. */
export async function preserveExpensePlanningOutcome(
  owner: OriginalStayOwner,
  expected: OriginalCommandEntry,
  raw: unknown,
  currentScope: ExpenseScope
) {
  const outcome = checkedExpensePlanningOutcome(raw, checkedExpensePlanningEntry(expected).original, currentScope);
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase === 'withdrawn') throw expensePlanningFailure();
  if (checked.phase === 'committed' || checked.phase === 'cancelled') {
    if (outcome.status === 'unknown' || !sameExpensePlanningOutcome(checked.outcome!, outcome))
      throw expensePlanningFailure();
    return entry;
  }
  if (outcome.status === 'unknown') return entry;
  return write(owner, before, { ...entry, state: outcome.status, proof: { format: proof, outcome } }, true);
}

import { expenseIdentity, parseExpenseScope, type ExpenseScope } from '@family/backend/lib/costs/expenseContract';
import type { QueuedMutation } from '../../db/offlineDb';
import {
  expensePlanningDeleteArchiveDomains,
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandBlocks,
  originalCommandDomains,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { packingDependencyProtectedIds } from '../../db/packingDependencyProtection';
import { createRetainedPlannerRow, creationAffects } from './creationIntentQueue';
import {
  assertExpensePlanningDeleteOwner,
  checkedExpensePlanningDeleteOutcome,
  expensePlanningDeleteDomain,
  expensePlanningDeleteFailure,
  expensePlanningDeleteOriginalUrl,
  expensePlanningDeleteQueue,
  isExpensePlanningDeleteRow,
  parseRetainedExpensePlanningDelete,
  sameExpensePlanningDeleteOutcome,
  type ExpensePlanningDeleteAnyOriginal,
} from './expensePlanningDeleteOriginal';
import type { OriginalStayOwner } from './originalStayIntentQueue';
import { dependencyIdentity, packingDependencyHash } from './packingBagDependencyContract';
const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);
const attempt = 'family.expense-planning-delete-attempt.v2',
  cancellation = 'family.expense-planning-delete-cancellation-pending.v2',
  withdrawal = 'family.expense-planning-delete-withdrawal.v2',
  proof = 'family.expense-planning-delete-proof.v2';
const marker = (v: unknown, format: string) =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).join(',') === 'format' &&
  (v as { format: unknown }).format === format;
export function checkedExpensePlanningDeleteEntry(entry: OriginalCommandEntry) {
  const p = parseRetainedExpensePlanningDelete(entry.row.body),
    native = entry.row.tripId;
  if (
    entry.id !== p.command.operation_id ||
    !Number.isSafeInteger(native) ||
    native === 0 ||
    entry.row.status === 'syncing' ||
    !expensePlanningDeleteQueue.matches(entry.row, p, native)
  )
    throw expensePlanningDeleteFailure();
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
    !['committed', 'proposed', 'cancelled'].includes(entry.state) ||
    !saved ||
    typeof saved !== 'object' ||
    Array.isArray(saved) ||
    Object.keys(saved).sort().join(',') !== 'format,outcome' ||
    saved.format !== proof
  )
    throw expensePlanningDeleteFailure();
  const outcome = checkedExpensePlanningDeleteOutcome(saved.outcome, p);
  if (outcome.status === 'unknown' || entry.state !== outcome.status) throw expensePlanningDeleteFailure();
  return { original: p, phase: outcome.status, outcome };
}
/** No journal repairs or row adoption: malformed, orphaned or contradictory work stays preserved. */
export async function readExpensePlanningDeleteJournal(owner: OriginalStayOwner) {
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
  if (!domains) throw expensePlanningDeleteFailure();
  const protectedIds = packingDependencyProtectedIds(before.rows),
    entries = expensePlanningDeleteArchiveDomains.flatMap((d) => domains[d]);
  for (const d of expensePlanningDeleteArchiveDomains)
    for (const e of domains[d]) {
      const checked = checkedExpensePlanningDeleteEntry(e);
      assertExpensePlanningDeleteOwner(owner, checked.original, e.row.tripId);
      if (
        expensePlanningDeleteDomain(checked.original) !== d ||
        protectedIds.has(e.id) ||
        e.row_sha256 !== (await packingDependencyHash(e.row, true))
      )
        throw expensePlanningDeleteFailure();
      owner.assertCurrent();
      const live = before.rows.find((r) => r.id === e.id);
      if (
        ['prepared', 'attempted', 'cancellation_pending'].includes(checked.phase) ? !live || !same(live, e.row) : !!live
      )
        throw expensePlanningDeleteFailure();
    }
  if (before.rows.some((row) => isExpensePlanningDeleteRow(row) && !entries.some((e) => e.id === row.id)))
    throw expensePlanningDeleteFailure();
  return { ...before, entries: structuredClone(entries) };
}
type Snapshot = Awaited<ReturnType<typeof readExpensePlanningDeleteJournal>>;
async function write(
  owner: OriginalStayOwner,
  before: Snapshot,
  entry: OriginalCommandEntry,
  remove = false,
  add?: QueuedMutation
) {
  const domains = originalCommandDomains(before.meta);
  if (!domains) throw expensePlanningDeleteFailure();
  const p = checkedExpensePlanningDeleteEntry(entry).original,
    d = expensePlanningDeleteDomain(p),
    entries = domains[d].filter((e) => e.id !== entry.id);
  entries.push(structuredClone(entry));
  const next = originalCommandMetadata(before.meta, d, entries);
  await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, owner.db.importFiles, async () => {
    owner.assertCurrent();
    if (
      !same(await owner.db.syncMeta.get(KEY), before.meta) ||
      !same(await owner.db.mutationQueue.toArray(), before.rows) ||
      (await owner.db.importFiles.count()) !== before.imports
    )
      throw expensePlanningDeleteFailure();
    owner.assertCurrent();
    if (add) await owner.db.mutationQueue.add(add);
    if (remove) await owner.db.mutationQueue.delete(entry.id);
    await owner.db.syncMeta.put(next);
    owner.assertCurrent();
  });
  owner.assertCurrent();
  return structuredClone(entry);
}
/** Local persistence only; no preparation grants execution admission or rewrites an older request. */
export async function retainExpensePlanningDelete(
  owner: OriginalStayOwner,
  raw: ExpensePlanningDeleteAnyOriginal,
  native: number
) {
  const p = assertExpensePlanningDeleteOwner(owner, raw, native),
    before = await readExpensePlanningDeleteJournal(owner),
    id = p.command.operation_id,
    existing = before.entries.find((e) => e.id === id);
  if (existing) {
    if (!expensePlanningDeleteQueue.matches(existing.row, p, native)) throw expensePlanningDeleteFailure();
    return structuredClone(existing);
  }
  if (
    before.imports ||
    originalCommandBlocks(before.meta, id) ||
    before.rows.some((r) => r.id === id || creationAffects(r, p.command.scope.trip_id, native))
  )
    throw expensePlanningDeleteFailure();
  const row = createRetainedPlannerRow(id, native, expensePlanningDeleteOriginalUrl(p), p, before.rows),
    hash = await packingDependencyHash(row, true);
  owner.assertCurrent();
  return write(owner, before, { id, row, row_sha256: hash, state: 'pending', proof: null }, false, row);
}
async function expectedEntry(owner: OriginalStayOwner, expected: OriginalCommandEntry) {
  const saved = structuredClone(expected),
    before = await readExpensePlanningDeleteJournal(owner),
    entry = before.entries.find((e) => e.id === saved.id);
  if (!entry || !same(entry, saved)) throw expensePlanningDeleteFailure();
  return { before, entry, checked: checkedExpensePlanningDeleteEntry(entry) };
}
/** Commit before sending. Attempted requests have no automatic resend or reset transition. */
export async function markExpensePlanningDeleteAttempted(
  owner: OriginalStayOwner,
  expected: OriginalCommandEntry,
  currentScope: ExpenseScope
) {
  const scope = parseExpenseScope(currentScope),
    { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase !== 'prepared' || expenseIdentity(scope) !== expenseIdentity(checked.original.command.scope))
    throw expensePlanningDeleteFailure();
  return write(owner, before, { ...entry, proof: { format: attempt } });
}
export async function withdrawPreparedExpensePlanningDelete(owner: OriginalStayOwner, expected: OriginalCommandEntry) {
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase !== 'prepared') throw expensePlanningDeleteFailure();
  return write(owner, before, { ...entry, state: 'cancelled', proof: { format: withdrawal } }, true);
}
/** Persist before any cancellation request; this phase can never be submitted or withdrawn as unsent. */
export async function markExpensePlanningDeleteCancellationPending(
  owner: OriginalStayOwner,
  expected: OriginalCommandEntry
) {
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase === 'cancellation_pending') return entry;
  if (!['prepared', 'attempted'].includes(checked.phase)) throw expensePlanningDeleteFailure();
  return write(owner, before, { ...entry, proof: { format: cancellation } });
}
export async function preserveExpensePlanningDeleteOutcome(
  owner: OriginalStayOwner,
  expected: OriginalCommandEntry,
  raw: unknown,
  currentScope: ExpenseScope
) {
  const saved = structuredClone(expected),
    outcome = checkedExpensePlanningDeleteOutcome(
      raw,
      checkedExpensePlanningDeleteEntry(saved).original,
      parseExpenseScope(currentScope)
    ),
    { before, entry, checked } = await expectedEntry(owner, saved);
  if (checked.phase === 'withdrawn') throw expensePlanningDeleteFailure();
  if (['committed', 'proposed', 'cancelled'].includes(checked.phase)) {
    if (outcome.status === 'unknown' || !sameExpensePlanningDeleteOutcome(checked.outcome!, outcome))
      throw expensePlanningDeleteFailure();
    return entry;
  }
  if (outcome.status === 'unknown') return entry;
  return write(owner, before, { ...entry, state: outcome.status, proof: { format: proof, outcome } }, true);
}

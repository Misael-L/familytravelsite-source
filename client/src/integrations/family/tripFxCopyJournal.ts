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
import type { OriginalStayOwner } from './originalStayIntentQueue';
import { dependencyIdentity, packingDependencyHash } from './packingBagDependencyContract';
import {
  assertTripFxCopyOwner,
  checkedTripFxCopyOutcome,
  parseTripFxCopyOriginal,
  sameTripFxCopyOutcome,
  tripFxCopyFailure,
  tripFxCopyOriginalUrl,
  tripFxCopyQueue,
  type TripFxCopyOriginal,
} from './tripFxCopyOriginal';

const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);
const attempt = 'family.trip-fx-copy-attempt.v1',
  proof = 'family.trip-fx-copy-proof.v1',
  withdrawal = 'family.trip-fx-copy-withdrawal.v1';
const marker = (v: unknown, format: string) =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).join(',') === 'format' &&
  (v as { format: unknown }).format === format;
export function checkedTripFxCopyEntry(entry: OriginalCommandEntry) {
  const p = parseTripFxCopyOriginal(entry.row.body),
    native = entry.row.tripId;
  if (
    entry.id !== p.command.operation_id ||
    !Number.isSafeInteger(native) ||
    native === 0 ||
    entry.row.status === 'syncing' ||
    !tripFxCopyQueue.matches(entry.row, p, native)
  )
    throw tripFxCopyFailure();
  if (entry.state === 'pending' && entry.proof === null)
    return { original: p, phase: 'prepared' as const, outcome: null };
  if (entry.state === 'pending' && marker(entry.proof, attempt))
    return { original: p, phase: 'attempted' as const, outcome: null };
  if (entry.state === 'cancelled' && marker(entry.proof, withdrawal))
    return { original: p, phase: 'withdrawn' as const, outcome: null };
  const saved = entry.proof as { format?: unknown; outcome?: unknown } | null;
  if (
    entry.state !== 'committed' ||
    !saved ||
    typeof saved !== 'object' ||
    Array.isArray(saved) ||
    Object.keys(saved).sort().join(',') !== 'format,outcome' ||
    saved.format !== proof
  )
    throw tripFxCopyFailure();
  return { original: p, phase: 'committed' as const, outcome: checkedTripFxCopyOutcome(saved.outcome, p) };
}
/** Read every copy entry and its immutable row digest before using any journal transition. */
export async function readTripFxCopyJournal(owner: OriginalStayOwner) {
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
  if (!domains) throw tripFxCopyFailure();
  const protectedIds = packingDependencyProtectedIds(before.rows);
  for (const entry of domains.trip_fx_copies) {
    const checked = checkedTripFxCopyEntry(entry);
    assertTripFxCopyOwner(owner, checked.original, entry.row.tripId);
    if (protectedIds.has(entry.id) || entry.row_sha256 !== (await packingDependencyHash(entry.row, true)))
      throw tripFxCopyFailure();
    owner.assertCurrent();
    const live = before.rows.find((r) => r.id === entry.id);
    if (checked.phase === 'prepared' || checked.phase === 'attempted' ? !live || !same(live, entry.row) : !!live)
      throw tripFxCopyFailure();
  }
  return { ...before, entries: structuredClone(domains.trip_fx_copies) };
}
type Snapshot = Awaited<ReturnType<typeof readTripFxCopyJournal>>;
async function write(
  owner: OriginalStayOwner,
  before: Snapshot,
  entry: OriginalCommandEntry,
  remove = false,
  add?: QueuedMutation
) {
  const domains = originalCommandDomains(before.meta);
  if (!domains) throw tripFxCopyFailure();
  const entries = domains.trip_fx_copies.filter((e) => e.id !== entry.id);
  entries.push(structuredClone(entry));
  const next = originalCommandMetadata(before.meta, 'trip_fx_copies', entries);
  await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, owner.db.importFiles, async () => {
    owner.assertCurrent();
    if (
      !same(await owner.db.syncMeta.get(KEY), before.meta) ||
      !same(await owner.db.mutationQueue.toArray(), before.rows) ||
      (await owner.db.importFiles.count()) !== before.imports
    )
      throw tripFxCopyFailure();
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
export async function retainTripFxCopy(owner: OriginalStayOwner, raw: TripFxCopyOriginal, native: number) {
  const p = assertTripFxCopyOwner(owner, raw, native),
    before = await readTripFxCopyJournal(owner),
    id = p.command.operation_id;
  const existing = before.entries.find((e) => e.id === id);
  if (existing) {
    if (!tripFxCopyQueue.matches(existing.row, p, native)) throw tripFxCopyFailure();
    return structuredClone(existing);
  }
  if (
    before.imports ||
    originalCommandBlocks(before.meta, id) ||
    before.rows.some((r) => r.id === id || creationAffects(r, p.command.scope.trip_id, native))
  )
    throw tripFxCopyFailure();
  const row = createRetainedPlannerRow(id, native, tripFxCopyOriginalUrl(p), p, before.rows),
    hash = await packingDependencyHash(row, true);
  owner.assertCurrent();
  return write(owner, before, { id, row, row_sha256: hash, state: 'pending', proof: null }, false, row);
}
async function expectedEntry(owner: OriginalStayOwner, expected: OriginalCommandEntry) {
  const saved = structuredClone(expected);
  const before = await readTripFxCopyJournal(owner),
    entry = before.entries.find((e) => e.id === saved.id);
  if (!entry || !same(entry, saved)) throw tripFxCopyFailure();
  return { before, entry, checked: checkedTripFxCopyEntry(entry) };
}
/** Commit before the initial send. A qualified explicit retry keeps this same marker and exact operation; it never rearms or replaces the original. */
export async function markTripFxCopyAttempted(
  owner: OriginalStayOwner,
  expected: OriginalCommandEntry,
  currentScope: ExpenseScope
) {
  const scope = parseExpenseScope(currentScope);
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase !== 'prepared' || expenseIdentity(scope) !== expenseIdentity(checked.original.command.scope))
    throw tripFxCopyFailure();
  return write(owner, before, { ...entry, proof: { format: attempt } });
}
/** Local withdrawal is available only before the durable attempt marker; there is no inferred server cancellation. */
export async function withdrawPreparedTripFxCopy(owner: OriginalStayOwner, expected: OriginalCommandEntry) {
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase !== 'prepared') throw tripFxCopyFailure();
  return write(owner, before, { ...entry, state: 'cancelled', proof: { format: withdrawal } }, true);
}
/** Caller supplies a separately authenticated complete outcome. Permission failures and absent outcomes never call this transition. */
export async function preserveTripFxCopyOutcome(
  owner: OriginalStayOwner,
  expected: OriginalCommandEntry,
  raw: unknown,
  currentScope: ExpenseScope
) {
  const outcome = checkedTripFxCopyOutcome(raw, checkedTripFxCopyEntry(expected).original, currentScope);
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase === 'committed') {
    if (!sameTripFxCopyOutcome(checked.outcome, outcome)) throw tripFxCopyFailure();
    return entry;
  }
  if (checked.phase !== 'attempted') throw tripFxCopyFailure();
  return write(owner, before, { ...entry, state: 'committed', proof: { format: proof, outcome } }, true);
}

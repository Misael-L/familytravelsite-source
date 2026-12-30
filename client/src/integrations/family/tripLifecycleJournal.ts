import { parseTripLifecycleScope, type TripLifecycleScope } from '@family/backend/lib/trips/lifecycle';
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
  assertTripLifecycleOwner,
  checkedTripLifecycleOutcome,
  parseTripLifecycleOriginal,
  sameTripLifecycleOutcome,
  tripLifecycleFailure,
  tripLifecycleOriginalUrl,
  tripLifecycleQueue,
  type TripLifecycleOriginal,
} from './tripLifecycleOriginal';

const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);
const attempt = 'family.trip-lifecycle-attempt.v1',
  proof = 'family.trip-lifecycle-proof.v1',
  withdrawal = 'family.trip-lifecycle-withdrawal.v1',
  cancellation = 'family.trip-lifecycle-cancellation-pending.v1';
const marker = (v: unknown, format: string) =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).join(',') === 'format' &&
  (v as { format: unknown }).format === format;
function retainedLifecycleOriginal(entry: OriginalCommandEntry) {
  const p = parseTripLifecycleOriginal(entry.row.body),
    native = entry.row.tripId;
  if (
    entry.id !== p.command.operation_id ||
    !Number.isSafeInteger(native) ||
    native === 0 ||
    entry.row.status === 'syncing' ||
    !tripLifecycleQueue.matches(entry.row, p, native)
  )
    throw tripLifecycleFailure();
  return p;
}
export function checkedTripLifecycleEntry(entry: OriginalCommandEntry) {
  const p = retainedLifecycleOriginal(entry);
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
    throw tripLifecycleFailure();
  const outcome = checkedTripLifecycleOutcome(saved.outcome, p);
  if (outcome.status === 'unknown' || entry.state !== outcome.status) throw tripLifecycleFailure();
  return { original: p, phase: outcome.status, outcome };
}
/** Read every lifecycle entry and its immutable row digest before using any journal transition. */
export async function readTripLifecycleJournal(owner: OriginalStayOwner) {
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
  if (!domains) throw tripLifecycleFailure();
  const protectedIds = packingDependencyProtectedIds(before.rows);
  for (const entry of domains.trip_lifecycle) {
    const checked = checkedTripLifecycleEntry(entry);
    assertTripLifecycleOwner(owner, checked.original, entry.row.tripId);
    if (protectedIds.has(entry.id) || entry.row_sha256 !== (await packingDependencyHash(entry.row, true)))
      throw tripLifecycleFailure();
    owner.assertCurrent();
    const live = before.rows.find((r) => r.id === entry.id);
    if (
      ['prepared', 'attempted', 'cancellation_pending'].includes(checked.phase)
        ? !live || !same(live, entry.row)
        : !!live
    )
      throw tripLifecycleFailure();
  }
  return { ...before, entries: structuredClone(domains.trip_lifecycle) };
}
type Snapshot = Awaited<ReturnType<typeof readTripLifecycleJournal>>;
async function write(
  owner: OriginalStayOwner,
  before: Snapshot,
  entry: OriginalCommandEntry,
  remove = false,
  add?: QueuedMutation
) {
  const domains = originalCommandDomains(before.meta);
  if (!domains) throw tripLifecycleFailure();
  const entries = domains.trip_lifecycle.filter((e) => e.id !== entry.id);
  entries.push(structuredClone(entry));
  const next = originalCommandMetadata(before.meta, 'trip_lifecycle', entries);
  await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, owner.db.importFiles, async () => {
    owner.assertCurrent();
    if (
      !same(await owner.db.syncMeta.get(KEY), before.meta) ||
      !same(await owner.db.mutationQueue.toArray(), before.rows) ||
      (await owner.db.importFiles.count()) !== before.imports
    )
      throw tripLifecycleFailure();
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
export async function retainTripLifecycle(owner: OriginalStayOwner, raw: TripLifecycleOriginal, native: number) {
  const p = assertTripLifecycleOwner(owner, raw, native),
    before = await readTripLifecycleJournal(owner),
    id = p.command.operation_id;
  const existing = before.entries.find((e) => e.id === id);
  if (existing) {
    if (!tripLifecycleQueue.matches(existing.row, p, native)) throw tripLifecycleFailure();
    return structuredClone(existing);
  }
  if (
    before.imports ||
    originalCommandBlocks(before.meta, id) ||
    before.rows.some((r) => r.id === id || creationAffects(r, p.command.scope.trip_id, native))
  )
    throw tripLifecycleFailure();
  const row = createRetainedPlannerRow(id, native, tripLifecycleOriginalUrl(p), p, before.rows),
    hash = await packingDependencyHash(row, true);
  owner.assertCurrent();
  return write(owner, before, { id, row, row_sha256: hash, state: 'pending', proof: null }, false, row);
}
async function expectedEntry(owner: OriginalStayOwner, expected: OriginalCommandEntry) {
  const saved = structuredClone(expected);
  const before = await readTripLifecycleJournal(owner),
    entry = before.entries.find((e) => e.id === saved.id);
  if (!entry || !same(entry, saved)) throw tripLifecycleFailure();
  return { before, entry, checked: checkedTripLifecycleEntry(entry) };
}
/** Commit before the initial send. A qualified explicit retry keeps this same marker and exact operation; it never rearms or replaces the original. */
export async function markTripLifecycleAttempted(
  owner: OriginalStayOwner,
  expected: OriginalCommandEntry,
  currentScope: TripLifecycleScope
) {
  const scope = parseTripLifecycleScope(currentScope);
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase !== 'prepared' || !same(scope, checked.original.command.scope)) throw tripLifecycleFailure();
  return write(owner, before, { ...entry, proof: { format: attempt } });
}
/** Local withdrawal is available only before the durable attempt marker; there is no inferred server cancellation. */
export async function withdrawPreparedTripLifecycle(owner: OriginalStayOwner, expected: OriginalCommandEntry) {
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase !== 'prepared') throw tripLifecycleFailure();
  return write(owner, before, { ...entry, state: 'cancelled', proof: { format: withdrawal } }, true);
}
/** Persist before explicit cancellation dispatch. This state never permits a send. */
export async function markTripLifecycleCancellationPending(owner: OriginalStayOwner, expected: OriginalCommandEntry) {
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase === 'cancellation_pending') return entry;
  if (!['prepared', 'attempted'].includes(checked.phase)) throw tripLifecycleFailure();
  return write(owner, before, { ...entry, proof: { format: cancellation } });
}
/** Unknown observations keep the pending original intact; only authoritative
 * terminal evidence atomically removes its queue row. */
export async function preserveTripLifecycleOutcome(
  owner: OriginalStayOwner,
  expected: OriginalCommandEntry,
  raw: unknown,
  currentScope: TripLifecycleScope
) {
  const outcome = checkedTripLifecycleOutcome(raw, checkedTripLifecycleEntry(expected).original, currentScope);
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase === 'withdrawn') throw tripLifecycleFailure();
  if (checked.phase === 'committed' || checked.phase === 'cancelled') {
    if (!checked.outcome || outcome.status === 'unknown' || !sameTripLifecycleOutcome(checked.outcome, outcome))
      throw tripLifecycleFailure();
    return entry;
  }
  if (outcome.status === 'unknown') return entry;
  return write(owner, before, { ...entry, state: outcome.status, proof: { format: proof, outcome } }, true);
}

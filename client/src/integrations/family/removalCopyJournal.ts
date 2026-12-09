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
  assertRemovalCopyOwner,
  checkedRemovalCopyOutcome,
  parseRemovalCopyOriginal,
  removalCopyFailure,
  removalCopyOriginalUrl,
  removalCopyQueue,
  sameRemovalCopyOutcome,
  type RemovalCopyOriginal,
} from './removalCopyOriginal';

const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);
const attempt = 'family.trip-planning-copy-attempt.v2',
  proof = 'family.trip-planning-copy-proof.v2',
  withdrawal = 'family.trip-planning-copy-withdrawal.v2',
  cancellation = 'family.trip-planning-copy-cancellation-pending.v2';
const marker = (v: unknown, format: string) =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).join(',') === 'format' &&
  (v as { format: unknown }).format === format;
function terminalProof(value: unknown): value is { format: string; outcome: unknown } {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).sort().join(',') === 'format,outcome' &&
    (value as { format: unknown }).format === proof
  );
}
export function checkedRemovalCopyEntry(entry: OriginalCommandEntry) {
  const p = parseRemovalCopyOriginal(entry.row.body),
    native = entry.row.tripId;
  if (
    entry.id !== p.command.operation_id ||
    !Number.isSafeInteger(native) ||
    native === 0 ||
    entry.row.status === 'syncing' ||
    !removalCopyQueue.matches(entry.row, p, native)
  )
    throw removalCopyFailure();
  if (entry.state === 'pending' && entry.proof === null)
    return { original: p, phase: 'prepared' as const, outcome: null };
  if (entry.state === 'pending' && marker(entry.proof, attempt))
    return { original: p, phase: 'attempted' as const, outcome: null };
  if (entry.state === 'pending' && marker(entry.proof, cancellation))
    return { original: p, phase: 'cancellation_pending' as const, outcome: null };
  if (entry.state === 'cancelled' && marker(entry.proof, withdrawal))
    return { original: p, phase: 'withdrawn' as const, outcome: null };
  const saved = entry.proof;
  if (!['committed', 'cancelled'].includes(entry.state) || !terminalProof(saved)) throw removalCopyFailure();
  const outcome = checkedRemovalCopyOutcome(saved.outcome, p);
  if (outcome.status === 'unknown' || entry.state !== outcome.status) throw removalCopyFailure();
  return { original: p, phase: outcome.status, outcome };
}
/** Read every copy entry and its immutable row digest before using any journal transition. */
export async function readRemovalCopyJournal(owner: OriginalStayOwner) {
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
  if (!domains) throw removalCopyFailure();
  const protectedIds = packingDependencyProtectedIds(before.rows);
  for (const entry of domains.removal_copies) {
    const checked = checkedRemovalCopyEntry(entry);
    assertRemovalCopyOwner(owner, checked.original, entry.row.tripId);
    if (protectedIds.has(entry.id) || entry.row_sha256 !== (await packingDependencyHash(entry.row, true)))
      throw removalCopyFailure();
    owner.assertCurrent();
    const live = before.rows.find((r) => r.id === entry.id);
    if (
      ['prepared', 'attempted', 'cancellation_pending'].includes(checked.phase)
        ? !live || !same(live, entry.row)
        : !!live
    )
      throw removalCopyFailure();
  }
  for (const row of before.rows)
    if (
      /^\/trips\/[^/]+\/family\/removal-copies(?:\/|$)/.test(row.url) &&
      !domains.removal_copies.some((e) => e.id === row.id)
    )
      throw removalCopyFailure();
  return { ...before, entries: structuredClone(domains.removal_copies) };
}
type Snapshot = Awaited<ReturnType<typeof readRemovalCopyJournal>>;
async function write(
  owner: OriginalStayOwner,
  before: Snapshot,
  entry: OriginalCommandEntry,
  remove = false,
  add?: QueuedMutation
) {
  const domains = originalCommandDomains(before.meta);
  if (!domains) throw removalCopyFailure();
  const entries = domains.removal_copies.filter((e) => e.id !== entry.id);
  entries.push(structuredClone(entry));
  const next = originalCommandMetadata(before.meta, 'removal_copies', entries);
  await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, owner.db.importFiles, async () => {
    owner.assertCurrent();
    if (
      !same(await owner.db.syncMeta.get(KEY), before.meta) ||
      !same(await owner.db.mutationQueue.toArray(), before.rows) ||
      (await owner.db.importFiles.count()) !== before.imports
    )
      throw removalCopyFailure();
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
export async function retainRemovalCopy(owner: OriginalStayOwner, raw: RemovalCopyOriginal, native: number) {
  const p = assertRemovalCopyOwner(owner, raw, native),
    before = await readRemovalCopyJournal(owner),
    id = p.command.operation_id;
  const existing = before.entries.find((e) => e.id === id);
  if (existing) {
    if (!removalCopyQueue.matches(existing.row, p, native)) throw removalCopyFailure();
    return structuredClone(existing);
  }
  if (
    before.imports ||
    originalCommandBlocks(before.meta, id) ||
    before.rows.some((r) => r.id === id || creationAffects(r, p.command.scope.trip_id, native))
  )
    throw removalCopyFailure();
  const row = createRetainedPlannerRow(id, native, removalCopyOriginalUrl(p), p, before.rows),
    hash = await packingDependencyHash(row, true);
  owner.assertCurrent();
  return write(owner, before, { id, row, row_sha256: hash, state: 'pending', proof: null }, false, row);
}
async function expectedEntry(owner: OriginalStayOwner, expected: OriginalCommandEntry) {
  const saved = structuredClone(expected);
  const before = await readRemovalCopyJournal(owner),
    entry = before.entries.find((e) => e.id === saved.id);
  if (!entry || !same(entry, saved)) throw removalCopyFailure();
  return { before, entry, checked: checkedRemovalCopyEntry(entry) };
}
/** Commit before the initial send. A qualified explicit retry keeps this same marker and exact operation; it never rearms or replaces the original. */
export async function markRemovalCopyAttempted(
  owner: OriginalStayOwner,
  expected: OriginalCommandEntry,
  currentScope: ExpenseScope
) {
  const scope = parseExpenseScope(currentScope);
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase !== 'prepared' || expenseIdentity(scope) !== expenseIdentity(checked.original.command.scope))
    throw removalCopyFailure();
  return write(owner, before, { ...entry, proof: { format: attempt } });
}
/** Local withdrawal is available only before the durable attempt marker; there is no inferred server cancellation. */
export async function withdrawPreparedRemovalCopy(owner: OriginalStayOwner, expected: OriginalCommandEntry) {
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase !== 'prepared') throw removalCopyFailure();
  return write(owner, before, { ...entry, state: 'cancelled', proof: { format: withdrawal } }, true);
}
/** Persist before explicit cancellation dispatch. This state never permits a send. */
export async function markRemovalCopyCancellationPending(owner: OriginalStayOwner, expected: OriginalCommandEntry) {
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase === 'cancellation_pending') return entry;
  if (!['prepared', 'attempted'].includes(checked.phase)) throw removalCopyFailure();
  return write(owner, before, { ...entry, proof: { format: cancellation } });
}
/** Unknown observations keep the pending original intact; only authoritative
 * terminal evidence atomically removes its queue row. */
export async function preserveRemovalCopyOutcome(
  owner: OriginalStayOwner,
  expected: OriginalCommandEntry,
  raw: unknown,
  currentScope: ExpenseScope
) {
  const outcome = checkedRemovalCopyOutcome(raw, checkedRemovalCopyEntry(expected).original, currentScope);
  const { before, entry, checked } = await expectedEntry(owner, expected);
  if (checked.phase === 'withdrawn') throw removalCopyFailure();
  if (checked.phase === 'committed' || checked.phase === 'cancelled') {
    if (outcome.status === 'unknown' || !checked.outcome || !sameRemovalCopyOutcome(checked.outcome, outcome))
      throw removalCopyFailure();
    return entry;
  }
  if (outcome.status === 'unknown') return entry;
  return write(owner, before, { ...entry, state: outcome.status, proof: { format: proof, outcome } }, true);
}

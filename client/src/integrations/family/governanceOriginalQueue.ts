import type { QueuedMutation } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  ORIGINAL_COMMAND_ARCHIVE_MAX_BYTES as MAX_BYTES,
  originalCommandBlocks,
  originalCommandDomains,
  originalCommandMetadata,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import type { captureWriteSession } from '../../sync/writeSession';
import { createRetainedPlannerRow, creationAffects } from './creationIntentQueue';
import {
  checkedGovernanceOriginalOutcome,
  governanceFailure,
  governanceOriginalIdentity,
  governanceOriginalIntent,
  governanceOriginalUrl,
  type GovernanceOriginalIntent,
} from './governanceOriginalDispatch';
import { packingDependencyHash } from './packingBagDependencyContract';
type Owner = ReturnType<typeof captureWriteSession>;
/** Earlier generic queue interpreters must leave these complete originals opaque. */
export const GOVERNANCE_ORIGINAL_QUEUE_SCHEMA = 23;
const same = (a: unknown, b: unknown) => governanceOriginalIdentity(a) === governanceOriginalIdentity(b);
const keys = new Set([
  'id',
  'tripId',
  'method',
  'url',
  'body',
  'createdAt',
  'status',
  'attempts',
  'lastError',
  'retentionPolicy',
  'schemaVersion',
  'buildVersion',
  'retryAfter',
  'syncingSince',
  'conflictAt',
  'conflictServer',
  'recoveryHold',
]);
const changed = (): never =>
  governanceFailure('Original governance work or its recovery record changed. Nothing was removed.');
export function parseGovernanceOriginalRow(row: QueuedMutation) {
  if (
    Object.keys(row).some((key) => !keys.has(key)) ||
    !['pending', 'failed', 'conflict'].includes(row.status) ||
    row.schemaVersion !== GOVERNANCE_ORIGINAL_QUEUE_SCHEMA ||
    row.retentionPolicy !== 'family-original-v1' ||
    row.method !== 'POST' ||
    !Number.isSafeInteger(row.tripId) ||
    row.tripId === 0 ||
    !Number.isFinite(row.createdAt) ||
    !Number.isSafeInteger(row.attempts) ||
    row.attempts < 0 ||
    typeof row.buildVersion !== 'string'
  )
    changed();
  const p = governanceOriginalIntent.parse(row.body);
  if (row.id !== p.command.operation_id || row.url !== governanceOriginalUrl(p.command.scope.trip_id) + '/commands')
    changed();
  governanceOriginalIdentity(row);
  return p;
}
// A committed original references its immutable submission/review receipt.
// Cancelling an unreceived command never decides the business proposal.
const decision = (proof: ReturnType<typeof checkedGovernanceOriginalOutcome>): OriginalCommandEntry['state'] =>
  proof.status === 'cancelled' ? 'cancelled' : 'committed';
export async function governanceOriginalArchiveSnapshot(owner: Owner) {
  const db = owner.db;
  const snapshot = await db.transaction('r', db.mutationQueue, db.syncMeta, async () => ({
    rows: await db.mutationQueue.toArray(),
    meta: await db.syncMeta.get(KEY),
  }));
  owner.assertCurrent();
  const entries = originalCommandDomains(snapshot.meta)?.plan_governance;
  if (!entries) changed();
  for (const e of entries) {
    const p = parseGovernanceOriginalRow(e.row);
    if (e.row_sha256 !== (await packingDependencyHash(e.row, true))) changed();
    owner.assertCurrent();
    if (e.state !== 'pending') {
      const result = checkedGovernanceOriginalOutcome(p, e.proof);
      if (result.status === 'unknown' || decision(result) !== e.state) changed();
    }
  }
  return { ...snapshot, entries };
}
export async function retainGovernanceOriginal(owner: Owner, original: GovernanceOriginalIntent, native: number) {
  const p = governanceOriginalIntent.parse(original),
    db = owner.db;
  return db.transaction('rw', db.mutationQueue, db.syncMeta, async () => {
    const rows = await db.mutationQueue.toArray(),
      meta = await db.syncMeta.get(KEY);
    owner.assertCurrent();
    if (!Number.isSafeInteger(native) || native === 0 || rows.some((r) => !Number.isFinite(r.createdAt))) changed();
    if (originalCommandBlocks(meta, p.command.operation_id)) changed();
    if (rows.some((r) => r.id !== p.command.operation_id && creationAffects(r, p.command.scope.trip_id, native)))
      governanceFailure('Resolve the older Trip save before another governance operation.');
    const prior = rows.find((r) => r.id === p.command.operation_id);
    if (prior) {
      if (prior.tripId !== native || !same(parseGovernanceOriginalRow(prior), p)) changed();
      return structuredClone(prior);
    }
    const row = {
      ...createRetainedPlannerRow(
        p.command.operation_id,
        native,
        governanceOriginalUrl(p.command.scope.trip_id) + '/commands',
        p,
        rows
      ),
      schemaVersion: GOVERNANCE_ORIGINAL_QUEUE_SCHEMA,
    };
    await db.mutationQueue.add(row);
    owner.assertCurrent();
    return structuredClone(row);
  });
}
function validateGovernanceOriginalDecision(
  p: GovernanceOriginalIntent,
  old: OriginalCommandEntry | undefined,
  proof: ReturnType<typeof checkedGovernanceOriginalOutcome> | null
) {
  if (proof) {
    const checked = checkedGovernanceOriginalOutcome(p, proof);
    if (checked.status === 'unknown') changed();
    if (old?.state !== 'pending' && old) {
      const previous = checkedGovernanceOriginalOutcome(p, old.proof);
      if (previous.status !== checked.status || !same(previous.acknowledgement, checked.acknowledgement)) changed();
    }
  } else if (old && old.state !== 'pending') changed();
}
/** null arms an explicit cancellation before its network request; never means discard. */
export async function saveGovernanceOriginalDecision(
  owner: Owner,
  before: Awaited<ReturnType<typeof governanceOriginalArchiveSnapshot>>,
  row: QueuedMutation,
  proof: ReturnType<typeof checkedGovernanceOriginalOutcome> | null
) {
  const p = parseGovernanceOriginalRow(row),
    old = before.entries.find((e) => e.id === row.id),
    live = before.rows.find((r) => r.id === row.id);
  if ((!live && !old) || (live && !same(live, row)) || (old && !same(old.row, row))) changed();
  validateGovernanceOriginalDecision(p, old, proof);
  const entry: OriginalCommandEntry = {
    id: row.id,
    row: structuredClone(row),
    row_sha256: old?.row_sha256 ?? (await packingDependencyHash(row, true)),
    state: proof ? decision(proof) : 'pending',
    proof: structuredClone(proof),
  };
  owner.assertCurrent();
  const meta = originalCommandMetadata(before.meta, 'plan_governance', [
    ...before.entries.filter((e) => e.id !== row.id),
    entry,
  ]);
  if (new TextEncoder().encode(governanceOriginalIdentity(meta)).length > MAX_BYTES) changed();
  const db = owner.db;
  await db.transaction('rw', db.mutationQueue, db.syncMeta, async () => {
    const rows = await db.mutationQueue.toArray(),
      current = await db.syncMeta.get(KEY);
    owner.assertCurrent();
    if (!same(rows, before.rows) || !same(current, before.meta)) changed();
    await db.syncMeta.put(meta);
    if (proof && live) await db.mutationQueue.delete(row.id);
    owner.assertCurrent();
  });
  owner.assertCurrent();
}

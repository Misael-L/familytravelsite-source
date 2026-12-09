import { parseTripFxCopyOutcome } from '@family/backend/lib/costs/expenseFxCopy';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import wire from '../../../../family-backend/tests/expenseFxCopySqlFixture.json';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { invalidateOfflineSession, offlineDb, type QueuedMutation } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY as KEY,
  originalCommandDomains,
  originalCommandMetadata,
} from '../../db/originalCommandArchive';
import { installReadOnlySession } from '../../db/readOnlySession';
import { mutationQueue } from '../../sync/mutationQueue';
import { _resetNetworkMode } from '../../sync/networkMode';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureWriteSession } from '../../sync/writeSession';
import { dependencyIdentity, packingDependencyHash } from './packingBagDependencyContract';
import {
  checkedTripFxCopyEntry,
  markTripFxCopyAttempted,
  preserveTripFxCopyOutcome,
  readTripFxCopyJournal,
  retainTripFxCopy,
  withdrawPreparedTripFxCopy,
} from './tripFxCopyJournal';
import {
  assertTripFxCopyOwner,
  parseTripFxCopyOriginal,
  tripFxCopyOriginalUrl,
  type TripFxCopyOriginal,
} from './tripFxCopyOriginal';
let fixture: Awaited<ReturnType<typeof familyImportFixture>>,
  owner: ReturnType<typeof captureWriteSession>,
  original: TripFxCopyOriginal;
const native = 714,
  source = 'http://127.0.0.1:58071',
  record = parseTripFxCopyOutcome(wire.records.copy_outcome);
const nextId = 'f4795f7a-a723-4890-aae9-a7daeec9ea90';
const snapshot = async () => ({
  queue: await offlineDb.mutationQueue.toArray(),
  meta: await offlineDb.syncMeta.get(KEY),
});
const prepare = () => retainTripFxCopy(owner, original, native);
const attempted = async () => markTripFxCopyAttempted(owner, await prepare(), original.command.scope);
beforeEach(async () => {
  _resetNetworkMode();
  installTestLocks();
  mutationQueue._resetFlushing();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  const s = record.scope;
  fixture = await familyImportFixture({
    format: 'family.native-owner.v1',
    source,
    native_user: 274271,
    user_id: s.user_id,
    person_id: s.person_id,
    family_id: s.family_id,
  });
  owner = captureWriteSession();
  original = parseTripFxCopyOriginal({
    format: 'family.trip-fx-copy-intent.v1',
    source_url: source,
    command: { operation_id: record.operation_id, scope: s, title: 'Iceland (copy)' },
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  mutationQueue._resetFlushing();
  await fixture.close();
  _resetNetworkMode();
});
it('retains one complete original in the queue and journal atomically and survives a cold owner', async () => {
  const entry = await prepare(),
    before = await snapshot();
  expect(checkedTripFxCopyEntry(entry).phase).toBe('prepared');
  expect(entry.row.body).toEqual(original);
  expect(entry.row.url).toBe(tripFxCopyOriginalUrl(original));
  expect(entry.row_sha256).toBe(await packingDependencyHash(entry.row, true));
  expect(before.queue).toEqual([entry.row]);
  expect(await retainTripFxCopy(captureWriteSession(), original, native)).toEqual(entry);
  expect((await readTripFxCopyJournal(captureWriteSession())).entries).toEqual([entry]);
  expect(await snapshot()).toEqual(before);
});
it('marks the one attempted request without rewriting its original row', async () => {
  const prepared = await prepare(),
    armed = await markTripFxCopyAttempted(owner, prepared, original.command.scope);
  expect(checkedTripFxCopyEntry(armed).phase).toBe('attempted');
  expect(armed.row).toEqual(prepared.row);
  expect(armed.row_sha256).toBe(prepared.row_sha256);
  expect(await offlineDb.mutationQueue.get(armed.id)).toEqual(prepared.row);
  await expect(markTripFxCopyAttempted(captureWriteSession(), armed, original.command.scope)).rejects.toThrow();
  await expect(withdrawPreparedTripFxCopy(owner, armed)).rejects.toThrow();
});
it('only one competing dispatcher can commit the attempted marker', async () => {
  const e = await prepare(),
    out = await Promise.allSettled([
      markTripFxCopyAttempted(owner, e, original.command.scope),
      markTripFxCopyAttempted(captureWriteSession(), e, original.command.scope),
    ]);
  expect(out.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(out.filter((r) => r.status === 'rejected')).toHaveLength(1);
  expect(checkedTripFxCopyEntry((await readTripFxCopyJournal(owner)).entries[0]).phase).toBe('attempted');
});
it('allows only an unattempted request to be withdrawn locally, retaining its exact original', async () => {
  const e = await prepare(),
    done = await withdrawPreparedTripFxCopy(owner, e);
  expect(done.state).toBe('cancelled');
  expect(done.row).toEqual(e.row);
  expect(checkedTripFxCopyEntry(done).phase).toBe('withdrawn');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect((await readTripFxCopyJournal(owner)).entries).toEqual([done]);
  await expect(markTripFxCopyAttempted(owner, done, original.command.scope)).rejects.toThrow();
});
it('stores a complete SQL-produced outcome and removes only its live row atomically', async () => {
  const e = await attempted(),
    done = await preserveTripFxCopyOutcome(owner, e, record, record.scope);
  expect(checkedTripFxCopyEntry(done).outcome).toEqual(record);
  expect(done.row).toEqual(e.row);
  expect(done.row_sha256).toBe(e.row_sha256);
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect((await readTripFxCopyJournal(owner)).entries).toEqual([done]);
});
it('recovers in a successor sign-in while preserving the original sign-in and exact first proof', async () => {
  const e = await attempted(),
    next = structuredClone(record);
  next.scope.session_id = nextId;
  const done = await preserveTripFxCopyOutcome(captureWriteSession(), e, next, next.scope);
  expect(checkedTripFxCopyEntry(done).original.command.scope.session_id).toBe(original.command.scope.session_id);
  expect(checkedTripFxCopyEntry(done).outcome?.scope.session_id).toBe(nextId);
  expect(await preserveTripFxCopyOutcome(owner, done, record, record.scope)).toEqual(done);
});
it('does not infer unknown or permission to send from a denied, absent, partial or legacy result', async () => {
  const e = await attempted(),
    before = await snapshot();
  for (const raw of [
    null,
    { code: '42501', message: 'absent or denied' },
    { status: 'unknown' },
    wire.records.copy_receipt,
  ]) {
    await expect(preserveTripFxCopyOutcome(owner, e, raw, record.scope)).rejects.toThrow();
    expect(await snapshot()).toEqual(before);
  }
});
it.each(['operation', 'trip', 'family', 'user', 'person', 'session', 'origins', 'policy'] as const)(
  'refuses a mismatched complete outcome: %s',
  async (kind) => {
    const e = await attempted(),
      before = await snapshot(),
      out = structuredClone(record);
    if (kind === 'operation') out.operation_id = nextId;
    if (kind === 'trip') out.source_trip_id = nextId;
    if (kind === 'family') out.scope.family_id = nextId;
    if (kind === 'user') out.scope.user_id = nextId;
    if (kind === 'person') out.scope.person_id = nextId;
    if (kind === 'session') out.scope.session_id = nextId;
    if (kind === 'origins') out.origins = [];
    if (kind === 'policy') (out.receipt.financial as { fx_policy: string }).fx_policy = 'fresh_quote';
    await expect(preserveTripFxCopyOutcome(owner, e, out, record.scope)).rejects.toThrow();
    expect(await snapshot()).toEqual(before);
  }
);
it('does not complete a prepared or withdrawn request from an unsolicited result', async () => {
  const e = await prepare();
  await expect(preserveTripFxCopyOutcome(owner, e, record, record.scope)).rejects.toThrow();
  const done = await withdrawPreparedTripFxCopy(owner, e);
  await expect(preserveTripFxCopyOutcome(owner, done, record, record.scope)).rejects.toThrow();
});
it('does not rewrite a terminal receipt or historical origin under a later inspection', async () => {
  const e = await attempted(),
    done = await preserveTripFxCopyOutcome(owner, e, record, record.scope),
    before = await snapshot(),
    out = structuredClone(record);
  out.receipt.reminder_days++;
  await expect(preserveTripFxCopyOutcome(owner, done, out, record.scope)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
});
it.each(['title', 'operation', 'source', 'scope', 'extra'] as const)(
  'rejects malformed original %s before local retention',
  async (kind) => {
    const p = structuredClone(original) as any;
    if (kind === 'title') p.command.title = ' ';
    if (kind === 'operation') p.command.operation_id = 'invalid';
    if (kind === 'source') p.source_url = 'https://user:password@example.invalid/';
    if (kind === 'scope') p.command.scope.family_id = 'invalid';
    if (kind === 'extra') p.command.extra = true;
    await expect(retainTripFxCopy(owner, p, native)).rejects.toThrow();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
    expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
  }
);
it.each(['source', 'family_id', 'person_id', 'user_id', 'native'] as const)(
  'refuses foreign ownership: %s',
  async (kind) => {
    const p = structuredClone(original);
    if (kind === 'source') p.source_url = 'https://other.example.invalid';
    else if (kind !== 'native') p.command.scope[kind] = nextId;
    expect(() => assertTripFxCopyOwner(owner, p, kind === 'native' ? 0 : native)).toThrow();
  }
);
it('refuses a successor sign-in to arm an old prepared request', async () => {
  const e = await prepare(),
    before = await snapshot();
  await expect(markTripFxCopyAttempted(owner, e, { ...original.command.scope, session_id: nextId })).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
});
it('refuses a second copy or changed title until the existing original is resolved', async () => {
  const e = await prepare(),
    before = await snapshot(),
    p = structuredClone(original);
  p.command.operation_id = nextId;
  await expect(retainTripFxCopy(owner, p, native)).rejects.toThrow();
  await expect(
    retainTripFxCopy(owner, { ...original, command: { ...original.command, title: 'replacement' } }, native)
  ).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
  expect((await readTripFxCopyJournal(owner)).entries).toEqual([e]);
});
it('holds preexisting trip edits and import originals instead of adding a copy', async () => {
  const row: QueuedMutation = {
    id: nextId,
    tripId: native,
    method: 'PUT',
    url: `/trips/${original.command.scope.trip_id}/places/1`,
    body: { name: 'older' },
    createdAt: 1,
    status: 'pending',
    attempts: 0,
    lastError: null,
  };
  await offlineDb.mutationQueue.put(row);
  await expect(prepare()).rejects.toThrow();
  expect(await offlineDb.mutationQueue.toArray()).toEqual([row]);
  await offlineDb.mutationQueue.delete(nextId);
  await offlineDb.importFiles.put({ jobId: 'held', fileName: 'original', createdAt: 1, blob: new Blob(['old']) });
  await expect(prepare()).rejects.toThrow();
  expect(await offlineDb.importFiles.count()).toBe(1);
});
it('rejects cross-domain reuse and future preservation metadata without changing it', async () => {
  const m = originalCommandMetadata(undefined, 'expense_fx_commands', [
    {
      id: original.command.operation_id,
      row: { id: original.command.operation_id, body: {} } as QueuedMutation,
      row_sha256: 'a'.repeat(64),
      state: 'committed',
      proof: { saved: true },
    },
  ]);
  await offlineDb.syncMeta.put(m);
  await expect(prepare()).rejects.toThrow();
  expect(await offlineDb.syncMeta.get(KEY)).toEqual(m);
  m.familyBookingCreationArchive = { format: 'family.original-command-archive.v999' };
  await offlineDb.syncMeta.put(m);
  await expect(prepare()).rejects.toThrow();
  expect(await offlineDb.syncMeta.get(KEY)).toEqual(m);
});
it.each(['row', 'hash', 'proof', 'missing-live', 'terminal-live', 'signed-zero'] as const)(
  'keeps a corrupt journal unchanged: %s',
  async (kind) => {
    let e = await attempted();
    if (kind === 'terminal-live') e = await preserveTripFxCopyOutcome(owner, e, record, record.scope);
    const m = await offlineDb.syncMeta.get(KEY),
      d = originalCommandDomains(m)!;
    const broken = d.trip_fx_copies[0];
    if (kind === 'row') broken.row.createdAt++;
    if (kind === 'signed-zero') {
      broken.row.createdAt = -0;
      broken.row_sha256 = await packingDependencyHash(broken.row, true);
      await offlineDb.mutationQueue.update(e.id, { createdAt: 0 });
    }
    if (kind === 'hash') broken.row_sha256 = '0'.repeat(64);
    if (kind === 'proof') broken.proof = { format: 'foreign' };
    if (kind === 'missing-live') await offlineDb.mutationQueue.delete(e.id);
    if (kind === 'terminal-live') await offlineDb.mutationQueue.put(e.row);
    if (kind === 'row' || kind === 'hash' || kind === 'signed-zero')
      await offlineDb.syncMeta.put(originalCommandMetadata(m, 'trip_fx_copies', [broken]));
    if (kind === 'proof') {
      (m!.familyBookingCreationArchive as any).trip_fx_copies = [broken];
      await offlineDb.syncMeta.put(m!);
    }
    const before = await snapshot();
    await expect(readTripFxCopyJournal(owner)).rejects.toThrow();
    expect(await snapshot()).toEqual(before);
  }
);
it('rolls back both retention and completion if the metadata write fails', async () => {
  const table = owner.db.syncMeta,
    put = vi.spyOn(table, 'put').mockRejectedValueOnce(Error('disk write failed'));
  await expect(prepare()).rejects.toThrow();
  put.mockRestore();
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  expect(await offlineDb.syncMeta.get(KEY)).toBeUndefined();
  const e = await attempted(),
    before = await snapshot();
  const fail = vi.spyOn(table, 'put').mockRejectedValueOnce(Error('disk write failed'));
  await expect(preserveTripFxCopyOutcome(owner, e, record, record.scope)).rejects.toThrow();
  fail.mockRestore();
  expect(await snapshot()).toEqual(before);
});
it('preserves the pending original on stale owner or read-only refusal', async () => {
  const e = await prepare(),
    before = await snapshot();
  invalidateOfflineSession();
  await expect(markTripFxCopyAttempted(owner, e, original.command.scope)).rejects.toThrow();
  owner = captureWriteSession();
  const release = installReadOnlySession();
  try {
    expect(() => captureWriteSession()).toThrow();
    await expect(markTripFxCopyAttempted(owner, e, original.command.scope)).rejects.toThrow();
  } finally {
    release();
  }
  expect(await snapshot()).toEqual(before);
});
it.each(['prepared', 'attempted'] as const)('generic flush never replays a %s copy', async (phase) => {
  const e = phase === 'prepared' ? await prepare() : await attempted(),
    before = await snapshot();
  await mutationQueue.flush();
  expect(await snapshot()).toEqual(before);
  expect(await offlineDb.mutationQueue.get(e.id)).toEqual(e.row);
});
it('exports the exact original and complete outcome after the queue has become empty', async () => {
  const e = await attempted(),
    done = await preserveTripFxCopyOutcome(owner, e, record, record.scope),
    prepared = await prepareOriginalWorkExport();
  try {
    const file = JSON.parse(await prepared.blob.text()),
      payload = JSON.parse(file.payload),
      g = payload.graph;
    const nodes = g.nodes.map((n: any) => (n.kind === 'array' ? new Array(n.length) : {}));
    const decode = (v: any): any =>
      v[0] === 'ref' ? nodes[v[1]] : v[0] === 'undefined' ? undefined : v[0] === 'null' ? null : v[1];
    g.nodes.forEach((n: any, i: number) =>
      n.entries.forEach(([k, v]: any) => {
        nodes[i][k] = decode(v);
      })
    );
    const data = decode(g.root);
    expect(data.queue).toEqual([]);
    expect(data.booking_creation_terminal_originals).toEqual(await offlineDb.syncMeta.get(KEY));
    expect(dependencyIdentity(data.booking_creation_terminal_originals, true)).toBe(
      dependencyIdentity(await offlineDb.syncMeta.get(KEY), true)
    );
    expect(JSON.stringify(data)).toContain(original.command.title);
    expect(JSON.stringify(data)).toContain(record.origins[0].source_expense_id);
    expect(checkedTripFxCopyEntry(done).phase).toBe('committed');
  } finally {
    prepared.dispose();
  }
});

it.each(['pending', 'syncing'] as const)(
  'holds an orphaned %s copy without a readable journal, without reclaiming or sending it',
  async (status) => {
    const e = await prepare();
    await offlineDb.syncMeta.delete(KEY);
    await offlineDb.mutationQueue.update(e.id, { status, ...(status === 'syncing' ? { syncingSince: 1 } : {}) });
    const before = await snapshot();
    await mutationQueue.flush();
    expect(await snapshot()).toEqual(before);
  }
);

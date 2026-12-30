import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import {
  clearAll,
  clearTripData,
  deleteCurrentUserDb,
  detachOfflineDatabase,
  offlineDb,
  reopenForUser,
} from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY as KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureWriteSession } from '../../sync/writeSession';
import {
  checkedTripSharingEntry,
  markTripSharingAttempted,
  markTripSharingCancellationPending,
  preserveTripSharingOutcome,
  readTripSharingJournal,
  retainTripSharing,
  withdrawPreparedTripSharing,
} from './tripSharingJournal';
import { parseTripSharingOriginal } from './tripSharingOriginal';
let f: Awaited<ReturnType<typeof familyImportFixture>>, owner: ReturnType<typeof captureWriteSession>, native: number;
const id = (n: number) => `af343000-0000-4000-8000-${String(n).padStart(12, '0')}`;
beforeEach(async () => {
  installTestLocks();
  f = await familyImportFixture({ ...importOwner, source: 'http://127.0.0.1:58071' });
  await f.repo.session();
  native = (await f.repo.views()).ids.register('trip', importTrip);
  owner = captureWriteSession();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await f.close();
});
function original(op = id(1)) {
  return parseTripSharingOriginal({
    format: 'family.trip-sharing-original.v1',
    source_url: 'http://127.0.0.1:58071',
    command: {
      format: 'family.trip-invitation-command.v1',
      operation_id: op,
      scope: {
        version: 1,
        layer: 'published',
        trip_id: importTrip,
        family_id: importOwner.family_id,
        user_id: importOwner.user_id,
        person_id: importOwner.person_id,
        session_id: id(2),
      },
      link_id: id(3),
      token_sha256: 'a'.repeat(64),
      expected_revision: 4,
      subject_sha256: 'b'.repeat(64),
    },
  });
}
function outcome(
  e: Awaited<ReturnType<typeof retainTripSharing>>,
  status: 'unknown' | 'committed' | 'cancelled',
  session = id(2)
) {
  const c = checkedTripSharingEntry(e).original.command;
  return {
    format: 'family.trip-invitation-outcome.v1',
    operation_id: e.id,
    current_scope: { ...c.scope, session_id: session },
    status,
    acknowledgement:
      status === 'unknown'
        ? null
        : {
            format: 'family.trip-invitation-ack.v1',
            operation_id: e.id,
            trip_id: c.scope.trip_id,
            person_id: c.scope.person_id,
            link_id: id(3),
            original_session_id: id(2),
            status,
            changed: status === 'committed' ? true : null,
            roster_id: status === 'committed' ? id(4) : null,
            revision_before: 4,
            revision_after: status === 'committed' ? 5 : null,
            read_current_required: true,
          },
  };
}
it('persists exact original, hold and archive30 atomically without a bearer token', async () => {
  const p = original(),
    e = await retainTripSharing(owner, p, native);
  expect(checkedTripSharingEntry(e).phase).toBe('prepared');
  expect(await offlineDb.mutationQueue.get(e.id)).toEqual(e.row);
  expect(originalCommandDomains(await offlineDb.syncMeta.get(KEY))?.trip_sharing).toEqual([e]);
  expect(JSON.stringify(e)).not.toContain('ti1_');
  expect(await retainTripSharing(owner, p, native)).toEqual(e);
});
it('refuses changed originals and conflicting operation reuse without deleting work', async () => {
  const p = original(),
    e = await retainTripSharing(owner, p, native);
  const bad = structuredClone(p);
  Object.assign(bad.command, { subject_sha256: 'c'.repeat(64) });
  await expect(retainTripSharing(owner, bad, native)).rejects.toThrow();
  expect((await readTripSharingJournal(owner)).entries).toEqual([e]);
});
it('distinguishes withdrawal, durable attempt, cancellation pending and unknown observations', async () => {
  let e = await retainTripSharing(owner, original(), native);
  e = await markTripSharingAttempted(owner, e, original().command.scope);
  expect(checkedTripSharingEntry(e).phase).toBe('attempted');
  await expect(withdrawPreparedTripSharing(owner, e)).rejects.toThrow();
  e = await markTripSharingCancellationPending(owner, e);
  expect(checkedTripSharingEntry(e).phase).toBe('cancellation_pending');
  expect(await preserveTripSharingOutcome(owner, e, outcome(e, 'unknown'), original().command.scope)).toEqual(e);
  const done = await preserveTripSharingOutcome(owner, e, outcome(e, 'cancelled'), original().command.scope);
  expect(done.state).toBe('cancelled');
  expect(await offlineDb.mutationQueue.get(e.id)).toBeUndefined();
  expect((await readTripSharingJournal(owner)).entries).toEqual([done]);
});
it('supports prepared local withdrawal without inventing a server cancellation', async () => {
  const e = await retainTripSharing(owner, original(), native),
    done = await withdrawPreparedTripSharing(owner, e);
  expect(checkedTripSharingEntry(done).phase).toBe('withdrawn');
  expect(await offlineDb.mutationQueue.count()).toBe(0);
  await expect(
    preserveTripSharingOutcome(owner, done, outcome(e, 'cancelled'), original().command.scope)
  ).rejects.toThrow();
});
it('retains original bytes and old session across database close/reopen and successor recovery', async () => {
  let e = await retainTripSharing(owner, original(), native);
  e = await markTripSharingAttempted(owner, e, original().command.scope);
  const nativeUser = offlineDb.name;
  detachOfflineDatabase();
  await reopenForUser(importOwner.native_user);
  owner = captureWriteSession();
  expect(offlineDb.name).toBe(nativeUser);
  const cold = (await readTripSharingJournal(owner)).entries[0];
  expect(cold).toEqual(e);
  const next = { ...original().command.scope, session_id: id(99) };
  await expect(markTripSharingAttempted(owner, cold, next)).rejects.toThrow();
  const done = await preserveTripSharingOutcome(owner, cold, outcome(cold, 'committed', id(99)), next);
  expect(checkedTripSharingEntry(done).original.command.scope.session_id).toBe(id(2));
});
it('refuses terminal conflicts and forged proofs while preserving current originals', async () => {
  let e = await retainTripSharing(owner, original(), native);
  e = await markTripSharingAttempted(owner, e, original().command.scope);
  const done = await preserveTripSharingOutcome(owner, e, outcome(e, 'committed'), original().command.scope);
  await expect(
    preserveTripSharingOutcome(owner, done, outcome(e, 'cancelled'), original().command.scope)
  ).rejects.toThrow();
  expect((await readTripSharingJournal(owner)).entries[0]).toEqual(done);
});
it('refuses stale journal transitions and corrupted row hashes', async () => {
  const e = await retainTripSharing(owner, original(), native);
  await markTripSharingAttempted(owner, e, original().command.scope);
  await expect(markTripSharingCancellationPending(owner, e)).rejects.toThrow();
  await offlineDb.mutationQueue.update(e.id, { attempts: 99 });
  await expect(readTripSharingJournal(owner)).rejects.toThrow();
  expect(await offlineDb.mutationQueue.count()).toBe(1);
});
it('pending sharing blocks ordinary deletion and is included in original-work export', async () => {
  const e = await retainTripSharing(owner, original(), native);
  await clearTripData(native);
  await expect(clearAll()).rejects.toThrow();
  await deleteCurrentUserDb();
  await reopenForUser(importOwner.native_user);
  owner = captureWriteSession();
  const packet = await prepareOriginalWorkExport();
  expect(await packet.blob.text()).toContain(e.id);
  packet.dispose();
  expect((await readTripSharingJournal(owner)).entries[0]).toEqual(e);
});
it.each(['raw-secret', 'query-source', 'foreign-family', 'foreign-person', 'extra'])(
  'refuses %s original ownership or envelope',
  async (kind) => {
    const p = structuredClone(original());
    if (kind === 'raw-secret') Object.assign(p, { token: 'ti1_secret' });
    if (kind === 'query-source') p.source_url += '?x=1';
    if (kind === 'foreign-family') p.command.scope.family_id = id(88);
    if (kind === 'foreign-person') p.command.scope.person_id = id(89);
    if (kind === 'extra') Object.assign(p.command, { role: 'patriarch' });
    await expect(retainTripSharing(owner, p, native)).rejects.toThrow();
    expect(await offlineDb.mutationQueue.count()).toBe(0);
  }
);

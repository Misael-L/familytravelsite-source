import {
  checkTripFileUploadAttempt,
  prepareTripFileUpload,
  type TripFileUploadAttempt,
  type TripFileUploadOwner,
} from '@family/backend/supabase/tripFileUploadAttempt';
import type { FamilyFileUploadRow } from '../../db/familyFileUploadRows';
import { offlineSourceOwner } from '../../db/offlineDb';
import { captureReadSession } from '../../sync/readSession';
import { captureWriteSession } from '../../sync/writeSession';
import { parseExpenseUploadSelectionRow } from './expenseUploadSelectionContract';
import { hasPendingExpenseUploadSelection, withdrawnExpenseUploadIds } from './expenseUploadSelectionState';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import {
  FILE_UPLOAD_MAX_ORIGINALS,
  FILE_UPLOAD_MAX_RETAINED_BYTES,
  checkedUploadRow,
  descriptor,
  originalKey,
} from './tripFileUploadRowContract';

export { FILE_UPLOAD_MAX_ORIGINALS, FILE_UPLOAD_MAX_RETAINED_BYTES } from './tripFileUploadRowContract';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const fail = (message = 'The retained upload is unsupported or changed. Its original was preserved.'): never => {
  throw new FamilyApiError(409, 'file_upload_recovery', message);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** No replay, deletion or remote write. Blob checks occur outside short IDB transactions. */
export async function openTripFileUploadStore(repo: FamilyFrontendRepository, tripId: string) {
  const local = captureReadSession(),
    context = repo.captureContext(tripId, { revision: false });
  const check = () => {
    local.assertCurrent();
    context.assertCurrent();
  };
  const session = await context.perform(() => repo.session());
  check();
  const sourceOwner = offlineSourceOwner();
  if (
    !sourceOwner ||
    !uuid.test(tripId) ||
    sourceOwner.user_id !== session.userId ||
    sourceOwner.family_id !== session.familyId ||
    sourceOwner.person_id !== session.personId
  )
    fail('Open the verified source, Family and Trip before retaining an upload.');
  const owner: TripFileUploadOwner = Object.freeze({
    source: sourceOwner.source,
    userId: sourceOwner.user_id,
    familyId: sourceOwner.family_id,
    personId: sourceOwner.person_id,
    tripId,
  });
  const db = local.db,
    table = db.familyFileUploads;
  const write = () => {
    check();
    captureWriteSession().assertCurrent();
  };
  const checked = (row: FamilyFileUploadRow) => checkedUploadRow(row, sourceOwner, owner);
  const read = async (id: string) => {
    check();
    const row = checked(await table.get(id));
    check();
    if (row.tripId !== tripId) fail();
    await checkTripFileUploadAttempt(owner, row.original);
    if ((await originalKey(row.original)) !== row.originalKey) fail();
    check();
    return row;
  };
  const inactive = () => withdrawnExpenseUploadIds(db, tripId, repo.knownViews()?.ids.register('trip', tripId) ?? 0);
  const active = async (id: string) => {
    check();
    if ((await inactive()).has(id)) fail('This receipt selection was cancelled. Its originals are preserved.');
    check();
  };
  return {
    inactive,
    assertActive: active,
    assertIndependent: async (id: string) => {
      await active(id);
      const parents = (await db.familyExpenseUploads.toArray()).map(parseExpenseUploadSelectionRow);
      if (parents.some((p) => p.original.uploads.some((ref) => ref.id === id)))
        fail('Recover the whole expense receipt selection. Its originals are preserved.');
    },
    owner,
    check,
    read,
    prepare: async (file: File) => {
      write();
      const original = await prepareTripFileUpload(owner, file);
      check();
      return original;
    },
    /** Prepare metadata only. The compound selection store commits this row and
     * its parent together before any result is available for a network send. */
    prepareRow: async (requestId: string, value: TripFileUploadAttempt): Promise<FamilyFileUploadRow> => {
      write();
      if (!uuid.test(requestId)) fail();
      const original = await checkTripFileUploadAttempt(owner, value),
        key = await originalKey(original);
      write();
      return {
        format: 'family.retained-trip-file.v1',
        id: original.id,
        requestId,
        owner: sourceOwner,
        tripId,
        createdAt: Date.now(),
        original,
        originalKey: key,
        state: 'retained',
        result: null,
      };
    },
    assertBatchAdmission: (
      rows: FamilyFileUploadRow[],
      added: FamilyFileUploadRow[],
      inactiveIds: ReadonlySet<string> = new Set()
    ) => {
      write();
      for (const row of [...rows, ...added]) checked(row);
      if (!added.length || added.some((r) => r.tripId !== tripId || r.state !== 'retained')) fail();
      if (rows.some((row) => row.tripId === tripId && row.state !== 'confirmed' && !inactiveIds.has(row.id)))
        fail('Resolve the retained upload before starting another selection for this Trip.');
      const all = [...rows, ...added];
      if (new Set(all.map((r) => r.id)).size !== all.length || new Set(all.map((r) => r.requestId)).size !== all.length)
        fail();
      if (
        all.length > FILE_UPLOAD_MAX_ORIGINALS ||
        all.reduce((sum, r) => sum + r.original.sizeBytes, 0) > FILE_UPLOAD_MAX_RETAINED_BYTES
      )
        fail('Retained uploads have reached this device’s bound. Nothing was uploaded or removed.');
    },
    assertSettled: async () => {
      check();
      if (await hasPendingExpenseUploadSelection(db, tripId, repo.knownViews()?.ids.register('trip', tripId) ?? 0))
        throw new FamilyApiError(
          409,
          'expense_upload_pending',
          'Resolve the retained expense receipt selection first.'
        );
      const inactiveIds = await inactive(),
        rows = await table.toArray();
      for (const row of rows) {
        checked(row);
        if (row.tripId === tripId && row.state !== 'confirmed' && !inactiveIds.has(row.id))
          throw new FamilyApiError(
            409,
            'file_upload_pending',
            'Resolve the retained upload before editing file metadata.'
          );
      }
      check();
    },
    list: async () => {
      check();
      const ids = await table.where('tripId').equals(tripId).primaryKeys();
      const rows: FamilyFileUploadRow[] = [];
      for (const id of ids) rows.push(await read(id));
      check();
      return rows.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    },
    retain: async (requestId: string, value: TripFileUploadAttempt) => {
      write();
      if (!uuid.test(requestId)) fail();
      const original = await checkTripFileUploadAttempt(owner, value),
        key = await originalKey(original);
      write();
      const result = await db.transaction(
        'rw',
        [table, db.familyExpenseUploads, db.familyExpenseUploadWithdrawals, db.mutationQueue, db.syncMeta],
        async () => {
          write();
          const inactiveIds = await inactive(),
            rows = await table.toArray();
          for (const row of rows) checked(row); // Unknown generations forbid admission, never cleanup.
          const previous = rows.find((row) => row.requestId === requestId);
          if (previous) {
            if (inactiveIds.has(previous.id)) fail();
            if (
              previous.tripId !== tripId ||
              previous.originalKey !== key ||
              descriptor(previous.original) !== descriptor(original)
            )
              fail();
            return previous.id;
          }
          if (rows.some((row) => row.tripId === tripId && row.state !== 'confirmed' && !inactiveIds.has(row.id)))
            fail('Resolve the retained upload before starting another file for this Trip.');
          if (
            rows.length >= FILE_UPLOAD_MAX_ORIGINALS ||
            rows.reduce((sum, row) => sum + row.original.blob.size, original.blob.size) > FILE_UPLOAD_MAX_RETAINED_BYTES
          )
            fail('Retained uploads have reached this device’s bound. Nothing was uploaded or removed.');
          await table.add({
            format: 'family.retained-trip-file.v1',
            id: original.id,
            requestId,
            owner: sourceOwner,
            tripId,
            createdAt: Date.now(),
            original,
            originalKey: key,
            state: 'retained',
            result: null,
          });
          write();
          return original.id;
        }
      );
      return read(result); // Durable read-back and byte hash before any caller may send it.
    },
    ...outcomeMethods({ db, table, read, write, checked, active }),
  };
}
type OutcomeContext = {
  db: ReturnType<typeof captureReadSession>['db'];
  table: ReturnType<typeof captureReadSession>['db']['familyFileUploads'];
  read: (id: string) => Promise<FamilyFileUploadRow>;
  write: () => void;
  checked: (row: FamilyFileUploadRow) => FamilyFileUploadRow;
  active: (id: string) => Promise<void>;
};
function outcomeMethods({ db, table, read, write, checked, active }: OutcomeContext) {
  return {
    registered: async (id: string, key: string, result: NonNullable<FamilyFileUploadRow['result']>) => {
      write();
      await active(id);
      const before = await read(id);
      if (
        before.originalKey !== key ||
        !result ||
        Object.keys(result).length !== 2 ||
        !uuid.test(result.fileId) ||
        result.storagePath !== before.original.storagePath
      )
        fail();
      const captured = { fileId: result.fileId, storagePath: result.storagePath };
      write();
      await db.transaction(
        'rw',
        [table, db.familyExpenseUploads, db.familyExpenseUploadWithdrawals, db.mutationQueue, db.syncMeta],
        async () => {
          write();
          await active(id);
          const current = checked(await table.get(id));
          if (!same(current, before)) fail();
          if (current.state !== 'retained') {
            if (!same(current.result, captured)) fail();
            return;
          }
          await table.put({ ...current, state: 'registered', result: captured });
          write();
        }
      );
      return read(id);
    },
    confirmed: async (id: string, key: string) => {
      write();
      await active(id);
      const before = await read(id);
      if (before.originalKey !== key || before.state === 'retained') fail();
      write();
      await db.transaction(
        'rw',
        [table, db.familyExpenseUploads, db.familyExpenseUploadWithdrawals, db.mutationQueue, db.syncMeta],
        async () => {
          write();
          await active(id);
          const current = checked(await table.get(id));
          if (current.state === 'confirmed' && same({ ...current, state: before.state }, before)) return;
          if (!same(current, before)) fail();
          if (current.state === 'confirmed') return;
          await table.put({ ...current, state: 'confirmed' });
          write();
        }
      );
      return read(id);
    },
  };
}
export type TripFileUploadStore = Awaited<ReturnType<typeof openTripFileUploadStore>>;

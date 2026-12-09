import { expenseId, expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import type { ExpenseUploadWithdrawalRow } from '../../db/expenseUploadWithdrawalRows';
import { offlineSourceOwner } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { acquireLocalOriginalLock } from '../../sync/queueLock';
import { captureReadSession } from '../../sync/readSession';
import { captureWriteSession } from '../../sync/writeSession';
import { creationAffects } from './creationIntentQueue';
import { expenseBundleFailure } from './expenseBundleOriginal';
import {
  expenseUploadMetadata,
  parseExpenseUploadSelectionRow,
  requireValue,
  type ExpenseUploadBinding,
} from './expenseUploadSelectionContract';
import { expenseUploadSelectionState, selectionOwner } from './expenseUploadSelectionState';
import { bindExpenseUploadWithdrawal } from './expenseUploadWithdrawalContract';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { packingDependencyHash } from './packingBagDependencyContract';
import type { FamilyFrontendRepository } from './repository';
import { checkedUploadBytes } from './tripFileUploadRowContract';

/** Own-device inspection and withdrawal only. No Auth, Storage, RPC, financial
 * request, upload confirmation or deletion. A financial original takes precedence. */
export function openExpenseUploadDraftSession(
  repo: FamilyFrontendRepository,
  trip: string,
  environment: { source: () => string; current: () => boolean }
) {
  const local = captureReadSession(),
    db = local.db,
    owner = offlineSourceOwner();
  const context = repo.captureContext(trip, { revision: false });
  const ids = repo.knownViews()?.ids,
    native = ids?.register('trip', trip),
    source = environment.source();
  const check = () => {
    local.assertCurrent();
    context.assertCurrent();
    requireValue(
      environment.current() &&
        owner &&
        source === owner.source &&
        environment.source() === source &&
        expenseIdentity(offlineSourceOwner()) === expenseIdentity(owner) &&
        repo.knownViews()?.ids === ids &&
        native !== undefined
    );
  };
  const write = () => {
    check();
    captureWriteSession().assertCurrent();
  };
  check();
  expenseId(trip);
  requireValue(native !== undefined && owner);
  const captured = { db, owner, trip, native, check };
  const read = (id: string) => readDraft(captured, id);
  const exact = (selection: ExpenseUploadBinding) => exactDraft(captured, selection);
  const tables = [
    db.familyExpenseUploads,
    db.familyExpenseUploadWithdrawals,
    db.familyFileUploads,
    db.syncMeta,
    db.mutationQueue,
    db.importFiles,
  ];
  return {
    read,
    async inspect(): Promise<ExpenseUploadBinding | null> {
      check();
      const state = await expenseUploadSelectionState(db, trip, native);
      check();
      if (state.pending.length !== 1) return null;
      const selection = await read(state.pending[0].id);
      // Financial evidence is handled by financial recovery, never a draft action.
      const queue = await db.mutationQueue.toArray(),
        domains = originalCommandDomains(await db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
      requireValue(domains);
      check();
      if (
        queue.some((r) => r.id === selection.row.id) ||
        Object.values(domains)
          .flat()
          .some((e) => e.id === selection.row.id)
      )
        return null;
      await db.transaction('r', tables, () => exact(selection));
      check();
      return selection;
    },
    async withdraw(id: string): Promise<ExpenseUploadWithdrawalRow> {
      write();
      expenseId(id);
      const lockOwner = {
        ...local,
        assertCurrent: write,
        current: () => {
          try {
            write();
            return true;
          } catch {
            return false;
          }
        },
      };
      const release = await acquireLocalOriginalLock(lockOwner);
      if (!release) throw expenseBundleFailure();
      try {
        write();
        const selection = await read(id);
        const decision = await db.transaction('rw', tables, async () => {
          write();
          await exact(selection);
          write();
          const previous = await db.familyExpenseUploadWithdrawals.get(id);
          if (previous) return bindExpenseUploadWithdrawal(previous, selection.row);
          const row: ExpenseUploadWithdrawalRow = {
            format: 'family.expense-upload-withdrawal.v1',
            id,
            tripId: trip,
            owner: selection.row.owner,
            selectionKey: selection.row.originalKey,
            createdAt: Date.now(),
          };
          await db.familyExpenseUploadWithdrawals.add(row);
          write();
          return row;
        });
        check();
        requireValue(same(await db.familyExpenseUploadWithdrawals.get(id), decision));
        await read(id);
        check();
        return decision;
      } finally {
        release();
      }
    },
  };
}

type DraftContext = {
  db: ReturnType<typeof captureReadSession>['db'];
  owner: NonNullable<ReturnType<typeof offlineSourceOwner>>;
  trip: string;
  native: number;
  check: () => void;
};
async function readDraft({ db, owner, trip, check }: DraftContext, id: string): Promise<ExpenseUploadBinding> {
  check();
  expenseId(id);
  const row = parseExpenseUploadSelectionRow(await db.familyExpenseUploads.get(id));
  requireValue(row.tripId === trip && same(row.owner, owner));
  requireValue((await packingDependencyHash(row.original, true)) === row.originalKey);
  const files = [];
  for (const ref of row.original.uploads) {
    const file = await db.familyFileUploads.get(ref.id);
    requireValue(
      file && file.tripId === trip && file.requestId === ref.requestId && file.originalKey === ref.originalKey
    );
    await checkedUploadBytes(file, row.owner, selectionOwner({ row, files: [] }));
    check();
    files.push(file);
  }
  const registered = files.flatMap((f) => (f.result ? [f.result.fileId] : []));
  requireValue(new Set(registered).size === registered.length);
  check();
  return { row, files };
}
// Only descriptors are compared in this short transaction. Complete original
// byte hashes are checked before entering it; no original bytes are rewritten.
async function exactDraft({ db, trip, native, check }: DraftContext, selection: ExpenseUploadBinding) {
  check();
  requireValue(same(await db.familyExpenseUploads.get(selection.row.id), selection.row));
  const state = await expenseUploadSelectionState(db, trip, native);
  requireValue(!state.pending.some((p) => p.id !== selection.row.id));
  const files = await db.familyFileUploads.toArray(),
    selected = new Set(selection.files.map((f) => f.id));
  requireValue(
    !files.some(
      (f) => f.tripId === trip && !selected.has(f.id) && f.state !== 'confirmed' && !state.withdrawnUploadIds.has(f.id)
    )
  );
  for (const file of selection.files) {
    const current = files.find((f) => f.id === file.id);
    requireValue(current && same(expenseUploadMetadata(current), expenseUploadMetadata(file)));
  }
  const queue = await db.mutationQueue.toArray(),
    domains = originalCommandDomains(await db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
  requireValue(
    domains &&
      !queue.some((r) => r.id === selection.row.id || creationAffects(r, trip, native)) &&
      !Object.values(domains)
        .flat()
        .some((e) => e.id === selection.row.id || (e.state === 'pending' && creationAffects(e.row, trip, native))) &&
      (await db.importFiles.count()) === 0
  );
  check();
}

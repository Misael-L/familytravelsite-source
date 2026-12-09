import {
  parseExpenseBundleUploadPreflight,
  parseExpenseBundleUploadQuery,
  type ExpenseBundleUploadQuery,
} from '@family/backend/lib/costs/expenseBundleUploadPreflight';
import {
  expenseId,
  expenseIdentity,
  parseExactExpenseDesired,
  parseExpenseScope,
  type ExactExpenseDesired,
  type ExpenseScope,
} from '@family/backend/lib/costs/expenseContract';
import type { ExpenseFxSelection } from '@family/backend/lib/costs/expenseFxObservation';
import type { ExpenseUploadSelectionRow } from '../../db/expenseUploadSelectionRows';
import { offlineSourceOwner } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { sourceOwner } from '../../db/sourceDatabase';
import { captureReadSession } from '../../sync/readSession';
import { captureWriteSession } from '../../sync/writeSession';
import { costsUploadSourceMatches } from './completeCostsProfile';
import { creationAffects } from './creationIntentQueue';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { checkedExpenseUploadFxOpening } from './expenseUploadFxOpening';
import {
  fields,
  parseExpenseUploadSelection,
  parseExpenseUploadSelectionRow,
  requireValue,
} from './expenseUploadSelectionContract';
import { pendingExpenseUploadSelections, withdrawnExpenseUploadIds } from './expenseUploadSelectionState';
import { packingDependencyHash } from './packingBagDependencyContract';
import type { FamilyFrontendRepository } from './repository';
import { FILE_UPLOAD_MAX_ORIGINALS, openTripFileUploadStore } from './tripFileUploadStore';
export { parseExpenseUploadSelection } from './expenseUploadSelectionContract';

type Environment = {
  source: string;
  scope: ExpenseScope;
  check: () => void;
  fence: () => Promise<void>;
  preflight: (query: ExpenseBundleUploadQuery) => Promise<unknown>;
  fxContext?: (query: {
    trip_id: string;
    expense_id: string;
    desired: ExactExpenseDesired;
    selection: ExpenseFxSelection;
    file_ids: [];
  }) => Promise<unknown>;
};
type Input = {
  selection_id: string;
  query: ExpenseBundleUploadQuery;
  desired: ExactExpenseDesired;
  files: File[];
  fx_selection?: ExpenseFxSelection;
};
export const EXPENSE_UPLOAD_SELECTION_MAX = 32;
const same = (a: unknown, b: unknown) => expenseIdentity(a) === expenseIdentity(b);
/** Local preservation only. A financial command is prepared later from current
 * registered-file observations; this store has no network send or delete API. */
export async function openExpenseUploadSelectionStore(repo: FamilyFrontendRepository, env: Environment) {
  const local = captureReadSession(),
    scope = parseExpenseScope(env.scope),
    origin = env.source;
  const check = () => {
    local.assertCurrent();
    env.check();
  };
  const write = () => {
    check();
    captureWriteSession().assertCurrent();
  };
  const fence = async () => {
    check();
    await env.fence();
    check();
  };
  check();
  const owner = offlineSourceOwner(),
    uploads = await openTripFileUploadStore(repo, scope.trip_id);
  check();
  requireValue(
    owner &&
      owner.source === origin &&
      owner.user_id === scope.user_id &&
      owner.person_id === scope.person_id &&
      owner.family_id === scope.family_id
  );
  const capturedOwner = sourceOwner(owner),
    db = local.db,
    table = db.familyExpenseUploads;
  const checked = (raw: unknown): ExpenseUploadSelectionRow => {
    const row = parseExpenseUploadSelectionRow(raw);
    requireValue(same(row.owner, capturedOwner));
    return row;
  };
  const read = async (id: string) => {
    check();
    expenseId(id);
    const row = checked(await table.get(id));
    requireValue(row.tripId === scope.trip_id);
    requireValue((await packingDependencyHash(row.original, true)) === row.originalKey);
    check();
    const files = [];
    for (const ref of row.original.uploads) {
      const file = await uploads.read(ref.id);
      check();
      requireValue(file.requestId === ref.requestId && file.originalKey === ref.originalKey);
      files.push(file);
    }
    const registered = files.flatMap((f) => (f.result ? [f.result.fileId] : []));
    requireValue(new Set(registered).size === registered.length);
    check();
    return { row, files };
  };
  const preflight = async (query: ExpenseBundleUploadQuery, fx = false) => {
    await fence();
    const p = parseExpenseBundleUploadPreflight(await env.preflight(query));
    await fence();
    requireValue(
      same(p.scope, scope) &&
        p.expense_id === query.expense_id &&
        p.publication === query.publication &&
        p.targets.currency_code === query.currency_code &&
        p.targets.reservation_id === query.reservation_id &&
        Object.values(p.authority).every((v) => v === true) &&
        p.admission.uploads &&
        p.admission.commands &&
        (fx || p.admission.native_controls)
    );
    return p;
  };
  return {
    read,
    async list() {
      check();
      const rows = await table.toArray();
      rows.forEach(checked); // Future/foreign generations stay opaque and block admission.
      const result = [];
      for (const row of rows.filter((r) => r.tripId === scope.trip_id)) result.push(await read(row.id));
      check();
      return result;
    },
    retain: (raw: Input) =>
      retainSelection(
        {
          repo,
          db,
          table,
          scope,
          origin,
          capturedOwner,
          uploads,
          read,
          checked,
          write,
          fence,
          preflight,
          fxContext: env.fxContext,
        },
        raw
      ),
  };
}
type RetentionContext = {
  repo: FamilyFrontendRepository;
  db: ReturnType<typeof captureReadSession>['db'];
  table: ReturnType<typeof captureReadSession>['db']['familyExpenseUploads'];
  scope: ExpenseScope;
  origin: string;
  capturedOwner: ReturnType<typeof sourceOwner>;
  uploads: Awaited<ReturnType<typeof openTripFileUploadStore>>;
  read: (id: string) => Promise<{
    row: ExpenseUploadSelectionRow;
    files: import('../../db/familyFileUploadRows').FamilyFileUploadRow[];
  }>;
  checked: (row: unknown) => ExpenseUploadSelectionRow;
  write: () => void;
  fence: () => Promise<void>;
  preflight: (
    q: ExpenseBundleUploadQuery,
    fx?: boolean
  ) => Promise<ReturnType<typeof parseExpenseBundleUploadPreflight>>;
  fxContext: Environment['fxContext'];
};
async function retainSelection(c: RetentionContext, raw: Input) {
  const {
    repo,
    db,
    table,
    scope,
    origin,
    capturedOwner,
    uploads,
    read,
    checked,
    write: baseWrite,
    fence,
    preflight,
  } = c;
  baseWrite();
  const hasFx = Object.prototype.hasOwnProperty.call(raw ?? {}, 'fx_selection');
  fields(raw, 'selection_id query desired files' + (hasFx ? ' fx_selection' : ''));
  const fx = hasFx ? structuredClone(raw.fx_selection) : undefined;
  const write = () => {
    baseWrite();
    if (hasFx) requireValue(expenseFxRecoveryQualificationEnabled() && costsUploadSourceMatches(origin) && c.fxContext);
  };
  write();
  const id = expenseId(raw.selection_id),
    query = parseExpenseBundleUploadQuery(raw.query),
    desired = structuredClone(raw.desired),
    files = [...raw.files];
  requireValue(
    query.trip_id === scope.trip_id &&
      files.length > 0 &&
      files.length <= FILE_UPLOAD_MAX_ORIGINALS &&
      files.every((f) => f instanceof File)
  );
  const fxOpening = async (p: Awaited<ReturnType<typeof preflight>>) => {
    if (!hasFx) return;
    write();
    const readFx = c.fxContext;
    requireValue(readFx);
    const selected = checkedExpenseUploadFxOpening.selection(fx, desired, p.observation.currency_minor_unit);
    await fence();
    const value = await readFx({
      trip_id: scope.trip_id,
      expense_id: query.expense_id,
      desired: structuredClone(desired),
      selection: selected,
      file_ids: [],
    });
    await fence();
    write();
    checkedExpenseUploadFxOpening.context(value, { scope, query, desired, selection: selected, preflight: p });
  };
  const opening = await preflight(query, hasFx);
  parseExactExpenseDesired(desired, opening.observation.currency_minor_unit);
  await fxOpening(opening);
  const rows = [];
  for (const file of files) {
    write();
    const original = await uploads.prepare(file);
    write();
    rows.push(await uploads.prepareRow(crypto.randomUUID(), original));
  }
  const current = await preflight(query, hasFx);
  await fxOpening(current);
  const original = parseExpenseUploadSelection({
    format: hasFx ? 'family.expense-upload-selection.v2' : 'family.expense-upload-selection.v1',
    ...(hasFx ? { fx_selection: fx } : {}),
    selection_id: id,
    source_url: origin,
    scope,
    expense_id: query.expense_id,
    publication: query.publication,
    targets: current.targets,
    currency_minor_unit: current.observation.currency_minor_unit,
    desired,
    uploads: rows.map((r) => ({ id: r.id, requestId: r.requestId, originalKey: r.originalKey })),
  });
  const key = await packingDependencyHash(original, true),
    row: ExpenseUploadSelectionRow = {
      id,
      tripId: scope.trip_id,
      expenseId: query.expense_id,
      owner: capturedOwner,
      createdAt: Date.now(),
      original,
      originalKey: key,
    };
  write();
  await fence();
  const native = repo.knownViews()?.ids.register('trip', scope.trip_id);
  requireValue(native !== undefined);
  await db.transaction(
    'rw',
    table,
    db.familyExpenseUploadWithdrawals,
    db.familyFileUploads,
    db.mutationQueue,
    db.syncMeta,
    async () => {
      write();
      const selections = await table.toArray();
      selections.forEach(checked);
      const pending = await pendingExpenseUploadSelections(db, scope.trip_id, native);
      requireValue(
        selections.length < EXPENSE_UPLOAD_SELECTION_MAX &&
          !pending.length &&
          !selections.some((r) => r.expenseId === row.expenseId || r.id === id)
      );
      const queue = await db.mutationQueue.toArray(),
        journal = originalCommandDomains(await db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY));
      requireValue(
        journal &&
          !queue.some((r) => creationAffects(r, scope.trip_id, native)) &&
          !Object.values(journal).some((entries) =>
            entries.some((e) => e.state === 'pending' && creationAffects(e.row, scope.trip_id, native))
          )
      );
      uploads.assertBatchAdmission(
        await db.familyFileUploads.toArray(),
        rows,
        await withdrawnExpenseUploadIds(db, scope.trip_id, native)
      );
      await db.familyFileUploads.bulkAdd(rows);
      await table.add(row);
      write();
    }
  );
  await fence();
  write();
  return read(id); // Durable descriptor and every byte hash are read back before success.
}

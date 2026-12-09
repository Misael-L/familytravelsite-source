import { parseExpenseBundleContext, type ExpenseBundleOriginal } from '@family/backend/lib/costs/expenseBundle';
import { parseExpenseBundleUploadPreflight } from '@family/backend/lib/costs/expenseBundleUploadPreflight';
import { expenseBundleArchiveSnapshot, type ExpenseBundleArchiveSnapshot } from './expenseBundleArchive';
import { expenseBundleQueue, expenseBundleFailure as failure } from './expenseBundleOriginal';
import { expenseBundleRecoveryQualificationEnabled } from './expenseBundleRecovery';
import {
  ExpenseUploadHandoffEngine,
  recoverExpenseUploadHandoff,
  type ExpenseUploadHandoffControls,
  type ExpenseUploadHandoffResultOf,
} from './expenseUploadHandoffEngine';
import { assertExpenseUploadHandoffFiles as currentFiles } from './expenseUploadHandoffFiles';
import { bindExpenseUploadSelection as bind, expenseUploadFileIds as fileIds } from './expenseUploadSelectionContract';
import { openExpenseUploadSelectionStore } from './expenseUploadSelectionStore';
import { fileWorkspace } from './fileWorkspaceContract';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import type { FamilyFrontendRepository } from './repository';
type Environment = Parameters<typeof openExpenseUploadSelectionStore>[1];
type Selection = Awaited<ReturnType<Awaited<ReturnType<typeof openExpenseUploadSelectionStore>>['read']>>;
type Context = ReturnType<typeof parseExpenseBundleContext>;
type Dependencies = {
  readFiles: () => Promise<unknown>;
  observe: (query: {
    trip_id: string;
    expense_id: string;
    currency_code: string;
    reservation_id: string | null;
    file_ids: string[];
  }) => Promise<unknown>;
  prepare: (
    context: Context,
    args: {
      operation_id: string;
      publication: 'direct' | 'propose';
      desired: Selection['row']['original']['desired'];
    }
  ) => ExpenseBundleOriginal;
};

export type ExpenseUploadHandoffResult = ExpenseUploadHandoffResultOf<ExpenseBundleOriginal>;
export function recoveredExpenseUploadOriginal(
  selection: Selection,
  before: ExpenseBundleArchiveSnapshot,
  native: number
) {
  return recoverExpenseUploadHandoff<ExpenseBundleOriginal>(selection, before, native, {
    bind,
    queue: expenseBundleQueue,
  });
}
/** Legacy v1 preparation stays explicit and cannot bind an FX draft. */
export class ExpenseUploadHandoffSession extends ExpenseUploadHandoffEngine<ExpenseBundleOriginal> {
  constructor(repo: FamilyFrontendRepository, env: Environment, deps: Dependencies) {
    super(repo, env, {
      format: 'family.expense-upload-selection.v1',
      supportedFormats: ['family.expense-upload-selection.v1'],
      check: () => {
        if (!expenseBundleRecoveryQualificationEnabled()) throw failure();
      },
      snapshot: expenseBundleArchiveSnapshot,
      bind,
      queue: expenseBundleQueue,
      prepare: (selection, controls) => prepareLegacy(env, deps, selection, controls),
    });
  }
}
async function prepareLegacy(
  env: Environment,
  deps: Dependencies,
  selection: Selection,
  controls: ExpenseUploadHandoffControls
) {
  const p = selection.row.original;
  const admission = parseExpenseBundleUploadPreflight(
    await env.preflight({
      trip_id: controls.scope.trip_id,
      expense_id: p.expense_id,
      ...p.targets,
      publication: p.publication,
    })
  );
  await controls.fence();
  await controls.exact();
  if (
    !same(admission.scope, controls.scope) ||
    admission.expense_id !== p.expense_id ||
    admission.publication !== p.publication ||
    !same(admission.targets, p.targets) ||
    admission.observation.currency_minor_unit !== p.currency_minor_unit ||
    !Object.values(admission.authority).every((v) => v === true) ||
    !Object.values(admission.admission).every((v) => v === true)
  )
    throw failure();
  const workspace = fileWorkspace.parse(await deps.readFiles());
  await controls.fence();
  await controls.exact();
  const observed = parseExpenseBundleContext(
    await deps.observe({
      trip_id: controls.scope.trip_id,
      expense_id: p.expense_id,
      ...p.targets,
      file_ids: fileIds(selection),
    })
  );
  await controls.fence();
  await controls.exact();
  currentFiles(selection, workspace, observed, controls.scope);
  if (
    !observed.admission.dispatch ||
    !observed.admission.native_controls ||
    !observed.authority[p.publication === 'direct' ? 'direct' : 'propose']
  )
    throw failure();
  const original = bind(
    selection,
    deps.prepare(observed, { operation_id: selection.row.id, publication: p.publication, desired: p.desired })
  );
  if (
    !same(original.command.scope, controls.scope) ||
    !same(original.command.observation, observed.observation) ||
    !same(original.command.receipt_files, observed.receipt_files)
  )
    throw failure();
  return original;
}

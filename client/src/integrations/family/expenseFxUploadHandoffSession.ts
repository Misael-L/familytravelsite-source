import { parseExpenseBundleUploadPreflight } from '@family/backend/lib/costs/expenseBundleUploadPreflight';
import { parseExpenseFxApiAccess, type ExpenseFxApiAccess } from '@family/backend/lib/costs/expenseFxClient';
import type { ExpenseFxOriginal } from '@family/backend/lib/costs/expenseFxCommand';
import {
  parseExpenseFxContext,
  type ExpenseFxContext,
  type ExpenseFxSelection,
} from '@family/backend/lib/costs/expenseFxObservation';
import { isNativeApp } from '../../native/platform';
import { costsUploadSourceMatches } from './completeCostsProfile';
import { expenseFxArchiveSnapshot, type ExpenseFxArchiveSnapshot } from './expenseFxArchive';
import { expenseFxFailure, expenseFxQueue } from './expenseFxOriginal';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import {
  ExpenseUploadHandoffEngine,
  recoverExpenseUploadHandoff,
  type ExpenseUploadHandoffControls,
} from './expenseUploadHandoffEngine';
import { assertExpenseUploadHandoffFiles } from './expenseUploadHandoffFiles';
import {
  bindExpenseFxUploadSelection as bind,
  expenseUploadFileIds,
  type ExpenseUploadBinding,
} from './expenseUploadSelectionContract';
import { openExpenseUploadSelectionStore } from './expenseUploadSelectionStore';
import { fileWorkspace } from './fileWorkspaceContract';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import type { FamilyFrontendRepository } from './repository';
type Environment = Parameters<typeof openExpenseUploadSelectionStore>[1];
type Access = ExpenseFxApiAccess<ExpenseFxContext>;
type Dependencies = {
  readFiles: () => Promise<unknown>;
  observe: (q: {
    trip_id: string;
    expense_id: string;
    desired: ExpenseFxContext['desired'];
    selection: ExpenseFxSelection;
    file_ids: string[];
  }) => Promise<Access>;
  prepare: (access: Access, args: { operation_id: string; publication: 'direct' | 'propose' }) => ExpenseFxOriginal;
  beforeRetain?: () => Promise<void>;
};
export function recoveredExpenseFxUploadOriginal(
  selection: ExpenseUploadBinding,
  before: ExpenseFxArchiveSnapshot,
  native: number
) {
  return recoverExpenseUploadHandoff<ExpenseFxOriginal>(selection, before, native, { bind, queue: expenseFxQueue });
}
/** Preparation retains one FX original. It never sends, confirms files, publishes
 * a Trip, cleans up media or converts a predecessor into a new financial save. */
export class ExpenseFxUploadHandoffSession extends ExpenseUploadHandoffEngine<ExpenseFxOriginal> {
  constructor(repo: FamilyFrontendRepository, env: Environment, deps: Dependencies) {
    super(repo, env, {
      format: 'family.expense-upload-selection.v2',
      supportedFormats: ['family.expense-upload-selection.v1', 'family.expense-upload-selection.v2'],
      check: () => {
        if (!expenseFxRecoveryQualificationEnabled() || isNativeApp() || !costsUploadSourceMatches(env.source))
          throw expenseFxFailure();
      },
      snapshot: expenseFxArchiveSnapshot,
      bind,
      queue: expenseFxQueue,
      prepare: (selection, controls) => prepareFx(env, deps, selection, controls),
    });
  }
}
async function prepareFx(
  env: Environment,
  deps: Dependencies,
  selection: ExpenseUploadBinding,
  controls: ExpenseUploadHandoffControls
) {
  const p = selection.row.original;
  if (p.format !== 'family.expense-upload-selection.v2') throw expenseFxFailure();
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
    !admission.admission.uploads ||
    !admission.admission.commands
  )
    throw expenseFxFailure();
  const files = fileWorkspace.parse(await deps.readFiles());
  await controls.fence();
  await controls.exact();
  const access = await deps.observe({
    trip_id: controls.scope.trip_id,
    expense_id: p.expense_id,
    desired: structuredClone(p.desired),
    selection: p.fx_selection,
    file_ids: expenseUploadFileIds(selection),
  });
  const checked = parseExpenseFxApiAccess(access, parseExpenseFxContext),
    current = checked.payload;
  await controls.fence();
  await controls.exact();
  if (
    !checked.admission.commands ||
    !current.money.authority[p.publication === 'direct' ? 'direct' : 'propose'] ||
    current.money.state !== null ||
    current.fx_state !== null ||
    current.money.expense_id !== p.expense_id ||
    !same(current.money.scope, controls.scope) ||
    !same(current.money.targets, p.targets) ||
    !same(current.money.observation, admission.observation) ||
    !same(current.desired, p.desired) ||
    !same(current.selection, p.fx_selection)
  )
    throw expenseFxFailure();
  assertExpenseUploadHandoffFiles(
    selection,
    files,
    { scope: current.money.scope, observation: current.money.observation, receipt_files: current.receipt_files },
    controls.scope
  );
  await deps.beforeRetain?.();
  await controls.fence();
  await controls.exact();
  if (!same(access, checked)) throw expenseFxFailure();
  const original = bind(
    selection,
    deps.prepare(access, { operation_id: selection.row.id, publication: p.publication })
  );
  if (
    !same(access, checked) ||
    !same(original.command.scope, controls.scope) ||
    !same(original.command.context, current)
  )
    throw expenseFxFailure();
  return original;
}

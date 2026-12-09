import type { createAuthenticatedExpenseFxWorkspace } from './authenticatedExpenseFxWorkspace';
import { costsExpenseEditingQualified } from './costsExpenseEditingQualification';
import {
  assertExpenseEditObservation,
  checkedExpenseEditBaseline,
  snapshotExpenseEditInput,
  type ExpenseEditBaseline,
} from './existingExpenseForm';
import { expenseCommandFailure } from './expenseCommandOriginal';
import { expenseFxFailure } from './expenseFxOriginal';
import {
  sameSelectedFxExpenseFormInput,
  type SelectedFxExpenseFormInput,
  type SelectedFxExpenseFormResult,
} from './selectedFxExpenseFormSession';
type Workspace = Awaited<ReturnType<typeof createAuthenticatedExpenseFxWorkspace>>;
type Controls = {
  trip: string;
  ready: () => unknown;
  check: () => void;
  submit: <T extends { status: string }>(work: () => Promise<T>) => Promise<T>;
};
/** One existing expense, one fresh matching observation, one retained immutable attempt. */
export function createSelectedFxExpenseEditSession(workspace: Workspace, controls: Controls, raw: ExpenseEditBaseline) {
  const baseline = checkedExpenseEditBaseline(raw),
    operation = crypto.randomUUID();
  const check = () => {
    controls.check();
    if (!costsExpenseEditingQualified() || baseline.snapshot.scope.trip_id !== controls.trip) throw expenseFxFailure();
  };
  check();
  controls.ready();
  let original: SelectedFxExpenseFormInput | undefined, promise: Promise<SelectedFxExpenseFormResult> | undefined;
  let state: 'idle' | 'sending' | 'held' | 'complete' = 'idle';
  const run = async (input: SelectedFxExpenseFormInput) => {
    try {
      const result = await controls.submit(async () => {
        check();
        const access = await workspace.observe({
          expense_id: input.expense_id,
          desired: input.desired,
          selection: input.selection,
          file_ids: input.file_ids,
        });
        check();
        assertExpenseEditObservation(access.payload, baseline);
        const command = workspace.prepare(access, { operation_id: operation, publication: input.publication });
        return workspace.command(command, 'submit');
      });
      check();
      state = result.status === 'committed' || result.status === 'proposed' ? 'complete' : 'held';
      return result;
    } catch (error) {
      state = 'held';
      throw error;
    }
  };
  return {
    state: () => state,
    submit(raw: SelectedFxExpenseFormInput) {
      try {
        check();
        const input = snapshotExpenseEditInput(raw, baseline);
        if (original) {
          if (!sameSelectedFxExpenseFormInput(input, original) || promise === undefined)
            throw expenseCommandFailure('The original edit is held. Check it through Trip recovery.');
          return promise;
        }
        original = input;
        state = 'sending';
        promise = Promise.resolve().then(() => run(input));
        return promise;
      } catch (error) {
        return Promise.reject(error);
      }
    },
  };
}

import type { ExpenseEditBaseline } from './existingExpenseForm';
import { snapshotExpenseEditInput } from './existingExpenseForm';
import { expenseFxFailure } from './expenseFxOriginal';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import type { PlannerExpenseWorkspace } from './plannerExpenseWorkspacePort';
import {
  sameSelectedFxExpenseFormInput,
  snapshotSelectedFxExpenseFormInput,
  type SelectedFxExpenseFormInput,
} from './selectedFxExpenseFormSession';
import { useSelectedExpenseFormAttempt } from './useSelectedNewExpenseForm';
const fx = {
  snapshot: snapshotSelectedFxExpenseFormInput,
  same: sameSelectedFxExpenseFormInput,
  submit(session: PlannerExpenseWorkspace, input: SelectedFxExpenseFormInput) {
    if (!session.fx) throw expenseFxFailure();
    return session.fx.newForm().submit(input);
  },
};
export function useSelectedFxExpenseForm(tripId: number | string, onSaved: (status: 'committed' | 'proposed') => void) {
  const attempt = useSelectedExpenseFormAttempt(tripId, onSaved, fx);
  return { ...attempt, available: attempt.available && expenseFxRecoveryQualificationEnabled() };
}

export function useSelectedFxExpenseEdit(
  tripId: number | string,
  baseline: ExpenseEditBaseline,
  onSaved: (status: 'committed' | 'proposed') => void
) {
  const adapter = {
    snapshot: (raw: SelectedFxExpenseFormInput) => snapshotExpenseEditInput(raw, baseline),
    same: sameSelectedFxExpenseFormInput,
    submit(session: PlannerExpenseWorkspace, input: SelectedFxExpenseFormInput) {
      if (!session.fx) throw expenseFxFailure();
      return session.fx.editForm(baseline).submit(input);
    },
  };
  return useSelectedExpenseFormAttempt(tripId, onSaved, adapter);
}

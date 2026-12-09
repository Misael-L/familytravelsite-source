import type { ExpensePlanningDeleteContext } from '@family/backend/lib/costs/expensePlanningDeleteContext';
import { Trash2 } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import {
  DialogButton,
  DialogFooter,
  DialogHeader,
  DialogShell,
  DialogTile,
  NEUTRAL_TINT,
} from '../../components/shared/DialogShell';
import { useTranslation } from '../../i18n';
import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
import { costsExpenseDeletionQualified } from './costsExpenseDeletionQualification';
import { costsPlanningRemovalQualified } from './costsPlanningRemovalQualification';
import { checkedExpenseEditBaseline, type ExpenseEditBaseline } from './existingExpenseForm';
import { ExpenseFormLifetime } from './ExpenseFormLifetime';
import { expenseFxFailure } from './expenseFxOriginal';
import { FamilyDeleteExpenseForm, type ExpenseDeletionDraft } from './FamilyDeleteExpenseForm';
import { useFamilyPlannerController } from './plannerControllerContext';
import type { PlannerExpenseWorkspace } from './plannerExpenseWorkspacePort';
import { assertExpenseDeleteObservation } from './selectedFxExpenseDeleteSession';
import { usePlannerExpenseWorkspace } from './usePlannerExpenseWorkspace';
type Props = {
  tripId: number;
  expenseId: string;
  onClose: () => void;
  onSaved: (status: 'committed' | 'proposed') => void;
};
export function FamilyDeleteExpenseEntry(props: Props) {
  const { t } = useTranslation();
  return (
    <ExpenseFormLifetime endedMessage={t('costs.expenseForm.ended')}>
      <Opening {...props} />
    </ExpenseFormLifetime>
  );
}
function Opening({ tripId, expenseId, onClose, onSaved }: Props) {
  const { t } = useTranslation(),
    key = (part: string) => t('costs.expenseRemoval.' + part);
  const owner = useFamilyPlannerController()?.owner,
    workspace = usePlannerExpenseWorkspace(tripId),
    label = useId();
  const [opening] = useState(() => ({
    owner,
    tripId,
    expenseId,
    workspace,
    head: useTripStore.getState().familyCosts,
    read: captureReadSession(),
  }));
  const [seed, setSeed] = useState<{
      baseline: ExpenseEditBaseline;
      draft: ExpenseDeletionDraft;
      planning?: ExpensePlanningDeleteContext;
      allowed: ('direct' | 'propose')[];
    } | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    let live = true,
      session: PlannerExpenseWorkspace | undefined;
    const check = () => {
      opening.read.assertCurrent();
      if (
        !live ||
        !owner ||
        owner !== opening.owner ||
        !costsExpenseDeletionQualified() ||
        useTripStore.getState().familyCosts !== opening.head
      )
        throw expenseFxFailure();
    };
    void (async () => {
      try {
        check();
        const head = opening.head,
          ids = owner?.repository.knownViews()?.ids;
        if (!head || !ids || ids.register('trip', head.snapshot.scope.trip_id) !== opening.tripId)
          throw expenseFxFailure();
        const baseline = checkedExpenseEditBaseline({
          snapshot: head.snapshot.expenses,
          expense_id: opening.expenseId,
        });
        session = await opening.workspace.open();
        check();
        if (costsPlanningRemovalQualified()) {
          const port = session.planningRemoval;
          if (!port) throw expenseFxFailure();
          const context = await port.observe(opening.expenseId);
          check();
          try {
            assertExpenseDeleteObservation(context, baseline);
            if (context.observation.expense_collection_revision !== baseline.snapshot.collection_revision)
              throw expenseFxFailure();
          } catch {
            throw new ExpenseRemovalOpeningIssue('changed');
          }
          const allowed = (['direct', 'propose'] as const).filter((p) => context.money.authority[p]);
          if (!allowed.length) throw new ExpenseRemovalOpeningIssue('denied');
          const draft = port.deleteForm(baseline, context);
          if (!session.current()) throw expenseFxFailure();
          setSeed({ baseline, draft, allowed, planning: context });
          return;
        }
        if (!session.fx) throw expenseFxFailure();
        const access = await session.fx.deletion.observe(opening.expenseId);
        check();
        try {
          assertExpenseDeleteObservation(access.payload, baseline);
        } catch {
          throw new ExpenseRemovalOpeningIssue('changed');
        }
        const allowed = (['direct', 'propose'] as const).filter(
          (p) => access.admission.commands && access.payload.money.authority[p]
        );
        if (!allowed.length) throw new ExpenseRemovalOpeningIssue('denied');
        const draft = session.fx.deleteForm(baseline);
        if (!session.current()) throw expenseFxFailure();
        setSeed({ baseline, draft, allowed });
      } catch (error) {
        if (live) setError(error instanceof ExpenseRemovalOpeningIssue ? error.code : 'loadFailed');
      }
    })();
    return () => {
      live = false;
      session?.close();
    };
  }, [opening, owner]);
  if (owner !== opening.owner || tripId !== opening.tripId || expenseId !== opening.expenseId)
    return <p role="status">{t('costs.expenseForm.ended')}</p>;
  if (seed) return <FamilyDeleteExpenseForm {...seed} onClose={onClose} onSaved={onSaved} />;
  return (
    <DialogShell
      labelledBy={label}
      width="narrow"
      onClose={onClose}
      header={
        <DialogHeader
          labelId={label}
          title={t('costs.exact.removeExpense')}
          onClose={onClose}
          tile={
            <DialogTile>
              <Trash2 aria-hidden />
            </DialogTile>
          }
          tint={NEUTRAL_TINT}
        />
      }
      footer={
        <DialogFooter>
          <DialogButton onClick={onClose}>{t('common.close')}</DialogButton>
        </DialogFooter>
      }
    >
      <p role="status">{key(error || 'opening')}</p>
    </DialogShell>
  );
}

class ExpenseRemovalOpeningIssue extends Error {
  constructor(readonly code: 'denied' | 'changed') {
    super('Expense removal opening refused: ' + code);
  }
}

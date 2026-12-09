import { useEffect, useId, useState } from 'react';
import {
  DialogButton,
  DialogFooter,
  DialogHeader,
  DialogShell,
  DialogTile,
  NEUTRAL_TINT,
} from '../../components/shared/DialogShell';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useTranslation } from '../../i18n';
import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
import { costsExpenseEditingQualified } from './costsExpenseEditingQualification';
import {
  assertExpenseEditObservation,
  checkedExpenseEditBaseline,
  expenseEditDesired,
  type ExpenseEditBaseline,
} from './existingExpenseForm';
import { listExpenseFormCurrencies } from './expenseFormCurrencies';
import { ExpenseFormOpeningIssue } from './expenseFormOpeningIssue';
import { expenseFxFailure } from './expenseFxOriginal';
import { FamilyEditExpenseForm } from './FamilyEditExpenseForm';
import type { ExpenseFormCurrency, ExpenseFormPerson, ExpenseFormReceipt } from './newExpenseFormFields';
import { useFamilyPlannerController } from './plannerControllerContext';
import { usePlannerExpenseWorkspace } from './usePlannerExpenseWorkspace';
type Seed = {
  baseline: ExpenseEditBaseline;
  people: ExpenseFormPerson[];
  currencies: ExpenseFormCurrency[];
  target: ExpenseFormCurrency | null;
  receipts: ExpenseFormReceipt[];
  allowed: ('direct' | 'propose')[];
};
export function FamilyEditExpenseEntry({
  tripId,
  expenseId,
  onClose,
  onSaved,
}: {
  tripId: number | string;
  expenseId: string;
  onClose: () => void;
  onSaved: (status: 'committed' | 'proposed') => void;
}) {
  const { t } = useTranslation();
  const controller = useFamilyPlannerController(),
    owner = controller?.owner,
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
  const [seed, setSeed] = useState<Seed | null>(null),
    [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    const stop = onPrivateSessionEnd(() => {
      live = false;
      setSeed(null);
      setProblem('ended');
    });
    const check = () => {
      opening.read.assertCurrent();
      if (!live || !owner || owner !== opening.owner || !costsExpenseEditingQualified()) throw expenseFxFailure();
    };
    void (async () => {
      let session: Awaited<ReturnType<typeof workspace.open>> | undefined;
      try {
        check();
        if (!owner) throw expenseFxFailure();
        const head = opening.head,
          ids = owner.repository.knownViews()?.ids;
        if (
          !head ||
          !ids ||
          ids.register('trip', head.snapshot.scope.trip_id) !== Number(tripId) ||
          useTripStore.getState().familyCosts !== head
        )
          throw expenseFxFailure();
        const baseline = checkedExpenseEditBaseline({ snapshot: head.snapshot.expenses, expense_id: expenseId });
        session = await opening.workspace.open();
        check();
        if (!session.fx) throw expenseFxFailure();
        const access = await session.fx.observe({
          expense_id: expenseId,
          desired: expenseEditDesired(baseline),
          selection: { format: 'family.expense-fx-selection.v1', mode: 'preserve' },
          file_ids: baseline.receipts.map((r) => r.file_id),
        });
        check();
        try {
          assertExpenseEditObservation(access.payload, baseline);
        } catch {
          throw new ExpenseFormOpeningIssue('changed');
        }
        const currencies = await listExpenseFormCurrencies();
        check();
        if (
          !session.current() ||
          useTripStore.getState().familyCosts !== head ||
          owner.repository.knownViews()?.ids !== ids
        )
          throw expenseFxFailure();
        const state = useTripStore.getState(),
          names = new Map<string, string>(head.roster.map((m) => [m.person_id, m.name]));
        for (const p of head.people) if (!names.has(p.person_id)) names.set(p.person_id, p.name);
        const people = [...names].map(([id, name]) => ({ id, name })),
          receipts = state.files
            .filter((f) => f.trip_id === Number(tripId) && !f.deleted_at)
            .map((f) => ({ id: ids.uuid('file', f.id), name: f.original_name }));
        if (baseline.receipts.some((r) => !receipts.some((f) => f.id === r.file_id))) throw expenseFxFailure();
        const allowed = (['direct', 'propose'] as const).filter(
          (p) => access.payload.money.authority[p] && access.admission.commands
        );
        if (!allowed.length) throw new ExpenseFormOpeningIssue('changeDenied');
        const target = access.payload.fx_targets.trip_target;
        setSeed({
          baseline,
          people,
          currencies,
          target: target ? { code: target.currency_code, minorUnit: target.minor_unit } : null,
          receipts,
          allowed,
        });
      } catch (error) {
        if (live)
          setProblem(
            error instanceof ExpenseFormOpeningIssue
              ? error.code
              : error && typeof error === 'object' && 'code' in error && error.code === '42501'
                ? 'changeDenied'
                : 'openFailed'
          );
      } finally {
        session?.close();
      }
    })();
    return () => {
      live = false;
      stop();
    };
  }, [owner, tripId, expenseId, opening]);
  if (owner !== opening.owner || tripId !== opening.tripId || expenseId !== opening.expenseId)
    return <p role="status">{t('costs.expenseForm.ended')}</p>;
  if (seed) return <FamilyEditExpenseForm tripId={tripId} {...seed} onClose={onClose} onSaved={onSaved} />;
  return (
    <DialogShell
      labelledBy={label}
      width="narrow"
      onClose={onClose}
      header={
        <DialogHeader
          title={t('costs.expenseForm.edit')}
          labelId={label}
          onClose={onClose}
          tile={<DialogTile>€</DialogTile>}
          tint={NEUTRAL_TINT}
        />
      }
      footer={
        <DialogFooter>
          <DialogButton onClick={onClose}>{t('common.close')}</DialogButton>
        </DialogFooter>
      }
    >
      <p role="status">{t('costs.expenseForm.' + (problem || 'opening'))}</p>
    </DialogShell>
  );
}

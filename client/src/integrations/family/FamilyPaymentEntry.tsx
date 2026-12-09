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
import { ExpenseFormLifetime } from './ExpenseFormLifetime';
import { FamilyPaymentForm, type PaymentFormIntent } from './FamilyPaymentForm';
import { costsPaymentControlsQualified } from './costsPaymentControlsQualification';
import { costsPaymentGovernanceQualified } from './costsPaymentGovernanceQualification';
import { listExpenseFormCurrencies } from './expenseFormCurrencies';
import type { ExpenseFormCurrency } from './newExpenseFormFields';
import { paymentRecoveryFailure } from './paymentOriginal';
import { useFamilyPlannerController } from './plannerControllerContext';
import type { PlannerPaymentWorkspace } from './plannerPaymentWorkspacePort';
import { usePlannerPaymentWorkspace } from './usePlannerPaymentWorkspace';
export function FamilyPaymentEntry(props: {
  tripId: number;
  intent: PaymentFormIntent;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  return (
    <ExpenseFormLifetime endedMessage={t('costs.paymentForm.ended')}>
      <Opening {...props} />
    </ExpenseFormLifetime>
  );
}
function Opening({
  tripId,
  intent,
  onClose,
  onSaved,
}: {
  tripId: number;
  intent: PaymentFormIntent;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const owner = useFamilyPlannerController()?.owner,
    workspace = usePlannerPaymentWorkspace(tripId),
    label = useId();
  const [opening] = useState(() => ({
    owner,
    tripId,
    intent,
    read: captureReadSession(),
    head: useTripStore.getState().familyCosts,
  }));
  const [openingWorkspace] = useState(() => workspace);
  const [seed, setSeed] = useState<{ session: PlannerPaymentWorkspace; currencies: ExpenseFormCurrency[] } | null>(
      null
    ),
    [error, setError] = useState('');
  useEffect(() => {
    let live = true,
      session: PlannerPaymentWorkspace | undefined;
    const check = () => {
      opening.read.assertCurrent();
      if (
        !live ||
        owner !== opening.owner ||
        !(costsPaymentControlsQualified() || costsPaymentGovernanceQualified()) ||
        useTripStore.getState().familyCosts !== opening.head
      )
        throw paymentRecoveryFailure();
    };
    void (async () => {
      try {
        check();
        session = await openingWorkspace.open();
        check();
        const currencies = opening.intent.kind === 'manual' ? await listExpenseFormCurrencies() : [];
        check();
        if (!session.current()) throw paymentRecoveryFailure();
        setSeed({ session, currencies });
      } catch {
        if (live) setError('loadFailed');
      }
    })();
    return () => {
      live = false;
      session?.close();
    };
  }, [opening, owner, openingWorkspace]);
  // The opening port remains captured while the form's own command pauses publication.
  if (owner !== opening.owner || tripId !== opening.tripId) return <p role="status">{t('costs.paymentForm.ended')}</p>;
  if (seed && opening.head)
    return (
      <FamilyPaymentForm
        tripId={tripId}
        intent={opening.intent}
        session={seed.session}
        publication={opening.head}
        currencies={seed.currencies}
        onClose={onClose}
        onSaved={onSaved}
      />
    );
  return (
    <DialogShell
      labelledBy={label}
      width="narrow"
      onClose={onClose}
      header={
        <DialogHeader
          labelId={label}
          title={t('costs.payment')}
          tile={<DialogTile>↔</DialogTile>}
          tint={NEUTRAL_TINT}
          onClose={onClose}
        />
      }
      footer={
        <DialogFooter>
          <DialogButton onClick={onClose}>{t('common.close')}</DialogButton>
        </DialogFooter>
      }
    >
      <p role="status">{t('costs.paymentForm.' + (error || 'opening'))}</p>
    </DialogShell>
  );
}

import type { ExactExpenseDesired } from '@family/backend/lib/costs/expenseContract';
import { useEffect, useState } from 'react';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useTranslation } from '../../i18n';
import type { MCostSheetProps } from '../../mobile/screens/trip/sheets/MCostSheet';
import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
import { expenseCommandFailure } from './expenseCommandOriginal';
import { listExpenseFormCurrencies, readExpenseFormTripCurrency } from './expenseFormCurrencies';
import { ExpenseFormOpeningIssue } from './expenseFormOpeningIssue';
import { FamilyFxExpenseForm } from './FamilyFxExpenseForm';
import { FamilyNewExpenseForm } from './FamilyNewExpenseForm';
import type { ExpenseFormCurrency, ExpenseFormPerson, ExpenseFormReceipt } from './newExpenseFormFields';
import { useFamilyPlannerController } from './plannerControllerContext';
import { usePlannerExpenseWorkspace } from './usePlannerExpenseWorkspace';

type Props = MCostSheetProps;
type Seed = {
  id: string;
  desired: ExactExpenseDesired;
  people: ExpenseFormPerson[];
  currency: ExpenseFormCurrency;
  fx?: { currencies: ExpenseFormCurrency[]; target: ExpenseFormCurrency; receipts: ExpenseFormReceipt[] };
};
/** Local qualification entry only. B04e still owns normal Costs admission and existing-expense editing. */
export function FamilyNewExpenseEntry(props: Props) {
  const { t } = useTranslation();
  const workspace = usePlannerExpenseWorkspace(props.tripId),
    controller = useFamilyPlannerController();
  const owner = controller?.owner;
  const [opening] = useState(() => ({ owner, trip: props.tripId, prefill: props.prefill, base: props.base }));
  const [seed, setSeed] = useState<Seed | null>(null),
    [problem, setProblem] = useState('');
  useEffect(() => {
    let live = true;
    const end = onPrivateSessionEnd(() => {
      live = false;
      setSeed(null);
      setProblem('ended');
    });
    let checkOpening = () => {};
    const check = () => {
      if (!live) throw expenseCommandFailure();
      checkOpening();
    };
    void (async () => {
      let session: Awaited<ReturnType<typeof workspace.open>> | undefined;
      try {
        if (!owner || owner !== opening.owner || props.tripId !== opening.trip || props.editing)
          throw expenseCommandFailure();
        const read = captureReadSession(),
          actor = owner.repository.captureContext(undefined, { revision: false });
        checkOpening = () => {
          read.assertCurrent();
          actor.assertCurrent();
        };
        const candidate = newExpenseEntrySeed(opening.base, opening.prefill, props.people, owner);
        session = await workspace.open();
        check();
        if (session.fx) {
          const currencies = await listExpenseFormCurrencies();
          check();
          const header = await owner.repository.tripHeader(props.tripId);
          check();
          const targetCode = await readExpenseFormTripCurrency({ trip_id: header.id, family_id: header.family_id });
          check();
          if (!targetCode) throw new ExpenseFormOpeningIssue('currencyRequired');
          const trip = useTripStore.getState().trip,
            ids = owner.repository.knownViews()?.ids;
          const source = currencies.find((c) => c.code === candidate.desired.currency_code),
            target = currencies.find((c) => c.code === targetCode);
          if (!session.current() || !source || !target || !trip || String(trip.id) !== String(props.tripId) || !ids)
            throw expenseCommandFailure();
          const receipts = useTripStore
            .getState()
            .files.filter((f) => f.trip_id === trip.id && !f.deleted_at)
            .map((f) => ({ id: ids.uuid('file', f.id), name: f.original_name }));
          setSeed({
            ...candidate,
            desired: { ...candidate.desired, exchange_rate: source.code === target.code ? '1' : '' },
            currency: source,
            fx: { currencies, target, receipts },
          });
          return;
        }
        if (!session.bundles) throw expenseCommandFailure();
        const observed = await session.observe({
          expense_id: candidate.id,
          currency_code: candidate.desired.currency_code,
          reservation_id: candidate.desired.reservation_id,
        });
        check();
        if (!session.current() || observed.state !== null) throw expenseCommandFailure();
        setSeed({
          ...candidate,
          currency: { code: candidate.desired.currency_code, minorUnit: observed.observation.currency_minor_unit },
        });
      } catch (error) {
        if (live) setProblem(error instanceof ExpenseFormOpeningIssue ? error.code : 'openFailed');
      } finally {
        session?.close();
      }
    })();
    return () => {
      live = false;
      end();
    };
    // Opening data is immutable. Pausing publication during this form's save must not replace the form.
  }, [owner, props.tripId]);
  if (owner !== opening.owner || props.tripId !== opening.trip)
    return <p role="status">{t('costs.expenseForm.ended')}</p>;
  if (!seed)
    return (
      <div role="dialog" aria-label={t('costs.expenseForm.add')}>
        <p role="status">{t('costs.expenseForm.' + (problem || 'opening'))}</p>
        <button type="button" onClick={props.onClose}>
          {t('common.close')}
        </button>
      </div>
    );
  if (seed.fx)
    return (
      <FamilyFxExpenseForm
        tripId={props.tripId}
        expenseId={seed.id}
        initial={seed.desired}
        people={seed.people}
        currencies={seed.fx.currencies}
        targetCurrency={seed.fx.target}
        receipts={seed.fx.receipts}
        initialFiles={opening.prefill?.receiptFiles}
        onClose={props.onClose}
        onSaved={props.onSaved}
      />
    );
  return (
    <FamilyNewExpenseForm
      tripId={props.tripId}
      expenseId={seed.id}
      initial={seed.desired}
      people={seed.people}
      currencies={[seed.currency]}
      initialFiles={opening.prefill?.receiptFiles}
      onClose={props.onClose}
      onSaved={props.onSaved}
    />
  );
}

function newExpenseEntrySeed(
  base: string,
  p: Props['prefill'],
  members: Props['people'],
  owner: NonNullable<ReturnType<typeof useFamilyPlannerController>>['owner']
) {
  assertSupportedPrefill(p);
  const ids = owner.repository.knownViews()?.ids;
  if (!ids) throw expenseCommandFailure();
  const people = members.map((person) => ({ id: ids.uuid('person', person.id), name: person.username }));
  const currency = p?.currency ?? base;
  const desired: ExactExpenseDesired = {
    format: 'family.expense-aggregate.v1',
    name: p?.name ?? '',
    category: p?.category ?? 'other',
    currency_code: currency,
    total: p?.amount === undefined ? '' : String(p.amount),
    expense_date: p?.date ?? null,
    note: null,
    reservation_id: p?.reservationId === undefined ? null : ids.uuid('reservation', p.reservationId),
    exchange_rate: currency === base ? '1' : '',
    split_mode: people.length ? 'equal' : 'unallocated',
    shares: people.map((person) => ({ person_id: person.id, amount: null })),
    payers: [],
    items: [],
  };
  return { id: crypto.randomUUID(), people, desired };
}

function assertSupportedPrefill(p: Props['prefill']) {
  if (p?.placeId !== undefined || p?.lines?.length) throw new ExpenseFormOpeningIssue('prefillUnsupported');
}

import { minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import { calculateSettlementSnapshot, parseSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import { useMemo, useState } from 'react';
import { useTranslation } from '../../i18n';
import { costsExpenseDeletionQualified } from '../../integrations/family/costsExpenseDeletionQualification';
import { costsExpenseEditingQualified } from '../../integrations/family/costsExpenseEditingQualification';
import { costsPaymentControlsQualified } from '../../integrations/family/costsPaymentControlsQualification';
import { costsPaymentGovernanceQualified } from '../../integrations/family/costsPaymentGovernanceQualification';
import { costsReadControlsQualified } from '../../integrations/family/costsReadControlsQualification';
import { FamilyDeleteExpenseEntry } from '../../integrations/family/FamilyDeleteExpenseEntry';
import { FamilyEditExpenseEntry } from '../../integrations/family/FamilyEditExpenseEntry';
import { FamilyFxExpenseAuthor } from '../../integrations/family/FamilyFxExpenseAuthor';
import { FamilyFxExpenseReview } from '../../integrations/family/FamilyFxExpenseReview';
import { FamilyNewExpenseEntry } from '../../integrations/family/FamilyNewExpenseEntry';
import { FamilyPaymentEntry } from '../../integrations/family/FamilyPaymentEntry';
import type { PaymentFormIntent } from '../../integrations/family/FamilyPaymentForm';
import { FamilyPaymentProposalEntry } from '../../integrations/family/FamilyPaymentProposalEntry';
import { useFamilyPlannerController } from '../../integrations/family/plannerControllerContext';
import { usePlannerExpenseWorkspace } from '../../integrations/family/usePlannerExpenseWorkspace';
import { usePlannerPaymentWorkspace } from '../../integrations/family/usePlannerPaymentWorkspace';
import { useTripStore } from '../../store/tripStore';
import { exactCostsCivilDay } from './exactCostsCivilDay';
import { FamilyCostsExplorer } from './FamilyCostsExplorer';
/** Exact published cohort only. This surface never fetches live FX or starts a legacy Costs writer. */
export function FamilyCostsView({ tripId }: { tripId: number }) {
  const { t, locale } = useTranslation();
  const publication = useTripStore((s) => s.familyCosts),
    trip = useTripStore((s) => s.trip);
  const workspace = usePlannerExpenseWorkspace(tripId),
    controller = useFamilyPlannerController();
  const [intent, setIntent] = useState<{ expense: string | null; deletion?: boolean } | null>(null);
  const payments = usePlannerPaymentWorkspace(tripId),
    [paymentIntent, setPaymentIntent] = useState<PaymentFormIntent | null>(null),
    [proposalOpen, setProposalOpen] = useState(false),
    [expenseProposalsOpen, setExpenseProposalsOpen] = useState(false),
    [authorProposalsOpen, setAuthorProposalsOpen] = useState(false),
    [planningActive, setPlanningActive] = useState(false);
  const ids = controller?.owner.repository.knownViews()?.ids;
  const members = ids
    ? (publication?.roster ?? []).map((p) => ({ id: ids.register('person', p.person_id), username: p.name }))
    : [];
  const editable = costsExpenseEditingQualified() && !!controller?.owner.expenseWorkspace && !!ids;
  const removable = costsExpenseDeletionQualified() && !!controller?.owner.expenseWorkspace && !!ids;
  const governanceEnabled = costsPaymentGovernanceQualified() && !!controller?.owner.paymentWorkspace && !!ids,
    paymentEnabled =
      (costsPaymentControlsQualified() || governanceEnabled) && !!controller?.owner.paymentWorkspace && !!ids,
    mutationBusy = !!intent || !!paymentIntent || proposalOpen || expenseProposalsOpen || authorProposalsOpen,
    busy = mutationBusy || planningActive;

  const model = useMemo(() => {
    try {
      if (!publication) return null;
      const snapshot = parseSettlementSnapshot(publication.snapshot);
      return { snapshot, summary: calculateSettlementSnapshot(snapshot) };
    } catch {
      return null;
    }
  }, [publication]);
  const header = trip as typeof trip & { family_uuid?: string; family_calendar?: { trip_revision: number } };
  if (
    !publication ||
    !model ||
    trip?.id !== tripId ||
    header.family_uuid !== model.snapshot.scope.trip_id ||
    header.family_calendar?.trip_revision !== model.snapshot.trip_revision
  )
    return <p role="alert">{t('costs.exact.reloadSummary')}</p>;
  const { snapshot, summary } = model,
    currency = snapshot.currency;
  const money = (minor: string) =>
    currency
      ? `${minorToDecimal(minor, currency.minor_unit)} ${currency.currency_code}`
      : t('costs.exact.currencyUnavailable');
  const person = (id: string) => publication.people.find((p) => p.person_id === id)?.name ?? t('costs.exact.traveler');
  return (
    <section aria-label={t('costs.exact.tripCosts')} className="min-w-0 space-y-6 p-4">
      <header className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{t('costs.exact.title')}</h2>
        {!editable ? (
          !removable &&
          !paymentEnabled && <span className="text-xs text-content-muted">{t('costs.exact.readOnly')}</span>
        ) : (
          <button
            type="button"
            disabled={!workspace.available || busy}
            onClick={() => setIntent({ expense: null })}
            className="rounded-lg border border-edge px-3 py-2 text-sm"
          >
            {t('costs.addExpense')}
          </button>
        )}
        {paymentEnabled && (
          <button
            type="button"
            disabled={!payments.available || busy}
            onClick={() => setPaymentIntent({ kind: 'manual' })}
            className="rounded-lg border border-edge px-3 py-2 text-sm"
          >
            {t('costs.addPayment')}
          </button>
        )}
      </header>
      {governanceEnabled && (
        <div className="flex justify-end">
          <button
            type="button"
            disabled={!payments.available || busy}
            onClick={() => setProposalOpen(true)}
            className="rounded-lg border border-edge px-3 py-2 text-sm"
          >
            {t('costs.exact.paymentProposals')}
          </button>
        </div>
      )}
      {proposalOpen && governanceEnabled && (
        <FamilyPaymentProposalEntry tripId={tripId} onClose={() => setProposalOpen(false)} />
      )}
      {(editable || removable) && (
        <FamilyFxExpenseReview
          tripId={tripId}
          people={members}
          entry={{
            open: expenseProposalsOpen,
            blocked: busy,
            onOpen: () => {
              if (!busy) setExpenseProposalsOpen(true);
            },
            onClose: () => setExpenseProposalsOpen(false),
          }}
        />
      )}
      {(editable || removable) && (
        <FamilyFxExpenseAuthor
          tripId={tripId}
          entry={{
            open: authorProposalsOpen,
            blocked: busy,
            onOpen: () => {
              if (!busy) setAuthorProposalsOpen(true);
            },
            onClose: () => setAuthorProposalsOpen(false),
          }}
        />
      )}
      {currency && (
        <p className="text-sm text-content-muted">
          {t('costs.exact.balancesIn', { currency: currency.currency_code })}
        </p>
      )}
      {summary.status === 'known' ? (
        <>
          <dl className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                ['costs.expenses', summary.money.projected_minor],
                ['costs.exact.planned', summary.money.planned_minor],
                ['costs.exact.funded', summary.money.funded_minor],
                ['costs.exact.payments', summary.money.payments_minor],
              ] as const
            ).map(([label, minor]) => (
              <div key={label} className="border-border min-w-0 rounded-xl border p-3">
                <dt className="text-xs text-content-muted">{t(label)}</dt>
                <dd className="break-all font-semibold tabular-nums">
                  <bdi dir="ltr">{money(minor)}</bdi>
                </dd>
              </div>
            ))}
          </dl>
          <section aria-label={t('costs.balances')}>
            <h3 className="font-semibold">{t('costs.balances')}</h3>
            {summary.money.balances.map((p) => (
              <p key={p.person_id} className="flex min-w-0 justify-between gap-3 py-1">
                <span className="min-w-0 break-words">{person(p.person_id)}</span>
                <span className="min-w-0 break-all text-right tabular-nums">
                  <bdi dir="ltr">{money(p.amount_minor)}</bdi>
                </span>
              </p>
            ))}
            {paymentEnabled && summary.money.flows.length > 0 && (
              <button
                type="button"
                disabled={!payments.available || busy}
                onClick={() => setPaymentIntent({ kind: 'settlement', selection: null })}
                className="rounded-lg border border-edge px-3 py-2 text-sm"
              >
                {t('costs.settleAll')}
              </button>
            )}
            {summary.money.flows.length === 0 ? (
              <p className="text-sm text-content-muted">{t('costs.exact.noPaymentsNeeded')}</p>
            ) : (
              <ul className="mt-3 space-y-2" aria-label={t('costs.exact.suggestedPayments')}>
                {summary.money.flows.map((p) => (
                  <li key={p.from_person_id + p.to_person_id} className="break-words text-sm">
                    <span dir="ltr">
                      <bdi>{person(p.from_person_id)}</bdi> → <bdi>{person(p.to_person_id)}</bdi>
                    </span>
                    :{' '}
                    <span className="inline-block max-w-full break-all tabular-nums">
                      <bdi dir="ltr">{money(p.amount_minor)}</bdi>
                    </span>
                    {paymentEnabled && (
                      <button
                        type="button"
                        disabled={!payments.available || busy}
                        aria-label={t('costs.exact.settleNamed', {
                          from: person(p.from_person_id),
                          to: person(p.to_person_id),
                        })}
                        onClick={() =>
                          setPaymentIntent({
                            kind: 'settlement',
                            selection: { from_person_id: p.from_person_id, to_person_id: p.to_person_id },
                          })
                        }
                        className="ml-2 rounded-lg border border-edge px-3 py-2"
                      >
                        {t('costs.exact.recordTransfer')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : (
        <p role="status" className="border-border rounded-xl border p-3">
          {t('costs.exact.balancesUnavailable')}
        </p>
      )}
      {publication.people.some((p) => !p.listed) && (
        <p className="text-sm text-content-muted">{t('costs.exact.historicalNames')}</p>
      )}
      {costsReadControlsQualified() && controller?.owner && ids ? (
        <FamilyCostsExplorer
          key={snapshot.scope.trip_id}
          tripId={tripId}
          publication={publication}
          busy={busy || !workspace.available}
          planningBusy={mutationBusy}
          onPlanningActive={setPlanningActive}
          paymentActions={
            paymentEnabled
              ? {
                  busy: busy || !payments.available,
                  edit: (id) => setPaymentIntent({ kind: 'manual', payment: id }),
                  undo: (id) => setPaymentIntent({ kind: 'undo', payment: id }),
                }
              : undefined
          }
          onEdit={editable ? (expense) => setIntent({ expense }) : undefined}
          onDelete={removable ? (expense) => setIntent({ expense, deletion: true }) : undefined}
        />
      ) : (
        <>
          <section aria-label={t('costs.expenses')}>
            <h3 className="font-semibold">{t('costs.expenses')}</h3>
            {snapshot.expenses.entries.length === 0 && (
              <p className="text-sm text-content-muted">{t('costs.exact.noExpenses')}</p>
            )}
            <ul className="divide-border divide-y">
              {snapshot.expenses.entries.map(({ state: s, fx }) => (
                <li key={s.id} className="min-w-0 space-y-1 py-3">
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <p className="break-words font-medium">{s.name}</p>
                    {editable && (
                      <button
                        type="button"
                        aria-label={t('costs.exact.editNamed', { name: s.name })}
                        disabled={!workspace.available || busy}
                        onClick={() => setIntent({ expense: s.id })}
                        className="rounded-lg border border-edge px-3 py-1 text-sm"
                      >
                        {t('costs.exact.edit')}
                      </button>
                    )}
                    {removable && (
                      <button
                        type="button"
                        aria-label={t('costs.exact.removeNamed', { name: s.name })}
                        disabled={!workspace.available || busy}
                        onClick={() => setIntent({ expense: s.id, deletion: true })}
                        className="rounded-lg border border-edge px-3 py-1 text-sm"
                      >
                        {t('costs.exact.remove')}
                      </button>
                    )}
                  </div>
                  <p className="break-all tabular-nums">
                    <bdi dir="ltr">
                      {minorToDecimal(s.total_minor, s.currency_minor_unit)} {s.currency_code}
                    </bdi>
                  </p>
                  <p className="text-xs text-content-muted">
                    {exactCostsCivilDay(s.expense_date, locale, t('costs.exact.undated'))}
                  </p>
                  <p className="break-words text-xs text-content-muted" aria-label={t('costs.exact.expenseConversion')}>
                    {fx.target ? (
                      <>
                        <bdi dir="ltr">
                          1 {fx.source.currency_code} = {fx.rate} {fx.target.currency_code}
                        </bdi>
                        {' · '}
                        {t(
                          'costs.exact.' +
                            (fx.provenance.kind === 'provider'
                              ? 'providerRate'
                              : fx.provenance.kind === 'manual'
                                ? 'manualRate'
                                : 'sameCurrency')
                        )}
                      </>
                    ) : (
                      t('costs.exact.conversionUnknown')
                    )}
                  </p>
                  {s.payers.length > 0 && (
                    <p className="break-words text-xs text-content-muted">
                      {t('costs.exact.paidByNamed', { names: s.payers.map((p) => person(p.person_id)).join(', ') })}
                    </p>
                  )}
                  {s.note && <p className="break-words text-sm">{s.note}</p>}
                </li>
              ))}
            </ul>
          </section>
          <section aria-label={t('costs.exact.payments')}>
            <h3 className="font-semibold">{t('costs.exact.payments')}</h3>
            {snapshot.payments.length === 0 && (
              <p className="text-sm text-content-muted">{t('costs.exact.noPayments')}</p>
            )}
            <ul className="divide-border divide-y">
              {snapshot.payments.map((p) => (
                <li key={p.id} className="min-w-0 space-y-1 py-3">
                  <p className="break-words font-medium">
                    <span dir="ltr">
                      <bdi>{person(p.from_person_id)}</bdi> → <bdi>{person(p.to_person_id)}</bdi>
                    </span>
                  </p>
                  <p className="break-all tabular-nums">
                    <bdi dir="ltr">
                      {p.source.minor_unit === null
                        ? p.source.amount
                        : minorToDecimal(p.source.amount_minor, p.source.minor_unit)}{' '}
                      {p.source.currency_code ?? t('costs.exact.currencyUnknown')}
                    </bdi>
                  </p>
                  <p className="text-xs text-content-muted">
                    {exactCostsCivilDay(p.settled_on, locale, t('costs.exact.undated'))}
                  </p>
                  <p className="break-words text-xs text-content-muted" aria-label={t('costs.exact.paymentConversion')}>
                    {p.fx.target ? (
                      <>
                        <bdi dir="ltr">
                          1 {p.source.currency_code} = {p.fx.rate} {p.fx.target.currency_code}
                        </bdi>
                        {' · '}
                        {t(
                          'costs.exact.' +
                            (p.fx.provenance.kind === 'provider'
                              ? 'providerRate'
                              : p.fx.provenance.kind === 'manual'
                                ? 'manualRate'
                                : 'sameCurrency')
                        )}
                      </>
                    ) : (
                      t('costs.exact.conversionUnknown')
                    )}
                  </p>
                  {p.note && <p className="break-words text-sm">{p.note}</p>}
                  {paymentEnabled && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy || !payments.available}
                        aria-label={t('costs.exact.editPaymentNamed', {
                          from: person(p.from_person_id),
                          to: person(p.to_person_id),
                        })}
                        onClick={() => setPaymentIntent({ kind: 'manual', payment: p.id })}
                      >
                        {t('costs.exact.editPayment')}
                      </button>
                      <button
                        type="button"
                        disabled={busy || !payments.available}
                        aria-label={t('costs.exact.undoPaymentNamed', {
                          from: person(p.from_person_id),
                          to: person(p.to_person_id),
                        })}
                        onClick={() => setPaymentIntent({ kind: 'undo', payment: p.id })}
                      >
                        {t('costs.exact.undoPayment')}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      {paymentIntent && paymentEnabled && (
        <FamilyPaymentEntry
          tripId={tripId}
          intent={paymentIntent}
          onClose={() => setPaymentIntent(null)}
          onSaved={() => setPaymentIntent(null)}
        />
      )}
      {intent?.deletion && intent.expense && removable && (
        <FamilyDeleteExpenseEntry
          tripId={tripId}
          expenseId={intent.expense}
          onClose={() => setIntent(null)}
          onSaved={() => setIntent(null)}
        />
      )}
      {intent &&
        !intent.deletion &&
        editable &&
        (intent.expense ? (
          <FamilyEditExpenseEntry
            tripId={tripId}
            expenseId={intent.expense}
            onClose={() => setIntent(null)}
            onSaved={() => setIntent(null)}
          />
        ) : (
          <FamilyNewExpenseEntry
            editing={null}
            tripId={tripId}
            base={snapshot.currency?.currency_code ?? trip?.currency ?? ''}
            people={members}
            me={controller!.publication?.ids.register('person', snapshot.scope.person_id) ?? -1}
            onClose={() => setIntent(null)}
            onSaved={() => setIntent(null)}
          />
        ))}
    </section>
  );
}

import type { ExpensePlanningDeleteProposal } from '@family/backend/lib/costs/expensePlanningDeleteCommand';
import { exactCostsCivilDay } from '../../components/Budget/exactCostsCivilDay';
import { useTranslation } from '../../i18n';
import { ExpenseRemovalPlanningDetails } from './ExpenseRemovalPlanningDetails';
import { ExpenseProposalAllocation } from './FxExpenseProposalDetails';
import { expenseStateDesiredForDisplay } from './expenseStateDesiredForDisplay';
/** Saved v2 removal evidence is displayed directly; no legacy command or author session is reconstructed. */
export function PlanningRemovalProposalDetails({
  proposal,
  names,
}: {
  proposal: ExpensePlanningDeleteProposal;
  names: ReadonlyMap<string, string>;
}) {
  const { t, locale } = useTranslation(),
    key = (part: string, args?: Record<string, string | number>) => t('costs.expenseReview.' + part, args),
    context = proposal.context,
    state = context.money.state;
  if (!state) return <p role="status">{key('noSavedExpense')}</p>;
  const desired = expenseStateDesiredForDisplay(state),
    fact = context.fx_state,
    people = [
      ...new Set([
        proposal.author_person_id,
        ...desired.payers.map((p) => p.person_id),
        ...desired.shares.map((p) => p.person_id),
        ...desired.items.flatMap((i) => i.person_ids),
      ]),
    ],
    person = (id: string) => names.get(id) ?? key('formerTraveler', { count: people.indexOf(id) + 1 });
  return (
    <section aria-label={key('details')} className="min-w-0 space-y-3 rounded-xl border border-edge p-4">
      <h3 className="break-words text-lg font-semibold">{state.name}</h3>
      <p>{key('removalHelp')}</p>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <dt>{key('removeAmount')}</dt>
          <dd>
            <bdi dir="ltr" className="break-all tabular-nums">
              {desired.total} {desired.currency_code}
            </bdi>
          </dd>
        </div>
        <div>
          <dt>{t('costs.planningGovernance.author')}</dt>
          <dd>{person(proposal.author_person_id)}</dd>
        </div>
        <div>
          <dt>{t('budget.table.date')}</dt>
          <dd>{exactCostsCivilDay(state.expense_date, locale, t('costs.exact.undated'))}</dd>
        </div>
        <div>
          <dt>{t('costs.exact.recordedConversion')}</dt>
          <dd>
            <bdi dir="ltr" className="break-all">
              {fact?.target
                ? `1 ${fact.source.currency_code} = ${fact.rate} ${fact.target.currency_code}`
                : t('costs.exact.conversionUnknown')}
            </bdi>
          </dd>
        </div>
        <div>
          <dt>{key('rateTime')}</dt>
          <dd>
            <bdi dir="ltr">{fact?.recorded_at ?? key('notRecorded')}</bdi>
          </dd>
        </div>
        <div>
          <dt>{t('costs.exact.receipts')}</dt>
          <dd>{key('retainedReceipts', { count: context.receipts.length })}</dd>
        </div>
      </dl>
      <ExpenseRemovalPlanningDetails context={context} />
      <p className="whitespace-pre-wrap break-words">
        <b>{t('costs.exact.expenseNote')}: </b>
        {state.note ?? t('common.none')}
      </p>
      <ExpenseProposalAllocation desired={desired} personName={person} />
    </section>
  );
}

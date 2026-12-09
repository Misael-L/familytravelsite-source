import { minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import type { ExactExpenseDesired } from '@family/backend/lib/costs/expenseContract';
import type { ExpenseFxProposal } from '@family/backend/lib/costs/expenseFxReview';
import type { ReactNode } from 'react';
import { catMeta } from '../../components/Budget/costsCategories';
import { exactCostsCivilDay } from '../../components/Budget/exactCostsCivilDay';
import { useTranslation } from '../../i18n';
import { expenseStateDesiredForDisplay } from './expenseStateDesiredForDisplay';

/** Presentation only: no live quote, numeric conversion or reconstructed author Auth scope. */
export function FxExpenseProposalDetails({
  proposal,
  names,
}: {
  proposal: ExpenseFxProposal;
  names: ReadonlyMap<string, string>;
}) {
  const { t, locale } = useTranslation(),
    key = (part: string, params?: Record<string, string | number>) => t('costs.expenseReview.' + part, params);
  const business = proposal.original_business,
    context = business.context;
  const current = proposal.current_state.expense;
  const removal = business.format === 'family.expense-fx-delete.v1';
  const desired: ExactExpenseDesired = removal
    ? expenseStateDesiredForDisplay(business.context.money.state!)
    : business.context.desired;
  const selection = business.format === 'family.expense-fx-command.v1' ? business.context.selection : null;
  const fact = context.fx_state;
  const source = selection?.mode === 'replace' ? selection.source.currency_code : fact?.source.currency_code;
  const target = selection?.mode === 'replace' ? selection.target.currency_code : fact?.target?.currency_code;
  const rate = selection?.mode === 'replace' ? selection.rate : fact?.rate;
  const provenance = selection?.mode === 'replace' ? selection.provenance : fact?.provenance;
  const receiptCount =
    business.format === 'family.expense-fx-command.v1'
      ? business.context.receipt_files.length
      : business.context.receipts.length;
  const participants = [
    ...new Set([
      proposal.author_person_id,
      ...desired.payers.map((p) => p.person_id),
      ...desired.shares.map((p) => p.person_id),
      ...desired.items.flatMap((i) => i.person_ids),
    ]),
  ];
  const personName = (id: string) => names.get(id) ?? key('formerTraveler', { count: participants.indexOf(id) + 1 });
  return (
    <section aria-label={key('details')} className="flex min-w-0 flex-col gap-3 rounded-xl border border-edge p-4">
      <h3 className="break-words text-lg font-semibold">{desired.name}</h3>
      {removal && <p>{key('removalHelp')}</p>}
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Detail label={key(removal ? 'removeAmount' : 'proposedAmount')}>
          <bdi dir="ltr" className="tabular-nums">
            {desired.total} {desired.currency_code}
          </bdi>
        </Detail>
        <Detail label={key('currentAmount')}>
          {current ? (
            <bdi dir="ltr" className="tabular-nums">
              {minorToDecimal(current.total_minor, current.currency_minor_unit)} {current.currency_code}
            </bdi>
          ) : (
            key('noSavedExpense')
          )}
        </Detail>
        <Detail label={t('costs.planningGovernance.author')}>{personName(proposal.author_person_id)}</Detail>
        <Detail label={t('budget.category')}>{t(catMeta(desired.category).labelKey)}</Detail>
        <Detail label={t('budget.table.date')}>
          {exactCostsCivilDay(desired.expense_date, locale, t('costs.exact.undated'))}
        </Detail>
        <Detail label={t('costs.exact.recordedConversion')}>
          {target && source && rate ? (
            <bdi dir="ltr">{`1 ${source} = ${rate} ${target}`}</bdi>
          ) : (
            t('costs.exact.conversionUnknown')
          )}
        </Detail>
        <Detail label={key('rateBasis')}>
          {provenance?.kind === 'manual'
            ? t('costs.exact.manualRate')
            : provenance?.kind === 'provider'
              ? t('costs.exact.providerRate')
              : provenance?.kind === 'identity'
                ? t('costs.exact.sameCurrency')
                : t('costs.exact.conversionUnknown')}
        </Detail>
        {provenance?.kind === 'manual' && (
          <Detail label={key('rateTime')}>
            <bdi dir="ltr">{provenance.effective_at ?? key('notRecorded')}</bdi>
          </Detail>
        )}
        <Detail label={t('costs.exact.receipts')}>{key('retainedReceipts', { count: receiptCount })}</Detail>
        <Detail label={key('booking')}>
          {desired.reservation_id ? t('costs.exact.bookingLinked') : key('bookingNone')}
        </Detail>
        <Detail label={t('costs.exact.split')}>
          {t(
            'costs.exact.' +
              (desired.split_mode === 'equal'
                ? 'equally'
                : desired.split_mode === 'custom'
                  ? 'custom'
                  : desired.split_mode === 'ticket'
                    ? 'byItems'
                    : 'unallocated')
          )}
        </Detail>
      </dl>
      <p className="whitespace-pre-wrap break-words">
        <b>{t('costs.exact.expenseNote')}: </b>
        {desired.note ?? t('common.none')}
      </p>
      <ExpenseProposalAllocation desired={desired} personName={personName} />
    </section>
  );
}
function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-content-muted">{label}</dt>
      <dd className="min-w-0 break-all">{children}</dd>
    </div>
  );
}
export function ExpenseProposalAllocation({
  desired,
  personName,
}: {
  desired: ExactExpenseDesired;
  personName: (id: string) => string;
}) {
  const { t } = useTranslation(),
    key = (part: string) => t('costs.expenseReview.' + part);
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <section aria-label={key('proposedPayers')}>
        <h4 className="font-semibold">{t('costs.exact.paidBy')}</h4>
        {desired.payers.length ? (
          <ul>
            {desired.payers.map((p) => (
              <li key={p.person_id}>
                {personName(p.person_id)}:{' '}
                <bdi dir="ltr" className="break-all tabular-nums">
                  {p.amount} {desired.currency_code}
                </bdi>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t('costs.exact.nobodyPaid')}</p>
        )}
      </section>
      <section aria-label={key('proposedShares')}>
        <h4 className="font-semibold">{t('costs.exact.participants')}</h4>
        {desired.shares.length ? (
          <ul>
            {desired.shares.map((p) => (
              <li key={p.person_id}>
                {personName(p.person_id)}:{' '}
                {p.amount === null ? (
                  key('equalShare')
                ) : (
                  <bdi dir="ltr" className="break-all tabular-nums">
                    {p.amount} {desired.currency_code}
                  </bdi>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p>{t('costs.exact.noShares')}</p>
        )}
      </section>
      {!!desired.items.length && (
        <section className="sm:col-span-2" aria-label={key('proposedItems')}>
          <h4 className="font-semibold">{t('costs.exact.items')}</h4>
          <ul>
            {desired.items.map((item) => (
              <li key={item.id} className="min-w-0 break-all">
                {item.name}:{' '}
                <bdi dir="ltr" className="break-all tabular-nums">
                  {item.amount} {desired.currency_code}
                </bdi>{' '}
                · {item.person_ids.map(personName).join(', ')}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

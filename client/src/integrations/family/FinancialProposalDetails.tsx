import { decimalToMinor, minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import { calculateExpenseFxMinor } from '@family/backend/lib/costs/expenseFxFact';
import { exactCostsCivilDay } from '../../components/Budget/exactCostsCivilDay';
import { useTranslation } from '../../i18n';
import { FinancialTransferFlow } from './FinancialTransferFlow';
import type { FinancialProposalSelection } from './paymentProposalReviewSession';
/** Captured proposal facts only: no live quote, guessed currency or post-decision freshness claim. */
export function FinancialProposalDetails({
  selection,
  person,
}: {
  selection: FinancialProposalSelection;
  person: (id: string) => string;
}) {
  const { t, locale } = useTranslation(),
    key = (part: string) => t('costs.paymentReview.' + part),
    day = (value: string | null) => exactCostsCivilDay(value, locale, t('costs.exact.undated'));
  const p = selection.proposal;
  if (selection.kind === 'settlement') {
    const b = selection.proposal.original_business,
      currency = b.money.currency;
    return (
      <section aria-label={key('details')} className="min-w-0 space-y-3 break-words">
        <h3 className="font-semibold">{key(b.mode === 'all' ? 'proposedAll' : 'proposedTransfer')}</h3>
        <p>
          {t('costs.planningGovernance.author')}: {person(p.author_person_id)}
        </p>
        {currency ? (
          <ul className="space-y-2">
            {b.transfers.map((transfer) => (
              <li key={transfer.from_person_id + ':' + transfer.to_person_id}>
                <FinancialTransferFlow from={person(transfer.from_person_id)} to={person(transfer.to_person_id)} />:{' '}
                <bdi dir="ltr" className="break-all tabular-nums">
                  {minorToDecimal(transfer.amount_minor, currency.minor_unit)} {currency.currency_code}
                </bdi>
              </li>
            ))}
          </ul>
        ) : (
          <p>{key('settlementMissing')}</p>
        )}
        {!b.transfers.length && <p>{key('noTransfers')}</p>}
        <p>
          {t('budget.table.date')}: {day(b.metadata.settled_on)}
        </p>
        {b.metadata.note && <p className="whitespace-pre-wrap">{b.metadata.note}</p>}
        <p>{key('settlementHelp')}</p>
      </section>
    );
  }
  const q = selection.proposal,
    b = q.original_business,
    d = b.desired,
    prior = q.current_state;
  const replacement = d?.fx_selection.mode === 'replace' ? d.fx_selection : null;
  const converted = replacement
    ? calculateExpenseFxMinor(
        decimalToMinor(d!.amount, replacement.source.minor_unit).toString(),
        replacement.source,
        replacement.target,
        replacement.rate
      )
    : null;
  return (
    <section aria-label={key('details')} className="min-w-0 space-y-3 break-words">
      <h3 className="font-semibold">
        {key(b.action === 'delete' ? 'proposedRemove' : b.action === 'replace' ? 'proposedChange' : 'proposedNew')}
      </h3>
      <p>
        {t('costs.planningGovernance.author')}: {person(p.author_person_id)}
      </p>
      {d ? (
        <>
          <p>
            <FinancialTransferFlow from={person(d.from_person_id)} to={person(d.to_person_id)} />
          </p>
          <p className="font-semibold">
            <bdi dir="ltr" className="break-all tabular-nums">
              {d.amount}
              {replacement ? ' ' + replacement.source.currency_code : ''}
            </bdi>
            {!replacement && <> {key('originalCurrency')}</>}
          </p>
          <p>
            {converted ? (
              <>
                {key('converted')}:{' '}
                <bdi dir="ltr" className="break-all tabular-nums">
                  {minorToDecimal(converted.amount_minor, converted.minor_unit)} {converted.currency_code}
                </bdi>
              </>
            ) : (
              key('preserve')
            )}
          </p>
          {replacement && (
            <p>
              {t('costs.exact.recordedConversion')}:{' '}
              <bdi dir="ltr" className="break-all">
                1 {replacement.source.currency_code} = {replacement.rate} {replacement.target.currency_code}
              </bdi>{' '}
              ·{' '}
              {t(
                'costs.exact.' +
                  (replacement.provenance.kind === 'manual'
                    ? 'manualRate'
                    : replacement.provenance.kind === 'provider'
                      ? 'providerRate'
                      : 'sameCurrency')
              )}
            </p>
          )}
          <p>
            {t('budget.table.date')}: {day(d.settled_on)}
          </p>
          {d.note && <p className="whitespace-pre-wrap">{d.note}</p>}
        </>
      ) : (
        <p>{key('deleteHelp')}</p>
      )}
      {prior && (
        <div className="space-y-1 rounded-lg border border-edge p-3">
          <p>{key('loadedPayment')}</p>
          <p>
            <FinancialTransferFlow from={person(prior.from_person_id)} to={person(prior.to_person_id)} />:{' '}
            <bdi dir="ltr" className="break-all tabular-nums">
              {prior.source.amount}
              {prior.source.currency_code ? ' ' + prior.source.currency_code : ''}
            </bdi>
            {!prior.source.currency_code && <> {key('currencyUnknown')}</>}
          </p>
          <p>{day(prior.settled_on)}</p>
        </div>
      )}
      <p>{key('paymentHelp')}</p>
    </section>
  );
}

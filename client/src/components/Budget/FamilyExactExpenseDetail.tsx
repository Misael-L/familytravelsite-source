import { minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import { Wallet } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from '../../i18n';
import type { BudgetItemReceipt, ExactBudgetItem } from '../../types';
import { DialogButton, DialogFooter, DialogHeader, DialogShell, DialogTile, NEUTRAL_TINT } from '../shared/DialogShell';
import { catMeta } from './costsCategories';
import { exactCostsCivilDay } from './exactCostsCivilDay';
import { recordedCostsConversion } from './exactCostsReadModel';
export function FamilyExactExpenseDetail({
  row,
  person,
  onClose,
  onReceipt,
  onEdit,
  onDelete,
}: {
  row: ExactBudgetItem;
  person: (id: string) => string;
  onClose: () => void;
  onReceipt: (receipts: BudgetItemReceipt[], index: number) => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const label = useId(),
    { t, locale } = useTranslation(),
    s = row.family_exact.state,
    fx = row.family_exact.fx,
    c = recordedCostsConversion(row),
    amount = (n: string) => minorToDecimal(n, s.currency_minor_unit) + ' ' + s.currency_code;
  return (
    <DialogShell
      labelledBy={label}
      width="editor"
      onClose={onClose}
      header={
        <DialogHeader
          labelId={label}
          title={t('costs.exact.detailTitle')}
          sub={s.name}
          subWraps
          onClose={onClose}
          tile={
            <DialogTile>
              <Wallet aria-hidden />
            </DialogTile>
          }
          tint={NEUTRAL_TINT}
        />
      }
      footer={
        <DialogFooter>
          <DialogButton onClick={onClose}>{t('common.close')}</DialogButton>
          {onDelete && <DialogButton onClick={onDelete}>{t('costs.exact.removeExpense')}</DialogButton>}
          {onEdit && (
            <DialogButton variant="primary" onClick={onEdit}>
              {t('costs.editExpense')}
            </DialogButton>
          )}
        </DialogFooter>
      }
    >
      <dl className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <dt>{t('costs.exact.amount')}</dt>
          <dd className="break-all font-semibold tabular-nums">
            <bdi dir="ltr">{amount(s.total_minor)}</bdi>
          </dd>
        </div>
        <div>
          <dt>{t('budget.category')}</dt>
          <dd>{t(catMeta(s.category).labelKey)}</dd>
        </div>
        <div>
          <dt>{t('budget.table.date')}</dt>
          <dd>{exactCostsCivilDay(s.expense_date, locale, t('costs.exact.undated'))}</dd>
        </div>
        <div>
          <dt>{t('costs.exact.split')}</dt>
          <dd>
            {s.split_mode === 'equal'
              ? t('costs.exact.equally')
              : s.split_mode === 'custom'
                ? t('costs.exact.custom')
                : s.split_mode === 'ticket'
                  ? t('costs.exact.byItems')
                  : t('costs.exact.unallocated')}
          </dd>
        </div>
      </dl>
      {s.note && (
        <section aria-label={t('costs.exact.expenseNote')}>
          <h3 className="font-semibold">{t('budget.table.note')}</h3>
          <p className="whitespace-pre-wrap break-words">{s.note}</p>
        </section>
      )}
      <section aria-label={t('costs.exact.savedConversion')}>
        <h3 className="font-semibold">{t('costs.exact.recordedConversion')}</h3>
        {c ? (
          <>
            <p className="break-all">
              <bdi dir="ltr">
                1 {s.currency_code} = {c.rate} {c.currency}
              </bdi>
            </p>
            <p className="break-all">
              {t('costs.exact.convertedTotal')}{' '}
              <bdi dir="ltr" className="inline-block max-w-full">
                {c.amount} <span className="whitespace-nowrap">{c.currency}</span>
              </bdi>
            </p>
            <p>
              {fx.provenance.kind === 'provider'
                ? t('costs.exact.providerRate')
                : fx.provenance.kind === 'manual'
                  ? t('costs.exact.manualRate')
                  : t('costs.exact.sameCurrency')}
            </p>
          </>
        ) : (
          <p>{t('costs.exact.conversionUnknownSentence')}</p>
        )}
      </section>
      <section aria-label={t('costs.exact.payers')}>
        <h3 className="font-semibold">{t('costs.exact.paidBy')}</h3>
        {s.payers.length ? (
          <ul className="space-y-2">
            {s.payers.map((p) => (
              <li key={p.person_id} className="flex min-w-0 justify-between gap-3">
                <span className="break-words">{person(p.person_id)}</span>
                <span className="break-all tabular-nums">
                  <bdi dir="ltr">{amount(p.amount_minor)}</bdi>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t('costs.exact.nobodyPaid')}</p>
        )}
      </section>
      <section aria-label={t('costs.exact.shares')}>
        <h3 className="font-semibold">{t('costs.exact.participants')}</h3>
        {s.shares.length ? (
          <ul className="space-y-2">
            {s.shares.map((p) => (
              <li key={p.person_id} className="flex min-w-0 justify-between gap-3">
                <span className="break-words">{person(p.person_id)}</span>
                <span className="break-all tabular-nums">
                  <bdi dir="ltr">{amount(p.effective_minor)}</bdi>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t('costs.exact.noShares')}</p>
        )}
      </section>
      {s.items.length > 0 && (
        <section aria-label={t('costs.exact.items')}>
          <h3 className="font-semibold">{t('costs.exact.items')}</h3>
          <ul className="space-y-3">
            {s.items.map((i) => (
              <li key={i.id}>
                <p className="break-words font-medium">{i.name}</p>
                <p className="break-all tabular-nums">
                  <bdi dir="ltr">{amount(i.amount_minor)}</bdi>
                </p>
                <p className="break-words">{i.person_ids.map(person).join(', ') || t('costs.exact.unallocated')}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      {s.reservation_id && <p>{t('costs.exact.bookingLinked')}</p>}
      <section aria-label={t('costs.exact.expenseReceipts')}>
        <h3 className="font-semibold">{t('costs.exact.receipts')}</h3>
        {row.receipts?.length ? (
          <ul>
            {row.receipts.map((r, i) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => onReceipt(row.receipts ?? [], i)}
                  className="max-w-full break-all py-2 text-start underline"
                >
                  {r.original_name}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t('costs.exact.noReceipts')}</p>
        )}
      </section>
    </DialogShell>
  );
}

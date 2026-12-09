import { ChevronDown } from 'lucide-react';
import { Fragment, useState, type ReactNode } from 'react';
import { useTranslation } from '../../i18n';
import type { ExactBudgetItem } from '../../types';
import { catMeta } from './costsCategories';
import { exactCostsCivilDay } from './exactCostsCivilDay';
import { exactCostsTableGroups, exactSourceTotals } from './exactCostsReadModel';

/** Display-only state. The owning Explorer checks current scope/head/private lifetime for every interaction. */
export function FamilyExactCostsTable({
  rows,
  person,
  actions,
  interact,
  expanded,
}: {
  rows: readonly ExactBudgetItem[];
  person: (id: string) => string;
  actions: (row: ExactBudgetItem) => ReactNode;
  interact: (work: () => void) => void;
  expanded?: (row: ExactBudgetItem) => ReactNode;
}) {
  const { t, locale } = useTranslation();
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const totals = (values: ReturnType<typeof exactSourceTotals>) => (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 font-semibold tabular-nums">
      {values.map((value) => (
        <li key={value.currency}>
          <bdi dir="ltr">
            {value.amount} {value.currency}
          </bdi>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="space-y-2">
      <p className="text-xs text-content-muted">{t('costs.exact.tableHelp')}</p>
      <div
        role="region"
        aria-label={t('costs.exact.table')}
        tabIndex={0}
        className="max-w-full overflow-x-auto rounded-xl border border-edge"
      >
        <table className="w-full min-w-[640px] text-start text-sm">
          <caption className="sr-only">{t('costs.exact.tableCaption')}</caption>
          <thead>
            <tr>
              {[
                'costs.exact.expense',
                'budget.table.date',
                'costs.exact.amount',
                'costs.exact.paidBy',
                'costs.exact.receipts',
                'costs.exact.actions',
              ].map((label) => (
                <th scope="col" key={label} className="p-3 text-start">
                  {t(label)}
                </th>
              ))}
            </tr>
          </thead>
          {exactCostsTableGroups(rows).map((group) => {
            const meta = catMeta(group.category),
              open = !collapsed.has(group.category);
            return (
              <tbody key={group.category}>
                <tr>
                  <th scope="rowgroup" colSpan={6} className="bg-surface-secondary p-3 text-start">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        aria-expanded={open}
                        aria-label={t('costs.exact.toggleCategory', { category: t(meta.labelKey) })}
                        className="inline-flex items-center gap-2 rounded-lg px-2 py-1"
                        onClick={() =>
                          interact(() =>
                            setCollapsed((previous) => {
                              const next = new Set(previous);
                              if (next.has(group.category)) next.delete(group.category);
                              else next.add(group.category);
                              return next;
                            })
                          )
                        }
                      >
                        <ChevronDown aria-hidden size={16} className={open ? '' : '-rotate-90'} />
                        <meta.Icon aria-hidden size={16} style={{ color: meta.color }} />
                        <span>{t(meta.labelKey)}</span>
                        <span className="text-xs font-normal">
                          {t('costs.expensesCount', { count: group.rows.length })}
                        </span>
                      </button>
                      {totals(group.totals)}
                    </div>
                  </th>
                </tr>
                {open &&
                  group.rows.map((row) => {
                    const extra = expanded?.(row);
                    return (
                      <Fragment key={row.family_exact.state.id}>
                        <tr className="border-t border-edge">
                          <th scope="row" className="max-w-64 break-words p-3 text-start font-medium">
                            {row.name}
                          </th>
                          <td className="p-3">
                            {exactCostsCivilDay(row.expense_date ?? null, locale, t('costs.exact.undated'))}
                          </td>
                          <td className="p-3 tabular-nums">
                            <bdi dir="ltr">
                              {row.total_price} {row.currency}
                            </bdi>
                          </td>
                          <td className="max-w-48 break-words p-3">
                            {row.family_exact.state.payers.map((p) => person(p.person_id)).join(', ') ||
                              t('costs.exact.nobody')}
                          </td>
                          <td className="p-3">{row.receipts?.length ?? 0}</td>
                          <td className="p-3">{actions(row)}</td>
                        </tr>
                        {extra ? (
                          <tr>
                            <td colSpan={6} className="p-3">
                              {extra}
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
              </tbody>
            );
          })}
          <tfoot>
            <tr className="border-t border-edge bg-surface-secondary">
              <th scope="row" colSpan={2} className="p-3 text-start">
                <span>{t('costs.exact.filteredExpenses')}</span>
                <span className="ms-2 text-xs font-normal">{t('costs.expensesCount', { count: rows.length })}</span>
              </th>
              <td colSpan={4} className="p-3">
                {totals(exactSourceTotals(rows))}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

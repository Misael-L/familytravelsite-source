import type { ExpensePlanningDeleteBusinessContext } from '@family/backend/lib/costs/expensePlanningDeleteCommand';
import { useTranslation } from '../../i18n';
/** Frozen saved planning metadata belongs to the removal being reviewed. */
export function ExpenseRemovalPlanningDetails({ context }: { context?: ExpensePlanningDeleteBusinessContext }) {
  const { t } = useTranslation();
  if (!context) return null;
  const desired = context.planning.desired;
  return (
    <section className="min-w-0 space-y-2 rounded-xl border border-edge p-3" aria-label={t('costs.planning.title')}>
      <h4 className="font-semibold">{t('costs.planning.title')}</h4>
      <dl className="grid grid-cols-2 gap-3">
        {(['person_count', 'day_count'] as const).map((k, i) => (
          <div key={k}>
            <dt className="text-sm text-content-muted">{t('budget.table.' + (i ? 'days' : 'persons'))}</dt>
            <dd>
              <bdi dir="ltr">{desired[k] ?? '—'}</bdi>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

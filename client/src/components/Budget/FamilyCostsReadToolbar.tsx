import { useTranslation } from '../../i18n';
import { catMeta, COST_CATEGORY_LIST } from './costsCategories';
import { exactCostsCivilDay } from './exactCostsCivilDay';
import {
  emptyCostsReadFilters,
  exactCostsDays,
  type CostsReadFilters,
  type ExactCostsReadModel,
  type filterExactCosts,
} from './exactCostsReadModel';
const CONTROL = 'min-w-0 rounded-lg border border-edge bg-surface-input px-3 py-2';
const BUTTON = 'rounded-lg border border-edge px-3 py-2 text-sm disabled:opacity-40';
export function FamilyCostsReadToolbar({
  model,
  visible,
  filters,
  view,
  onFilters,
  onView,
  onExport,
}: {
  model: ExactCostsReadModel;
  visible: ReturnType<typeof filterExactCosts>;
  filters: CostsReadFilters;
  view: 'list' | 'table';
  onFilters: (filters: CostsReadFilters) => void;
  onView: (view: 'list' | 'table') => void;
  onExport: () => void;
}) {
  const { t, locale } = useTranslation(),
    categories = COST_CATEGORY_LIST.filter((c) => model.rows.some((r) => catMeta(r.category).key === c.key)),
    set = <K extends keyof CostsReadFilters>(key: K, value: CostsReadFilters[K]) =>
      onFilters({ ...filters, [key]: value }),
    dayLabel = (day: string) => exactCostsCivilDay(day, locale, t('costs.exact.undated'));
  return (
    <section aria-label={t('costs.exact.filters')} className="space-y-3 rounded-xl bg-surface-secondary p-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          {t('costs.exact.search')}
          <input
            className={CONTROL}
            type="search"
            value={filters.query}
            onChange={(e) => set('query', e.target.value)}
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          {t('costs.exact.whose')}
          <select
            className={CONTROL}
            value={filters.owner}
            onChange={(e) => set('owner', e.target.value as CostsReadFilters['owner'])}
          >
            <option value="all">{t('costs.exact.all')}</option>
            <option value="mine">{t('costs.filter.mine')}</option>
            <option value="owed">{t('costs.filter.owed')}</option>
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          {t('budget.category')}
          <select className={CONTROL} value={filters.category} onChange={(e) => set('category', e.target.value)}>
            <option value="">{t('costs.filter.allCategories')}</option>
            {categories.map((c) => (
              <option key={c.key} value={c.key}>
                {t(c.labelKey)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          {t('costs.exact.day')}
          <select className={CONTROL} value={filters.day} onChange={(e) => set('day', e.target.value)}>
            <option value="">{t('costs.filter.allDays')}</option>
            {exactCostsDays(model).map((day) => (
              <option key={day} value={day}>
                {dayLabel(day)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BUTTON} onClick={() => onFilters(emptyCostsReadFilters())}>
          {t('costs.exact.reset')}
        </button>
        <div role="group" aria-label={t('costs.exact.view')} className="flex gap-1">
          {(['list', 'table'] as const).map((v) => (
            <button
              key={v}
              type="button"
              className={BUTTON + ' aria-pressed:bg-surface-card aria-pressed:font-semibold aria-pressed:shadow-sm'}
              aria-pressed={view === v}
              onClick={() => onView(v)}
            >
              {t('costs.view.' + v)}
            </button>
          ))}
        </div>
        <button type="button" className={BUTTON} disabled={!model.rows.length} onClick={onExport}>
          {t('costs.exact.export')}
        </button>
      </div>
      <p className="text-xs text-content-muted">{t('costs.exact.exportHelp')}</p>
      <p role="status" className="text-sm">
        {t('costs.exact.visibleRows', {
          visible: visible.rows.length,
          total: model.rows.length,
          count: model.rows.length,
        })}
        {' · '}
        {t('costs.exact.paymentsCount', { count: visible.payments.length })}
      </p>
    </section>
  );
}

import { expensePlanningMetrics, planningCountInput } from '@family/backend/lib/costs/expensePlanning';
import { useId, useLayoutEffect } from 'react';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { useTranslation } from '../../i18n';
import { isNativeApp } from '../../native/platform';
import { checkedExpensePlanningEntry } from './expensePlanningJournal';
import { useExpensePlanningEditor, type PlanningEditorOwner } from './useExpensePlanningEditor';
const BUTTON = 'rounded-lg border border-edge px-3 py-2 text-sm disabled:opacity-40';
/** Inline, source-owned planning only; no legacy financial mutation or optimistic global cache. */
export function FamilyExpensePlanningEditor(
  props: PlanningEditorOwner & { onActiveChange?: (active: boolean) => void }
) {
  useLayoutEffect(() => {
    props.onActiveChange?.(true);
    return () => props.onActiveChange?.(false);
  }, [props.onActiveChange]);
  const { t } = useTranslation(),
    id = useId(),
    { offline } = useNetworkMode(),
    state = useExpensePlanningEditor(props);
  const key = (s: string) => t('costs.planning.' + s),
    disabled = state.busy || state.loading || state.expired,
    writeDisabled = disabled || offline || isNativeApp(),
    held = !!state.phase;
  let metrics: { per_person: string | null; per_day: string | null; per_person_day: string | null } | null = null,
    dirty = false;
  try {
    if (state.current) {
      const desired = {
        format: 'family.expense-planning-desired.v1' as const,
        person_count: planningCountInput(state.persons),
        day_count: planningCountInput(state.days),
      };
      const s = state.current.money.state;
      metrics = expensePlanningMetrics(s.total_minor, s.currency_minor_unit, desired, s.split_mode);
      dirty =
        desired.person_count !== state.current.planning.desired.person_count ||
        desired.day_count !== state.current.planning.desired.day_count;
    }
  } catch {
    /* Invalid draft input has no derived estimates. */
  }
  const run = (action: 'submit' | 'retry' | 'inspect' | 'cancel' | 'confirm' | 'withdraw') => () =>
    void state.action(action);
  return (
    <section className="min-w-0 space-y-3 rounded-xl border border-edge p-3" aria-label={key('title')}>
      {state.expired ? (
        <p role="status">{key('expired')}</p>
      ) : (
        <>
          <p className="text-sm text-content-muted">{key('help')}</p>
          {state.loading ? (
            <p role="status">{t('common.loading')}</p>
          ) : (
            <>
              {state.entries.length > 1 ? (
                <label className="block text-sm">
                  {key('history')}
                  <select
                    aria-label={key('history')}
                    disabled={disabled}
                    value={state.selected ?? ''}
                    onChange={(e) => state.select(e.target.value)}
                    className="ms-2 max-w-full rounded-lg border border-edge bg-surface-card p-2 text-content"
                  >
                    <option value="" disabled>
                      —
                    </option>
                    {state.entries.map((e) => (
                      <option key={e.id} value={e.id}>
                        {key(
                          checkedExpensePlanningEntry(e).phase === 'committed'
                            ? 'saved'
                            : checkedExpensePlanningEntry(e).phase === 'cancelled' ||
                                checkedExpensePlanningEntry(e).phase === 'withdrawn'
                              ? 'stopped'
                              : checkedExpensePlanningEntry(e).phase === 'prepared'
                                ? 'prepared'
                                : 'pending'
                        )}{' '}
                        · {checkedExpensePlanningEntry(e).original.command.context.desired.person_count ?? '—'} /{' '}
                        {checkedExpensePlanningEntry(e).original.command.context.desired.day_count ?? '—'}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void state.save();
                }}
                className="space-y-3"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {(['persons', 'days'] as const).map((field) => (
                    <label key={field} htmlFor={id + '-' + field} className="text-sm font-medium">
                      {t('budget.table.' + field)}
                      <input
                        id={id + '-' + field}
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={10}
                        disabled={disabled || held || !state.current || !state.current.money.authority.direct}
                        value={state[field]}
                        onChange={(e) => state.edit(field, e.target.value)}
                        className="mt-1 block w-full rounded-lg border border-edge bg-surface-card p-2 text-content disabled:opacity-60"
                      />
                    </label>
                  ))}
                </div>
                {dirty ? (
                  <p role="status" className="text-xs text-content-muted">
                    {key('draft')}
                  </p>
                ) : null}
                <dl className="grid min-w-0 grid-cols-1 gap-2 text-sm sm:grid-cols-3">
                  {(['per_person', 'per_day', 'per_person_day'] as const).map((metric, i) => (
                    <div key={metric} className="min-w-0">
                      <dt className="text-content-muted">
                        {t(['budget.table.perPerson', 'budget.table.perDay', 'budget.table.perPersonDay'][i])}
                      </dt>
                      <dd className="break-all tabular-nums">
                        <bdi dir="ltr">
                          {metrics?.[metric] !== null && metrics?.[metric] !== undefined
                            ? metrics[metric] + ' ' + state.current!.money.state.currency_code
                            : '—'}
                        </bdi>
                      </dd>
                    </div>
                  ))}
                </dl>
                {state.current && !state.current.money.authority.direct ? <p role="status">{key('readonly')}</p> : null}
                {state.phase ? (
                  <p role="status">
                    {key(
                      state.phase === 'committed'
                        ? 'saved'
                        : state.phase === 'cancelled' || state.phase === 'withdrawn'
                          ? 'stopped'
                          : state.phase === 'prepared'
                            ? 'prepared'
                            : state.phase === 'cancellation_pending'
                              ? 'cancellation_pending'
                              : 'pending'
                    )}
                  </p>
                ) : null}
                {state.notice ? <p role="status">{key(state.notice)}</p> : null}
                {offline ? <p role="status">{t('common.needsConnection')}</p> : null}
                {state.error ? (
                  <p role="alert" className="break-words text-red-600">
                    {key(state.error)}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {!held ? (
                    <>
                      <button
                        type="button"
                        className={BUTTON}
                        disabled={writeDisabled}
                        onClick={() => void state.load()}
                      >
                        {key(state.current ? 'refresh' : 'load')}
                      </button>
                      {state.current?.money.authority.direct ? (
                        <button type="submit" className={BUTTON} disabled={writeDisabled}>
                          {key('save')}
                        </button>
                      ) : null}
                    </>
                  ) : null}
                  {state.phase === 'prepared' ? (
                    <>
                      <button type="button" className={BUTTON} disabled={writeDisabled} onClick={run('submit')}>
                        {key('save')}
                      </button>
                      <button type="button" className={BUTTON} disabled={disabled} onClick={run('withdraw')}>
                        {key('withdraw')}
                      </button>
                    </>
                  ) : null}
                  {state.phase === 'attempted' || state.phase === 'cancellation_pending' ? (
                    <>
                      <button type="button" className={BUTTON} disabled={writeDisabled} onClick={run('inspect')}>
                        {key('check')}
                      </button>
                      {state.phase === 'attempted' ? (
                        <button type="button" className={BUTTON} disabled={writeDisabled} onClick={run('retry')}>
                          {key('retry')}
                        </button>
                      ) : null}
                      <button type="button" className={BUTTON} disabled={writeDisabled} onClick={run('cancel')}>
                        {key('stop')}
                      </button>
                    </>
                  ) : null}
                  {state.phase === 'committed' ? (
                    <button type="button" className={BUTTON} disabled={writeDisabled} onClick={run('confirm')}>
                      {key('refresh')}
                    </button>
                  ) : null}
                  {['committed', 'cancelled', 'withdrawn'].includes(state.phase ?? '') &&
                  !state.entries.some((e) => e.state === 'pending') ? (
                    <button type="button" className={BUTTON} disabled={disabled} onClick={state.another}>
                      {key('another')}
                    </button>
                  ) : null}
                </div>
              </form>
            </>
          )}
        </>
      )}
    </section>
  );
}

import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import { useId, useLayoutEffect } from 'react';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { useTranslation } from '../../i18n';
import { isNativeApp } from '../../native/platform';
import { checkedPlanningGovernanceEntry } from './planningGovernanceJournal';
import type { PlanningEditorOwner } from './useExpensePlanningEditor';
import { usePlanningGovernancePanel } from './usePlanningGovernancePanel';
const BUTTON = 'rounded-lg border border-edge px-3 py-2 text-sm disabled:opacity-40';
export function FamilyPlanningGovernancePanel(
  props: PlanningEditorOwner & { personName?: (id: string) => string; onActiveChange?: (active: boolean) => void }
) {
  useLayoutEffect(() => {
    props.onActiveChange?.(true);
    return () => props.onActiveChange?.(false);
  }, [props.onActiveChange]);
  const { t } = useTranslation(),
    id = useId(),
    { offline } = useNetworkMode(),
    state = usePlanningGovernancePanel(props),
    key = (s: string) => t('costs.planningGovernance.' + s),
    base = (s: string) => t('costs.planning.' + s),
    disabled = state.busy || state.loading || state.expired,
    remoteDisabled = disabled || offline || isNativeApp(),
    decisionDisabled = remoteDisabled || !state.canStart || state.locked,
    detail = state.detail,
    rows = state.list?.pending.filter((p) => p.expense_id === props.expense.id) ?? [],
    checked = state.original,
    originalBusiness = checked
      ? checked.command.kind === 'propose'
        ? checked.command.context.business
        : checked.proposal!.original_business
      : null,
    changed =
      !!detail &&
      (detail.current_planning === null ||
        expenseIdentity(detail.current_planning) !== expenseIdentity(detail.original_business.planning) ||
        expenseIdentity(detail.original_business.financial.state) !== expenseIdentity(props.expense));
  const phaseLabel = (phase: string) =>
    ['proposed', 'committed', 'superseded'].includes(phase)
      ? key(phase === 'proposed' ? 'submitted' : phase === 'committed' ? 'decided' : 'superseded')
      : base(
          phase === 'cancelled' || phase === 'withdrawn'
            ? 'stopped'
            : phase === 'prepared'
              ? 'prepared'
              : phase === 'cancellation_pending'
                ? 'cancellation_pending'
                : 'pending'
        );
  const act = (action: 'submit' | 'retry' | 'inspect' | 'cancel' | 'confirm' | 'withdraw') => () =>
    void state.action(action);
  const counts = (label: string, persons: number | null, days: number | null) => (
    <div className="min-w-0">
      <dt className="text-sm text-content-muted">{label}</dt>
      <dd className="flex flex-wrap gap-3 text-sm">
        <span>
          {t('budget.table.persons')}: <bdi dir="ltr">{persons ?? '—'}</bdi>
        </span>
        <span>
          {t('budget.table.days')}: <bdi dir="ltr">{days ?? '—'}</bdi>
        </span>
      </dd>
    </div>
  );
  return (
    <section className="min-w-0 space-y-4 rounded-xl border border-edge p-3" aria-label={key('title')}>
      {state.expired ? (
        <p role="status">{base('expired')}</p>
      ) : (
        <>
          <p className="text-sm text-content-muted">{key('help')}</p>
          {state.loading ? (
            <p role="status">{t('common.loading')}</p>
          ) : (
            <>
              {state.entries.length > 0 ? (
                <div className="space-y-2">
                  <label className="block text-sm" htmlFor={id + '-history'}>
                    {key('history')}
                  </label>
                  <select
                    id={id + '-history'}
                    className="block max-w-full rounded-lg border border-edge bg-surface-card p-2 text-sm text-content"
                    disabled={disabled}
                    value={state.selected ?? ''}
                    onChange={(e) => state.select(e.target.value)}
                  >
                    <option value="" disabled>
                      —
                    </option>
                    {state.entries.map((e, i) => {
                      const saved = checkedPlanningGovernanceEntry(e);
                      return (
                        <option key={e.id} value={e.id}>
                          {i + 1}.{' '}
                          {key(
                            saved.original.command.kind === 'propose'
                              ? 'requestProposal'
                              : saved.original.command.kind === 'review'
                                ? 'requestReview'
                                : 'requestWithdrawal'
                          )}{' '}
                          · {phaseLabel(saved.phase)}
                        </option>
                      );
                    })}
                  </select>
                </div>
              ) : null}
              {state.phase ? (
                <div className="space-y-2 rounded-lg bg-surface p-3">
                  <p role="status">{phaseLabel(state.phase)}</p>
                  {originalBusiness ? (
                    <dl>
                      {counts(
                        key('requested'),
                        originalBusiness.desired.person_count,
                        originalBusiness.desired.day_count
                      )}
                    </dl>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    {state.phase === 'prepared' ? (
                      <>
                        <button type="button" className={BUTTON} disabled={remoteDisabled} onClick={act('submit')}>
                          {key('send')}
                        </button>
                        <button type="button" className={BUTTON} disabled={disabled} onClick={act('withdraw')}>
                          {key('discard')}
                        </button>
                      </>
                    ) : null}
                    {state.phase === 'attempted' || state.phase === 'cancellation_pending' ? (
                      <>
                        <button type="button" className={BUTTON} disabled={remoteDisabled} onClick={act('inspect')}>
                          {base('check')}
                        </button>
                        {state.phase === 'attempted' ? (
                          <button type="button" className={BUTTON} disabled={remoteDisabled} onClick={act('retry')}>
                            {base('retry')}
                          </button>
                        ) : null}
                        <button type="button" className={BUTTON} disabled={remoteDisabled} onClick={act('cancel')}>
                          {base('stop')}
                        </button>
                      </>
                    ) : null}
                    {['proposed', 'committed', 'superseded'].includes(state.phase) ? (
                      <button type="button" className={BUTTON} disabled={remoteDisabled} onClick={act('confirm')}>
                        {key('refresh')}
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {state.blocked ? <p role="status">{key('blocked')}</p> : null}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={BUTTON}
                  disabled={remoteDisabled || !state.canStart}
                  onClick={() => void state.loadForm()}
                >
                  {key('loadForm')}
                </button>
                <button
                  type="button"
                  className={BUTTON}
                  disabled={remoteDisabled}
                  onClick={() => void state.loadList()}
                >
                  {key('list')}
                </button>
              </div>
              {state.context ? (
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void state.propose();
                  }}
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
                          className="mt-1 block w-full rounded-lg border border-edge bg-surface-card p-2 text-content disabled:opacity-60"
                          disabled={decisionDisabled}
                          value={state[field]}
                          onChange={(e) => state.edit(field, e.target.value)}
                        />
                      </label>
                    ))}
                  </div>
                  <button type="submit" className={BUTTON} disabled={decisionDisabled}>
                    {key('submit')}
                  </button>
                </form>
              ) : null}
              {state.list ? (
                <div className="space-y-2">
                  {rows.length ? (
                    <>
                      <label htmlFor={id + '-proposal'} className="block text-sm">
                        {key('proposal')}
                      </label>
                      <div className="flex min-w-0 flex-wrap gap-2">
                        <select
                          id={id + '-proposal'}
                          className="min-w-0 max-w-full rounded-lg border border-edge bg-surface-card p-2 text-sm text-content"
                          disabled={disabled}
                          value={state.proposalId}
                          onChange={(e) => state.selectProposal(e.target.value)}
                        >
                          <option value="" disabled>
                            —
                          </option>
                          {rows.map((p, i) => (
                            <option key={p.proposal_id} value={p.proposal_id}>
                              {key('proposal')} {i + 1}
                              {props.personName ? ' · ' + props.personName(p.author_person_id) : ''}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className={BUTTON}
                          disabled={remoteDisabled || !state.canStart || !state.proposalId}
                          onClick={() => void state.openProposal()}
                        >
                          {key('open')}
                        </button>
                      </div>
                    </>
                  ) : (
                    <p role="status">{key('empty')}</p>
                  )}
                </div>
              ) : null}
              {detail ? (
                <section className="min-w-0 space-y-3 border-t border-edge pt-3" aria-label={key('proposal')}>
                  <p role="status">
                    {key(
                      'status' +
                        (detail.resolution === null
                          ? 'Pending'
                          : detail.resolution === 'approved'
                            ? 'Approved'
                            : detail.resolution === 'rejected'
                              ? 'Rejected'
                              : 'Withdrawn')
                    )}
                  </p>
                  {props.personName ? (
                    <p className="break-words text-sm">
                      {key('author')}: {props.personName(detail.author_person_id)}
                    </p>
                  ) : null}
                  <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
                    {counts(
                      key('proposedCounts'),
                      detail.original_business.desired.person_count,
                      detail.original_business.desired.day_count
                    )}
                    {detail.current_planning ? (
                      counts(
                        key('currentCounts'),
                        detail.current_planning.desired.person_count,
                        detail.current_planning.desired.day_count
                      )
                    ) : (
                      <div>
                        <dt className="text-sm text-content-muted">{key('currentCounts')}</dt>
                        <dd>{key('missing')}</dd>
                      </div>
                    )}
                  </dl>
                  {detail.resolution_note !== null ? (
                    <p className="whitespace-pre-wrap break-words text-sm">
                      {key('noteSaved')}: {detail.resolution_note}
                    </p>
                  ) : null}
                  {detail.resolution === null ? (
                    <>
                      {changed ? (
                        <p role="status" className="text-sm">
                          {key('changed')}
                        </p>
                      ) : null}
                      {detail.can_review ? (
                        <form
                          className="space-y-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!changed) void state.decide('approve');
                          }}
                        >
                          <label htmlFor={id + '-note'} className="block text-sm">
                            {key('note')}
                          </label>
                          <textarea
                            id={id + '-note'}
                            maxLength={5000}
                            className="block min-h-20 w-full rounded-lg border border-edge bg-surface-card p-2 text-sm text-content"
                            disabled={decisionDisabled}
                            value={state.note}
                            onChange={(e) => state.edit('note', e.target.value)}
                          />
                          <div className="flex flex-wrap gap-2">
                            <button type="submit" className={BUTTON} disabled={decisionDisabled || changed}>
                              {key('approve')}
                            </button>
                            <button
                              type="button"
                              className={BUTTON}
                              disabled={decisionDisabled}
                              onClick={() => void state.decide('reject')}
                            >
                              {key('reject')}
                            </button>
                          </div>
                        </form>
                      ) : null}
                      {detail.author_person_id === detail.scope.person_id ? (
                        <button
                          type="button"
                          className={BUTTON}
                          disabled={decisionDisabled}
                          onClick={() => void state.decide('withdraw')}
                        >
                          {key('withdraw')}
                        </button>
                      ) : null}
                    </>
                  ) : null}
                </section>
              ) : null}
              {state.notice ? <p role="status">{base(state.notice)}</p> : null}
              {offline ? <p role="status">{t('common.needsConnection')}</p> : null}
              {state.error ? (
                <p role="alert" className="break-words text-red-600">
                  {base(state.error)}
                </p>
              ) : null}
            </>
          )}
        </>
      )}
    </section>
  );
}

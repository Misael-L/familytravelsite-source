import { minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import type { ExpensePlanningDeleteContext } from '@family/backend/lib/costs/expensePlanningDeleteContext';
import { Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { exactCostsCivilDay } from '../../components/Budget/exactCostsCivilDay';
import {
  DialogButton,
  DialogFooter,
  DialogHeader,
  DialogShell,
  DialogTile,
  NEUTRAL_TINT,
} from '../../components/shared/DialogShell';
import { useTranslation } from '../../i18n';
import { checkedExpenseEditBaseline, type ExpenseEditBaseline } from './existingExpenseForm';
import { ExpenseRemovalPlanningDetails } from './ExpenseRemovalPlanningDetails';
export type ExpenseDeletionDraft = {
  review(choice: 'direct' | 'propose'): Promise<unknown>;
  submit(): Promise<{ status: string }>;
};
type Publication = 'direct' | 'propose';
export function FamilyDeleteExpenseForm({
  baseline: raw,
  draft,
  allowed,
  planning,
  onClose,
  onSaved,
}: {
  baseline: ExpenseEditBaseline;
  draft: ExpenseDeletionDraft;
  planning?: ExpensePlanningDeleteContext;
  allowed: Publication[];
  onClose: () => void;
  onSaved: (status: 'committed' | 'proposed') => void;
}) {
  const { t, locale } = useTranslation(),
    key = (part: string, params?: Record<string, string | number>) => t('costs.expenseRemoval.' + part, params);
  const label = useId(),
    [baseline] = useState(() => checkedExpenseEditBaseline(raw)),
    [publication, setPublication] = useState<Publication>(allowed.includes('direct') ? 'direct' : 'propose'),
    [phase, setPhase] = useState<
      'editing' | 'reviewing' | 'reviewed' | 'sending' | 'held' | 'reviewfailed' | 'cancelled' | 'rejected'
    >('editing'),
    [problem, setProblem] = useState(''),
    locked = useRef(false),
    dispatching = useRef(false),
    s = baseline.entry.state,
    fx = baseline.entry.fx,
    busy = phase === 'reviewing' || phase === 'sending';
  const review = () => {
    if (locked.current || !allowed.includes(publication)) return;
    locked.current = true;
    setPhase('reviewing');
    void draft.review(publication).then(
      () => setPhase('reviewed'),
      () => {
        setPhase('reviewfailed');
        setProblem('reviewUnavailable');
      }
    );
  };
  const confirm = () => {
    if (phase !== 'reviewed' || dispatching.current) return;
    dispatching.current = true;
    setPhase('sending');
    void draft.submit().then(
      (result) => {
        if (result.status === 'committed' || result.status === 'proposed') {
          try {
            onSaved(result.status);
          } catch {
            setPhase('held');
            setProblem(result.status === 'proposed' ? 'refreshProposed' : 'refreshRemoved');
          }
        } else if (result.status === 'cancelled' || result.status === 'rejected') {
          setPhase(result.status);
          setProblem(result.status === 'cancelled' ? 'cancelled' : 'rejected');
        } else {
          setPhase('held');
          setProblem('unconfirmed');
        }
      },
      () => {
        setPhase('held');
        setProblem('unconfirmed');
      }
    );
  };
  return (
    <DialogShell
      labelledBy={label}
      width="editor"
      blocked={busy}
      onClose={onClose}
      header={
        <DialogHeader
          labelId={label}
          title={t('costs.exact.removeExpense')}
          sub={s.name}
          subWraps
          onClose={() => {
            if (!busy) onClose();
          }}
          tile={
            <DialogTile>
              <Trash2 aria-hidden />
            </DialogTile>
          }
          tint={NEUTRAL_TINT}
        />
      }
      footer={
        <DialogFooter>
          <DialogButton disabled={busy} onClick={onClose}>
            {t('common.close')}
          </DialogButton>
          {phase === 'editing' ? (
            <DialogButton variant="primary" disabled={!allowed.includes(publication)} onClick={review}>
              {key('review')}
            </DialogButton>
          ) : phase === 'reviewed' ? (
            <DialogButton variant="primary" onClick={confirm}>
              {publication === 'direct' ? t('costs.exact.removeExpense') : key('submitProposal')}
            </DialogButton>
          ) : busy ? (
            <span role="status">{key(phase === 'reviewing' ? 'checking' : 'sending')}</span>
          ) : null}
        </DialogFooter>
      }
    >
      <section aria-label={key('details')} className="min-w-0 space-y-4 break-words">
        <p className="font-semibold">
          <bdi dir="ltr" className="break-all tabular-nums">
            {minorToDecimal(s.total_minor, s.currency_minor_unit)} {s.currency_code}
          </bdi>
        </p>
        <p>{exactCostsCivilDay(s.expense_date, locale, t('costs.exact.undated'))}</p>
        <p className="break-words">
          {fx.target ? (
            <>
              {t('costs.exact.recordedConversion')}:{' '}
              <bdi dir="ltr" className="break-all">
                1 {fx.source.currency_code} = {fx.rate} {fx.target.currency_code}
              </bdi>
            </>
          ) : (
            t('costs.exact.conversionUnknownSentence')
          )}
        </p>
        <p>{key(publication === 'propose' ? 'proposalRemovalHelp' : 'removeHelp')}</p>
        {!!baseline.receipts.length && (
          <p>
            {key(publication === 'propose' ? 'proposalReceiptLinks' : 'receiptLinks', {
              count: baseline.receipts.length,
            })}
          </p>
        )}
        {s.reservation_id && <p>{key('bookingHelp')}</p>}
        <p>{key(publication === 'propose' ? 'proposalPaymentsHelp' : 'paymentsHelp')}</p>
        {allowed.length > 1 && (
          <label className="block">
            {key('mode')}
            <select
              aria-label={key('mode')}
              disabled={phase !== 'editing'}
              value={publication}
              onChange={(e) => {
                if (!locked.current) setPublication(e.target.value as Publication);
              }}
              className="mt-1 w-full rounded-lg border border-edge bg-surface-input px-3 py-2"
            >
              <option value="direct">{key('direct')}</option>
              <option value="propose">{key('propose')}</option>
            </select>
          </label>
        )}
        <ExpenseRemovalPlanningDetails context={planning} />
        {publication === 'propose' && <p>{key('proposalHelp')}</p>}
        {phase === 'reviewed' && (
          <p role="status">{publication === 'direct' ? key('confirmDirect') : key('confirmProposal')}</p>
        )}
        {phase === 'reviewfailed' && <p>{key('reviewFailed')}</p>}
        {problem && <p role="status">{key(problem)}</p>}
      </section>
    </DialogShell>
  );
}

import { ClipboardCheck } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import {
  DialogButton,
  DialogFooter,
  DialogHeader,
  DialogShell,
  DialogTile,
  NEUTRAL_TINT,
} from '../../components/shared/DialogShell';
import { useTranslation } from '../../i18n';
import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
import { costsPaymentGovernanceQualified } from './costsPaymentGovernanceQualification';
import { ExpenseFormLifetime } from './ExpenseFormLifetime';
import { FinancialProposalDetails } from './FinancialProposalDetails';
import { paymentRecoveryFailure } from './paymentOriginal';
import type {
  FinancialProposalChoice,
  FinancialProposalRow,
  FinancialProposalSelection,
  PaymentProposalReviewSession,
} from './paymentProposalReviewSession';
import { useFamilyPlannerController } from './plannerControllerContext';
import type { PlannerPaymentWorkspace } from './plannerPaymentWorkspacePort';
import { usePlannerPaymentWorkspace } from './usePlannerPaymentWorkspace';
export function FamilyPaymentProposalEntry({ tripId, onClose }: { tripId: number; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <ExpenseFormLifetime endedMessage={t('costs.paymentReview.ended')}>
      <Panel tripId={tripId} onClose={onClose} />
    </ExpenseFormLifetime>
  );
}
function Panel({ tripId, onClose }: { tripId: number; onClose: () => void }) {
  const { t } = useTranslation(),
    key = (part: string, params?: Record<string, string | number>) => t('costs.paymentReview.' + part, params);
  const owner = useFamilyPlannerController()?.owner,
    workspace = usePlannerPaymentWorkspace(tripId),
    label = useId();
  const [opening] = useState(() => ({
      owner,
      tripId,
      workspace,
      read: captureReadSession(),
      head: useTripStore.getState().familyCosts,
    })),
    [rows, setRows] = useState<FinancialProposalRow[]>([]),
    [selection, setSelection] = useState<FinancialProposalSelection | null>(null),
    [phase, setPhase] = useState<
      'loading' | 'idle' | 'selecting' | 'reviewing' | 'reviewed' | 'sending' | 'terminal' | 'held'
    >('loading'),
    [note, setNote] = useState(''),
    [choice, setChoice] = useState<FinancialProposalChoice | null>(null),
    [problem, setProblem] = useState(''),
    [message, setMessage] = useState(''),
    active = useRef<PaymentProposalReviewSession | null>(null),
    alive = useRef(false),
    flight = useRef(false);
  useEffect(() => {
    let stopped = false,
      session: PlannerPaymentWorkspace | undefined;
    alive.current = true;
    void (async () => {
      try {
        opening.read.assertCurrent();
        if (
          stopped ||
          owner !== opening.owner ||
          !costsPaymentGovernanceQualified() ||
          useTripStore.getState().familyCosts !== opening.head
        )
          throw paymentRecoveryFailure();
        session = await opening.workspace.open();
        opening.read.assertCurrent();
        if (stopped || !session.current()) throw paymentRecoveryFailure();
        const review = session.reviews();
        active.current = review;
        const value = await review.list();
        if (stopped || !session.current()) throw paymentRecoveryFailure();
        setRows(value);
        setPhase('idle');
      } catch {
        if (!stopped) {
          setProblem('loadFailed');
          setPhase('held');
        }
      }
    })();
    return () => {
      stopped = true;
      alive.current = false;
      active.current?.close();
      active.current = null;
      session?.close();
    };
  }, [opening, owner]);
  const busy = ['loading', 'selecting', 'reviewing', 'sending'].includes(phase);
  const person = (id: string) =>
    opening.head?.roster.find((p) => p.person_id === id)?.name ??
    opening.head?.people.find((p) => p.person_id === id)?.name ??
    t('costs.exact.traveler');
  const run = async (work: () => Promise<void>, failed: 'idle' | 'held') => {
    if (flight.current || !active.current) return;
    flight.current = true;
    setProblem('');
    try {
      await work();
    } catch {
      if (alive.current) {
        setProblem('failed');
        setPhase(failed);
      }
    } finally {
      flight.current = false;
    }
  };
  const select = (row: FinancialProposalRow) => {
    void run(async () => {
      setPhase('selecting');
      const value = await active.current!.select(row);
      if (!alive.current) return;
      setSelection(value);
      setNote('');
      setPhase('idle');
    }, 'idle');
  };
  const review = (action: FinancialProposalChoice['action']) => {
    if (!selection) return;
    const captured = selection,
      decision = { action, note: action === 'withdraw' ? null : note || null };
    void run(async () => {
      setPhase('reviewing');
      await active.current!.review(captured, decision);
      if (!alive.current) return;
      setChoice(decision);
      setPhase('reviewed');
    }, 'held');
  };
  const confirm = () => {
    if (phase !== 'reviewed') return;
    void run(async () => {
      setPhase('sending');
      const result = await active.current!.submit();
      if (!alive.current) return;
      const ack = result.outcome.acknowledgement;
      if (result.status === 'committed' && ack && 'decision' in ack) {
        setMessage(
          ack.decision === 'approved'
            ? 'approved'
            : ack.decision === 'rejected'
              ? 'rejected'
              : ack.decision === 'withdrawn'
                ? 'withdrawn'
                : 'submitted'
        );
        setPhase('terminal');
      } else if (result.status === 'cancelled' || result.status === 'superseded') {
        setMessage(result.status === 'cancelled' ? 'cancelled' : 'superseded');
        setPhase('terminal');
      } else {
        setProblem('uncertain');
        setPhase('held');
      }
    }, 'held');
  };
  const p = selection?.proposal,
    self = p?.author_person_id === p?.scope.person_id;
  if (owner !== opening.owner || tripId !== opening.tripId) return <p role="status">{key('ended')}</p>;
  return (
    <DialogShell
      labelledBy={label}
      width="editor"
      blocked={busy}
      onClose={onClose}
      header={
        <DialogHeader
          labelId={label}
          title={t('costs.exact.paymentProposals')}
          onClose={() => {
            if (!busy) onClose();
          }}
          tile={
            <DialogTile>
              <ClipboardCheck aria-hidden />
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
          {phase === 'reviewed' && choice && (
            <DialogButton variant="primary" onClick={confirm}>
              {choice.action === 'approve'
                ? key('confirmApprove')
                : choice.action === 'reject'
                  ? key('confirmReject')
                  : key('confirmWithdraw')}
            </DialogButton>
          )}
          {busy && (
            <span role="status">
              {phase === 'sending' ? key('saving') : phase === 'reviewing' ? key('checking') : key('loading')}
            </span>
          )}
        </DialogFooter>
      }
    >
      <div className="space-y-4">
        {!selection && (
          <>
            {!rows.length && phase === 'idle' && <p>{key('empty')}</p>}
            <ul className="space-y-2">
              {rows.map((row, index) => (
                <li key={row.kind + ':' + row.proposal_id}>
                  <DialogButton disabled={busy || phase === 'held'} onClick={() => select(row)}>
                    {key(rowLabel(row.label), { count: index + 1 })} · {person(row.author_person_id)}
                  </DialogButton>
                </li>
              ))}
            </ul>
          </>
        )}
        {selection && (
          <>
            <FinancialProposalDetails selection={selection} person={person} />
            {p?.resolution && (
              <p>{t('costs.planningGovernance.status' + p.resolution[0].toUpperCase() + p.resolution.slice(1))}</p>
            )}
            {phase === 'idle' && (
              <>
                {!self && (
                  <label className="block">
                    {t('costs.expenseReview.note')}
                    <textarea
                      aria-label={t('costs.planningGovernance.noteSaved')}
                      rows={3}
                      maxLength={20000}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-edge bg-surface-input px-3 py-2"
                    />
                  </label>
                )}
                <div className="flex flex-wrap gap-2">
                  <DialogButton
                    onClick={() => {
                      setSelection(null);
                      setProblem('');
                    }}
                  >
                    {key('back')}
                  </DialogButton>
                  {!p?.resolution && p?.can_review && !self && (
                    <>
                      <DialogButton onClick={() => review('approve')}>{key('reviewApprove')}</DialogButton>
                      <DialogButton onClick={() => review('reject')}>{key('reviewReject')}</DialogButton>
                    </>
                  )}
                  {!p?.resolution && self && (
                    <DialogButton onClick={() => review('withdraw')}>{key('reviewWithdraw')}</DialogButton>
                  )}
                </div>
                {!p?.resolution && !p?.can_review && !self && <p>{key('readOnly')}</p>}
              </>
            )}
            {phase === 'reviewed' && choice?.note && (
              <p className="whitespace-pre-wrap break-words">
                {t('costs.planningGovernance.noteSaved')}: {choice.note}
              </p>
            )}
            {phase === 'reviewed' && (
              <p role="status">
                {choice?.action === 'withdraw'
                  ? key('withdrawHelp')
                  : choice?.action === 'reject'
                    ? key('rejectHelp')
                    : key('approveHelp')}
              </p>
            )}
          </>
        )}
        {message && <p role="status">{key(message)}</p>}
        {problem && <p role="status">{key(problem)}</p>}
        {phase === 'held' && <p>{key('held')}</p>}
      </div>
    </DialogShell>
  );
}

/** Legacy workspace labels are presentation hints only; never display an unknown host string. */
function rowLabel(label: string): string {
  switch (label) {
    case 'New payment':
      return 'newRow';
    case 'Change payment':
      return 'changeRow';
    case 'Remove payment':
      return 'removeRow';
    case 'Settle all':
      return 'allRow';
    case 'Settle transfer':
      return 'transferRow';
    default:
      return 'row';
  }
}

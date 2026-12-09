import { ClipboardCheck, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { DialogButton, DialogFooter, DialogShell, DialogTile } from '../../components/shared/DialogShell';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { useTranslation } from '../../i18n';
import { captureReadSession } from '../../sync/readSession';
import { ExpenseFormLifetime } from './ExpenseFormLifetime';
import { expenseFxFailure } from './expenseFxOriginal';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { FxExpenseProposalDetails } from './FxExpenseProposalDetails';
import {
  createFxExpenseReviewSession,
  type FxExpenseReviewSession,
  type FxReviewRow,
  type FxReviewSelection,
} from './fxExpenseReviewSession';
import { useFamilyPlannerController } from './plannerControllerContext';
import { PlanningRemovalProposalDetails } from './PlanningRemovalProposalDetails';
import { usePlannerExpenseWorkspace } from './usePlannerExpenseWorkspace';

/** Explicit local FX cohort only. The same entry and dialog serve desktop and phone. */
type ReviewPerson = { id: number; username: string };
export type ExpenseReviewEntryControl = { open: boolean; blocked: boolean; onOpen(): void; onClose(): void };
export function FamilyFxExpenseReview({
  tripId,
  people,
  entry,
}: {
  tripId: number | string;
  people: ReviewPerson[];
  entry?: ExpenseReviewEntryControl;
}) {
  const controller = useFamilyPlannerController(),
    label = useId(),
    { t } = useTranslation(),
    { offline } = useNetworkMode();
  const [localOpen, setOpen] = useState(false),
    [busy, setBusy] = useState(false);
  const open = entry?.open ?? localOpen,
    key = (part: string) => t('costs.expenseReview.' + part);
  const p = controller?.publication;
  const available =
    !!p &&
    !!controller?.owner.expenseWorkspace &&
    p.layer === 'published' &&
    String(p.ids.register('trip', p.trip)) === String(tripId);
  if (!expenseFxRecoveryQualificationEnabled() || (!available && !open)) return null;
  const close = () => {
    if (!busy) {
      if (entry) entry.onClose();
      else setOpen(false);
    }
  };
  return (
    <>
      <div className="mb-3 flex justify-end">
        <DialogButton
          disabled={!available || offline || open || entry?.blocked}
          onClick={() => {
            if (!available || offline || open || entry?.blocked) return;
            if (entry) entry.onOpen();
            else setOpen(true);
          }}
        >
          {key('title')}
        </DialogButton>
      </div>
      {open && (
        <DialogShell
          labelledBy={label}
          width="editor"
          blocked={busy}
          onClose={close}
          header={
            <div className="flex items-center gap-3 bg-surface-secondary px-6 py-5">
              <DialogTile>
                <ClipboardCheck aria-hidden />
              </DialogTile>
              <h2 id={label} className="flex-1 text-xl font-semibold text-content">
                {key('title')}
              </h2>
              <button type="button" aria-label={key('close')} disabled={busy} onClick={close}>
                <X />
              </button>
            </div>
          }
          footer={
            <DialogFooter>
              <DialogButton disabled={busy} onClick={close}>
                {t('common.close')}
              </DialogButton>
            </DialogFooter>
          }
        >
          <ExpenseFormLifetime endedMessage={key('ended')}>
            <ReviewPanel key={String(tripId)} tripId={tripId} people={people} setBusy={setBusy} />
          </ExpenseFormLifetime>
        </DialogShell>
      )}
    </>
  );
}
function useReview(tripId: number | string, setBusy: (value: boolean) => void) {
  const workspace = usePlannerExpenseWorkspace(tripId),
    { offline } = useNetworkMode();
  const [opening] = useState(() => ({ open: workspace.open, read: captureReadSession() }));
  const [rows, setRows] = useState<FxReviewRow[]>([]),
    [selected, setSelected] = useState<FxReviewSelection | null>(null);
  const [loading, setLoading] = useState(true),
    [held, setHeld] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState('');
  const active = useRef<FxExpenseReviewSession | null>(null),
    live = useRef(false),
    flight = useRef(false);
  useEffect(() => {
    let stopped = false;
    live.current = true;
    setBusy(true);
    const check = () => {
      opening.read.assertCurrent();
      if (stopped) throw expenseFxFailure();
    };
    void opening
      .open()
      .then(async (ws) => {
        try {
          check();
          active.current = createFxExpenseReviewSession(ws, check);
          const list = await active.current.list();
          check();
          setRows(list);
        } catch (e) {
          ws.close();
          throw e;
        }
      })
      .catch(() => {
        if (!stopped) setError('loadFailed');
      })
      .finally(() => {
        if (!stopped) {
          setLoading(false);
          setBusy(false);
        }
      });
    return () => {
      stopped = true;
      live.current = false;
      active.current?.close();
      active.current = null;
      setBusy(false);
    };
  }, [opening, setBusy]);
  const run = async (work: (view: FxExpenseReviewSession) => Promise<void>) => {
    if (flight.current || !live.current || offline || !active.current?.current()) return;
    flight.current = true;
    setBusy(true);
    setLoading(true);
    setError('');
    try {
      await work(active.current);
    } catch {
      if (live.current) setError('failed');
    } finally {
      flight.current = false;
      if (live.current) {
        setHeld(active.current?.held() ?? true);
        setLoading(false);
        setBusy(false);
      }
    }
  };
  const current = () => live.current && active.current?.current() === true;
  return {
    rows,
    selected,
    loading,
    held,
    message,
    error,
    offline,
    current,
    select: (row: FxReviewRow) =>
      run(async (view) => {
        setSelected(null);
        const next = await view.select(row);
        if (current()) setSelected(next);
      }),
    reload: () =>
      run(async (view) => {
        setSelected(null);
        const list = await view.list();
        if (current()) setRows(list);
      }),
    withdraw: (note: string | null) =>
      run(async (view) => {
        if (!selected) throw expenseFxFailure();
        const result = await view.withdraw(selected, note);
        if (current()) setMessage(result.status === 'committed' ? 'withdrawn' : 'uncertain');
      }),
    decide: (accept: boolean, note: string | null) =>
      run(async (view) => {
        if (!selected) throw expenseFxFailure();
        const result = await view.decide(selected, accept, note);
        if (current()) setMessage(result.status === 'committed' ? (accept ? 'approved' : 'rejected') : 'uncertain');
      }),
  };
}
function ReviewPanel({
  tripId,
  people,
  setBusy,
}: {
  tripId: number | string;
  people: ReviewPerson[];
  setBusy: (value: boolean) => void;
}) {
  const controller = useFamilyPlannerController();
  // Names belong to this private view, and remain stable during its own publication pause.
  const [names] = useState(() => {
    const result = new Map<string, string>(),
      ids = controller?.owner.repository.knownViews()?.ids;
    for (const person of people) {
      try {
        if (ids) result.set(ids.uuid('person', person.id), person.username);
      } catch {
        /* Former travelers have an explicit fallback. */
      }
    }
    return result;
  });
  const { t } = useTranslation(),
    key = (part: string, params?: Record<string, string | number>) => t('costs.expenseReview.' + part, params);
  const m = useReview(tripId, setBusy),
    [note, setNote] = useState(''),
    noteId = useId();
  const planning = m.selected?.planningRemoval ? m.selected.planningProposal : null;
  const d = m.selected && !m.selected.planningRemoval ? m.selected.access : null,
    p = planning ?? d?.payload;
  const resolved = planning?.resolution?.decision ?? (!planning ? d?.payload.resolution : null),
    noteLimit = planning ? 2000 : 20000;
  const ready =
    !m.loading && !m.held && !m.offline && m.current() && new TextEncoder().encode(note).length <= noteLimit;
  const canDecide = !!p && p.resolution === null && p.can_review && (!!planning || !!d?.admission.commands) && ready;
  const canWithdraw = !!planning && planning.resolution === null && planning.can_withdraw && ready;
  return (
    <div className="flex flex-col gap-4 text-content">
      <p>{key('help')}</p>
      {m.offline && <p role="status">{t('common.needsConnection')}</p>}
      <DialogButton disabled={m.loading || m.held || m.offline} onClick={() => void m.reload()}>
        {key('reload')}
      </DialogButton>
      {!m.rows.length && !m.loading && !m.error && <p>{key('empty')}</p>}
      <nav aria-label={key('title')} className="flex flex-wrap gap-2">
        {m.rows.map((row, i) => (
          <DialogButton
            key={`${row.planningRemoval ? 'planning' : 'fx'}/${row.deletion}/${row.proposal_id}`}
            disabled={m.loading || m.held || m.offline}
            onClick={() => {
              setNote('');
              void m.select(row);
            }}
          >
            {key(row.deletion ? 'remove' : row.action === 'create' ? 'create' : 'change', { count: i + 1 })}
          </DialogButton>
        ))}
      </nav>
      {m.loading && <p role="status">{key('loading')}</p>}
      {p && (
        <>
          {planning ? (
            <PlanningRemovalProposalDetails proposal={planning} names={names} />
          ) : (
            d && <FxExpenseProposalDetails proposal={d.payload} names={names} />
          )}
          {p.resolution !== null && (
            <p role="status">
              {t(
                'costs.planningGovernance.status' +
                  (resolved === 'approved' ? 'Approved' : resolved === 'rejected' ? 'Rejected' : 'Withdrawn')
              )}
            </p>
          )}
          {!p.can_review && <p role="status">{key('readOnly')}</p>}
          <label htmlFor={noteId}>{key('note')}</label>
          <textarea
            id={noteId}
            value={note}
            maxLength={noteLimit}
            disabled={m.loading || m.held}
            onChange={(e) => setNote(e.target.value)}
            className="rounded-lg border border-edge bg-surface-input p-3"
          />
          <div className="flex flex-wrap gap-2">
            <DialogButton variant="primary" disabled={!canDecide} onClick={() => void m.decide(true, note || null)}>
              {key('approve')}
            </DialogButton>
            <DialogButton disabled={!canDecide} onClick={() => void m.decide(false, note || null)}>
              {key('reject')}
            </DialogButton>
            {planning?.can_withdraw && (
              <DialogButton disabled={!canWithdraw} onClick={() => void m.withdraw(note || null)}>
                {t('costs.planningGovernance.withdraw')}
              </DialogButton>
            )}
          </div>
        </>
      )}
      {m.error && <p role="alert">{key(m.error)}</p>}
      {m.message && (
        <p role="status">
          {m.message === 'withdrawn' ? t('costs.planningGovernance.statusWithdrawn') : key(m.message)}
        </p>
      )}
      {m.held && !m.message && <p>{key('held')}</p>}
    </div>
  );
}

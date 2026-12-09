import type {
  ExpenseFxAuthorHistory,
  ExpenseFxAuthorHistoryRow,
} from '@family/backend/lib/costs/expenseFxAuthorCommand';
import { History, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { DialogButton, DialogFooter, DialogShell, DialogTile } from '../../components/shared/DialogShell';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { useTranslation } from '../../i18n';
import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
import { ExpenseFormLifetime } from './ExpenseFormLifetime';
import { expenseFxAuthorQualificationEnabled } from './expenseFxAuthorQualification';
import type { ExpenseFxAuthorSelection } from './expenseFxAuthorSelection';
import { expenseFxFailure } from './expenseFxOriginal';
import { expenseStateDesiredForDisplay } from './expenseStateDesiredForDisplay';
import type { ExpenseReviewEntryControl } from './FamilyFxExpenseReview';
import { ExpenseProposalAllocation } from './FxExpenseProposalDetails';
import type { PlannerExpenseWorkspace } from './plannerExpenseWorkspacePort';
import { usePlannerExpenseWorkspace } from './usePlannerExpenseWorkspace';

export function FamilyFxExpenseAuthor({ tripId, entry }: { tripId: number; entry: ExpenseReviewEntryControl }) {
  const { t } = useTranslation(),
    { offline } = useNetworkMode(),
    workspace = usePlannerExpenseWorkspace(tripId),
    label = useId();
  const [busy, setBusy] = useState(false);
  if (!expenseFxAuthorQualificationEnabled() || (!workspace.available && !entry.open)) return null;
  const close = () => {
    if (!busy) entry.onClose();
  };
  return (
    <>
      <div className="mb-3 flex justify-end">
        <DialogButton disabled={!workspace.available || offline || entry.open || entry.blocked} onClick={entry.onOpen}>
          {t('costs.expenseAuthor.title')}
        </DialogButton>
      </div>
      {entry.open && (
        <DialogShell
          labelledBy={label}
          width="editor"
          blocked={busy}
          onClose={close}
          header={
            <div className="flex items-center gap-3 bg-surface-secondary px-6 py-5">
              <DialogTile>
                <History aria-hidden />
              </DialogTile>
              <h2 id={label} className="flex-1 text-xl font-semibold text-content">
                {t('costs.expenseAuthor.title')}
              </h2>
              <button type="button" aria-label={t('common.close')} disabled={busy} onClick={close}>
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
          <ExpenseFormLifetime endedMessage={t('costs.expenseReview.ended')}>
            <AuthorPanel key={tripId} tripId={tripId} setBusy={setBusy} />
          </ExpenseFormLifetime>
        </DialogShell>
      )}
    </>
  );
}
function AuthorPanel({ tripId, setBusy }: { tripId: number; setBusy: (busy: boolean) => void }) {
  const { t } = useTranslation(),
    key = (s: string) => t('costs.expenseAuthor.' + s),
    workspace = usePlannerExpenseWorkspace(tripId),
    { offline } = useNetworkMode();
  const [opening] = useState(() => ({ open: workspace.open, read: captureReadSession() }));
  const active = useRef<PlannerExpenseWorkspace | null>(null),
    live = useRef(false),
    flight = useRef(false);
  const [page, setPage] = useState<ExpenseFxAuthorHistory | null>(null),
    [rows, setRows] = useState<ExpenseFxAuthorHistoryRow[]>([]),
    [selected, setSelected] = useState<ExpenseFxAuthorSelection | null>(null);
  const [loading, setLoading] = useState(true),
    [confirm, setConfirm] = useState(false),
    [error, setError] = useState(false),
    [status, setStatus] = useState('');
  // Display confirmed outcomes without mutating the reader-owned history rows.
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [names] = useState(
    () => new Map((useTripStore.getState().familyCosts?.people ?? []).map((p) => [p.person_id, p.name]))
  );
  const current = () => live.current && active.current?.current() === true;
  const check = () => {
    opening.read.assertCurrent();
    if (!current()) throw expenseFxFailure();
  };
  useEffect(() => {
    let stopped = false;
    live.current = true;
    setBusy(true);
    void opening
      .open()
      .then(async (ws) => {
        if (stopped) {
          ws.close();
          return;
        }
        active.current = ws;
        try {
          opening.read.assertCurrent();
          if (!ws.fx) throw expenseFxFailure();
          const next = await ws.fx.authorHistory.list();
          if (!stopped) {
            opening.read.assertCurrent();
            setPage(next);
            setRows(next.items);
          }
        } catch (e) {
          ws.close();
          throw e;
        }
      })
      .catch(() => {
        if (!stopped) setError(true);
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
  const run = async (work: (ws: PlannerExpenseWorkspace) => Promise<void>) => {
    if (flight.current || !current() || offline) return;
    flight.current = true;
    setLoading(true);
    setBusy(true);
    setError(false);
    setConfirm(false);
    try {
      check();
      await work(active.current!);
    } catch {
      if (live.current) setError(true);
    } finally {
      flight.current = false;
      if (live.current) {
        setLoading(false);
        setBusy(false);
      }
    }
  };
  const reload = (more: boolean) =>
    run(async (ws) => {
      const next = await ws.fx!.authorHistory.list(more ? (page?.next_cursor ?? null) : null);
      check();
      setPage(next);
      if (!more) setStatuses({});
      setRows((old) => (more ? [...old, ...next.items] : next.items));
      setSelected(null);
      setStatus('');
    });
  const inspect = (cancel: boolean) =>
    run(async (ws) => {
      if (!selected) throw expenseFxFailure();
      const result = await ws.fx!.authorHistory[cancel ? 'withdraw' : 'inspect'](selected);
      check();
      const next =
        result.status === 'committed'
          ? 'approved'
          : result.status === 'cancelled'
            ? 'withdrawn'
            : result.status === 'rejected'
              ? 'rejected'
              : result.status === 'proposed'
                ? 'pending'
                : 'uncertain';
      setStatus(next);
      setStatuses((old) => ({ ...old, [selected.row.proposal_id]: next }));
    });
  const disabled = loading || offline || !current();
  const resolution = selected?.row.resolution;
  const canWithdraw = !!selected && (status ? status === 'pending' : resolution === null);
  return (
    <div className="flex min-w-0 flex-col gap-4 text-content">
      <p>{key('help')}</p>
      {offline && <p role="status">{t('common.needsConnection')}</p>}
      {error && <p role="alert">{t('costs.expenseReview.failed')}</p>}
      {loading && <p role="status">{t('costs.expenseReview.loading')}</p>}
      <div>
        <DialogButton disabled={disabled} onClick={() => void reload(false)}>
          {t('costs.expenseReview.reload')}
        </DialogButton>
      </div>
      {!loading && rows.length === 0 && !error && <p>{key('empty')}</p>}
      <nav aria-label={key('title')} className="flex flex-col gap-2">
        {rows.map((row, i) => (
          <DialogButton
            key={row.proposal_id}
            disabled={disabled}
            onClick={() =>
              void run(async (ws) => {
                const next = await ws.fx!.authorHistory.select(row);
                check();
                setSelected(next);
                setStatus(statuses[row.proposal_id] ?? '');
              })
            }
          >
            {t('costs.expenseAuthor.proposal', { count: i + 1 })} ·{' '}
            {key(statuses[row.proposal_id] ?? row.resolution ?? 'pending')}
          </DialogButton>
        ))}
      </nav>
      {page?.has_more && (
        <DialogButton disabled={disabled} onClick={() => void reload(true)}>
          {key('more')}
        </DialogButton>
      )}
      {selected && (
        <>
          <AuthorDetails selection={selected} names={names} />
          <p role="status" aria-live="polite">
            {key(status || resolution || 'pending')}
          </p>
          <div className="flex flex-wrap gap-2">
            <DialogButton disabled={disabled} onClick={() => void inspect(false)}>
              {key('check')}
            </DialogButton>
            {canWithdraw && (
              <DialogButton disabled={disabled} onClick={() => setConfirm(true)}>
                {key('withdraw')}
              </DialogButton>
            )}
          </div>
          {confirm && (
            <section aria-label={key('confirmTitle')} className="space-y-3 rounded-xl border border-edge p-4">
              <p>{key('confirmHelp')}</p>
              <div className="flex flex-wrap gap-2">
                <DialogButton disabled={disabled} onClick={() => setConfirm(false)}>
                  {t('common.cancel')}
                </DialogButton>
                <DialogButton disabled={disabled} onClick={() => void inspect(true)}>
                  {key('confirm')}
                </DialogButton>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
function AuthorDetails({
  selection,
  names,
}: {
  selection: ExpenseFxAuthorSelection;
  names: ReadonlyMap<string, string>;
}) {
  const { t } = useTranslation(),
    business = selection.original.command;
  const desired =
    business.format === 'family.expense-fx-delete.v1'
      ? expenseStateDesiredForDisplay(business.context.money.state!)
      : business.context.desired;
  const choice = business.format === 'family.expense-fx-command.v1' ? business.context.selection : null,
    fact = business.context.fx_state;
  const rate = choice?.mode === 'replace' ? choice.rate : fact?.rate;
  const source = choice?.mode === 'replace' ? choice.source.currency_code : fact?.source.currency_code;
  const target = choice?.mode === 'replace' ? choice.target.currency_code : fact?.target?.currency_code;
  return (
    <section
      aria-label={t('costs.expenseAuthor.details')}
      className="min-w-0 space-y-3 rounded-xl border border-edge p-4"
    >
      <h3 className="break-words text-lg font-semibold">{desired.name}</h3>
      {business.format === 'family.expense-fx-delete.v1' && <p>{t('costs.expenseReview.removalHelp')}</p>}
      <p>
        <b>{t('costs.expenseReview.proposedAmount')}: </b>
        <bdi dir="ltr">
          {desired.total} {desired.currency_code}
        </bdi>
      </p>
      <p>
        <b>{t('costs.exact.recordedConversion')}: </b>
        <bdi dir="ltr">
          {source && target && rate ? `1 ${source} = ${rate} ${target}` : t('costs.exact.conversionUnknown')}
        </bdi>
      </p>
      <p className="whitespace-pre-wrap break-words">
        <b>{t('costs.exact.expenseNote')}: </b>
        {desired.note ?? t('common.none')}
      </p>
      <p>
        {t('costs.expenseReview.retainedReceipts', {
          count:
            business.format === 'family.expense-fx-command.v1'
              ? business.context.receipt_files.length
              : business.context.receipts.length,
        })}
      </p>
      <ExpenseProposalAllocation desired={desired} personName={(id) => names.get(id) ?? t('costs.exact.traveler')} />
    </section>
  );
}

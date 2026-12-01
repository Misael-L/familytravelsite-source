import { Building2, History, Trash2, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import type { QueuedMutation } from '../../db/offlineDb';
import { isStayReview } from './stayManagementProtocol';
import { parseStayManagementRow } from './stayManagementQueue';
import type { StayEditSelection } from './StayWorkspaceEditor';
import { stayButton } from './StayWorkspaceFields';
import { stayDateLabel } from './stayWorkspaceModel';
import type { StayWorkspaceData, StayWorkspaceRow } from './stayWorkspacePort';
export type StayReviewSelection = {
  kind: 'review_creation' | 'review_change';
  proposal:
    StayWorkspaceData['view']['creation_proposals'][number] | StayWorkspaceData['view']['change_proposals'][number];
};
export function StayWorkspaceLists({
  data,
  busy,
  edit,
  review,
  recover,
  more,
}: {
  data: StayWorkspaceData;
  busy: boolean;
  edit: (s: StayEditSelection) => void;
  review: (s: StayReviewSelection) => void;
  recover: (row: QueuedMutation, action: 'check' | 'retry' | 'cancel') => void;
  more: () => void;
}) {
  return (
    <div className="space-y-5">
      <section aria-label="Active lodgings" className="space-y-2">
        <h3 className="flex items-center gap-2 font-semibold">
          <Building2 size={18} />
          Lodgings
        </h3>
        {!data.view.stays.length && <p className="text-sm text-content-muted">No lodgings yet.</p>}
        {data.view.stays.map((row) => (
          <StaySummary key={row.calendar.stay_id} row={row}>
            <button
              type="button"
              className={stayButton}
              disabled={busy || !data.choices}
              onClick={() => edit({ action: 'save', row })}
            >
              Edit {row.location.name}
            </button>
            <button type="button" className={stayButton} disabled={busy} onClick={() => edit({ action: 'trash', row })}>
              Move {row.location.name} to Trash
            </button>
          </StaySummary>
        ))}
      </section>
      <section aria-label="Lodging Trash" className="space-y-2">
        <h3 className="flex items-center gap-2 font-semibold">
          <Trash2 size={18} />
          Trash
        </h3>
        {!data.view.trash.allowed ? (
          <p className="text-sm text-content-muted">Restoring lodgings requires permission to manage the itinerary.</p>
        ) : (
          !data.view.trash.items.length && <p className="text-sm text-content-muted">No lodgings in Trash.</p>
        )}
        {data.view.trash.items.map(({ state: row }) => (
          <StaySummary key={row.calendar.stay_id} row={row}>
            <button
              type="button"
              className={stayButton}
              disabled={busy || !data.choices}
              onClick={() => edit({ action: 'restore', row })}
            >
              Restore {row.location.name}
            </button>
          </StaySummary>
        ))}
        {data.view.trash.has_more && (
          <button type="button" className={stayButton} disabled={busy} onClick={more}>
            Show more lodgings in Trash
          </button>
        )}
      </section>
      <section aria-label="Family lodging proposals" className="space-y-2">
        <h3 className="flex items-center gap-2 font-semibold">
          <Users size={18} />
          Family proposals
        </h3>
        {data.view.creation_proposals
          .filter((p) => p.status === 'proposed')
          .map((p) => (
            <ProposalRow
              key={p.id}
              title={p.intent.booking?.title ?? 'New lodging'}
              busy={busy}
              available={p.can_review}
              open={() => review({ kind: 'review_creation', proposal: p })}
            />
          ))}
        {data.view.change_proposals
          .filter((p) => p.status === 'proposed')
          .map((p) => (
            <ProposalRow
              key={p.id}
              title={`${p.intent.action === 'trash' ? 'Move to Trash' : p.intent.action === 'restore' ? 'Restore lodging' : 'Change lodging'}`}
              busy={busy}
              available={p.can_review}
              open={() => review({ kind: 'review_change', proposal: p })}
            />
          ))}
        {![...data.view.creation_proposals, ...data.view.change_proposals].some((p) => p.status === 'proposed') && (
          <p className="text-sm text-content-muted">No pending lodging proposals.</p>
        )}
      </section>
      <StayRecoveryRows rows={data.retained} busy={busy} run={recover} />
    </div>
  );
}
function StaySummary({ row, children }: { row: StayWorkspaceRow; children: ReactNode }) {
  return (
    <article className="space-y-2 rounded-2xl border border-edge p-3">
      <h4 className="font-medium">{row.location.name}</h4>
      <p className="text-sm">{stayDateLabel(row)}</p>
      {row.fields.check_in_time && (
        <p className="text-sm">
          Check-in {row.fields.check_in_time}
          {row.fields.check_in_window_end
            ? ` – ${row.fields.check_in_window_end}${row.fields.check_in_window_end_day_offset ? ' next day' : ''}`
            : ''}
          {row.fields.time_zone ? ` · ${row.fields.time_zone}` : ''}
        </p>
      )}
      {row.fields.notes && <p className="whitespace-pre-wrap text-sm">{row.fields.notes}</p>}
      {row.booking && (
        <p className="text-sm text-content-muted">
          Hotel: {row.booking.record.title} · {row.booking.dates.start_date ?? 'No start date'} –{' '}
          {row.booking.dates.end_date ?? 'No end date'}
        </p>
      )}
      <div className="flex flex-wrap gap-2">{children}</div>
    </article>
  );
}
function ProposalRow({
  title,
  busy,
  available,
  open,
}: {
  title: string;
  busy: boolean;
  available: boolean;
  open: () => void;
}) {
  return (
    <article className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-edge p-3">
      <span>{title} · Proposed</span>
      <button type="button" className={stayButton} disabled={busy} onClick={open}>
        {available ? 'Review proposal' : 'View proposal'}
      </button>
    </article>
  );
}
function StayRecoveryRows({
  rows,
  busy,
  run,
}: {
  rows: QueuedMutation[];
  busy: boolean;
  run: (row: QueuedMutation, action: 'check' | 'retry' | 'cancel') => void;
}) {
  return (
    <section aria-label="Retained lodging work" className="space-y-2">
      <h3 className="flex items-center gap-2 font-semibold">
        <History size={18} />
        Retained work
      </h3>
      {!rows.length && <p className="text-sm text-content-muted">No lodging saves need recovery.</p>}
      {rows.map((row) => {
        const p = parseStayManagementRow(row);
        return (
          <article key={row.id} className="space-y-2 rounded-xl border border-edge p-3">
            <p>
              {isStayReview(p)
                ? 'Original Family review'
                : p.kind === 'create'
                  ? 'Original new lodging'
                  : 'Original lodging change'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={stayButton} disabled={busy} onClick={() => run(row, 'check')}>
                Check original lodging result
              </button>
              <button type="button" className={stayButton} disabled={busy} onClick={() => run(row, 'retry')}>
                Retry original lodging operation
              </button>
              {
                <button type="button" className={stayButton} disabled={busy} onClick={() => run(row, 'cancel')}>
                  {isStayReview(p) ? 'Cancel original review attempt' : 'Withdraw original lodging operation'}
                </button>
              }
            </div>
          </article>
        );
      })}
    </section>
  );
}

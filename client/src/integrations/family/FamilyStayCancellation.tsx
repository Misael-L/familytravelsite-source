import type { QueuedMutation } from '../../db/offlineDb';
import { isStayReview } from './stayManagementProtocol';
import { parseStayManagementRow } from './stayManagementQueue';
import { stayButton } from './StayWorkspaceFields';
/** Cancelling a review attempt never means withdrawing its author's proposal. */
export function FamilyStayCancellation({
  row,
  busy,
  dismiss,
  confirm,
}: {
  row: QueuedMutation;
  busy: boolean;
  dismiss: () => void;
  confirm: () => void;
}) {
  const review = isStayReview(parseStayManagementRow(row));
  return (
    <section
      className="space-y-3 rounded-2xl border border-edge p-3"
      aria-label={review ? 'Confirm Family review cancellation' : 'Confirm lodging withdrawal'}
    >
      <p>
        {review
          ? 'Cancel this original review attempt? An already completed Family decision stays completed. If this attempt was never received, the proposal remains pending for a fresh review. Its original remains available for export.'
          : 'Withdraw this original lodging operation? If it was already published, its saved result will be kept.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={stayButton} disabled={busy} onClick={dismiss}>
          Keep original operation
        </button>
        <button type="button" className={stayButton} disabled={busy} onClick={confirm}>
          {review ? 'Confirm original review cancellation' : 'Confirm original lodging withdrawal'}
        </button>
      </div>
    </section>
  );
}

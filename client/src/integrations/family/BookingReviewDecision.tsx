import { useEffect, useRef, useState } from 'react';
import { BookingReviewProposalDetails } from './BookingReviewProposalDetails';
import type { BookingReviewProposal, BookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import type { BookingReviewForm, BookingReviewWorkspaceSession } from './bookingReviewWorkspacePort';
export const bookingReviewButton =
  'rounded-xl border border-edge bg-surface-card px-3 py-2 text-content disabled:opacity-50';
export type BookingReviewResult = Awaited<ReturnType<BookingReviewForm['submit']>>;
export function BookingReviewDecision({
  session,
  view,
  proposal,
  done,
  back,
}: {
  session: BookingReviewWorkspaceSession;
  view: BookingReviewWorkspaceView;
  proposal: BookingReviewProposal;
  done: (result: BookingReviewResult) => void;
  back: () => void;
}) {
  const [note, setNote] = useState(''),
    [busy, setBusy] = useState(false),
    [locked, setLocked] = useState(false),
    [error, setError] = useState(''),
    [confirm, setConfirm] = useState(false);
  const live = useRef(true),
    flight = useRef(false),
    original = useRef<{ form: BookingReviewForm; decision: { accept: boolean; note: string | null } } | null>(null);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      original.current?.form.close();
    };
  }, []);
  const run = async (work: () => Promise<BookingReviewResult>) => {
    if (flight.current || !live.current || !session.current()) return;
    flight.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await work();
      if (live.current && session.current()) done(result);
    } catch (e) {
      if (live.current && session.current())
        setError(e instanceof Error ? e.message : 'The original review could not be completed.');
    } finally {
      flight.current = false;
      if (live.current && session.current()) setBusy(false);
    }
  };
  const submit = (accept: boolean) =>
    run(async () => {
      if (!original.current) {
        original.current = { form: session.review(view, proposal.id), decision: { accept, note: note || null } };
        setLocked(true);
      }
      return original.current.form.submit(original.current.decision);
    });
  const current = view.current.find((c) => c.reservation_id === proposal.intent.reservation_id)?.state;
  const sourceMatches =
    !('conversion' in proposal.intent) || current?.booking.record.type === proposal.intent.conversion.from_type;
  const canApprove =
    proposal.can_review && sourceMatches && (proposal.intent.action === 'create' ? !current : !!current);
  return (
    <section className="space-y-4" aria-label="Review full booking proposal" aria-busy={busy}>
      <BookingReviewProposalDetails view={view} proposal={proposal} />
      {proposal.can_review ? (
        <label className="block space-y-2">
          Family review note
          <textarea
            className="block w-full rounded-xl border border-edge bg-surface-card p-3"
            rows={3}
            value={note}
            disabled={busy || locked}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      ) : (
        <p>You can view this proposal. Approval and rejection require Family review permission.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {confirm && (
        <div
          role="group"
          aria-label="Confirm original review cancellation"
          className="space-y-3 rounded-xl border border-edge p-3"
        >
          <p>
            Cancel this original review attempt? A completed decision stays completed. If the attempt was never
            received, its proposal remains pending for a fresh review.
          </p>
          <button type="button" className={bookingReviewButton} disabled={busy} onClick={() => setConfirm(false)}>
            Keep original review
          </button>{' '}
          <button
            type="button"
            className={bookingReviewButton}
            disabled={busy}
            onClick={() => void run(() => original.current.form.cancel())}
          >
            Confirm review cancellation
          </button>
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={bookingReviewButton} disabled={busy} onClick={back}>
          Back to proposals
        </button>
        {proposal.can_review &&
          (locked ? (
            <>
              <button type="button" className={bookingReviewButton} disabled={busy} onClick={() => void submit(false)}>
                Retry original review
              </button>
              <button type="button" className={bookingReviewButton} disabled={busy} onClick={() => setConfirm(true)}>
                Cancel original review…
              </button>
            </>
          ) : (
            <>
              <button type="button" className={bookingReviewButton} disabled={busy} onClick={() => void submit(false)}>
                Reject full proposal
              </button>
              <button
                type="button"
                className={bookingReviewButton}
                disabled={busy || !canApprove}
                onClick={() => void submit(true)}
              >
                Approve full proposal
              </button>
            </>
          ))}
      </div>
    </section>
  );
}

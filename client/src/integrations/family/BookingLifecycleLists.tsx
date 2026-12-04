import { useState } from 'react';
import { useTripStore } from '../../store/tripStore';
import type { Reservation } from '../../types';
import { filesFor } from '../../utils/reservationFiles';
import { bookingReviewButton } from './BookingReviewDecision';
import type { useBookingLifecycleWorkspace } from './useBookingLifecycleWorkspace';
export function BookingLifecycleLists({ state }: { state: ReturnType<typeof useBookingLifecycleWorkspace> }) {
  const { data, busy, session } = state;
  if (!data || !session) return null;
  const all = [...data.active, ...data.snapshot.retainedReservations];
  const label = (id: string) => {
    const index = data.snapshot.view.lifecycle.findIndex((l) => l.reservation_id === id);
    const record = data.snapshot.view.complete.transport.booking_view.bookings.find((r) => r.record.id === id);
    return index >= 0 && record ? (record.record.title ?? 'Booking') : 'Booking no longer available';
  };
  return (
    <div className="space-y-5">
      <p>Booking Trash keeps costs, files and travelers. Restoring uses the same booking.</p>
      <button type="button" className={bookingReviewButton} disabled={busy} onClick={() => void state.reload()}>
        Refresh booking Trash
      </button>
      <section aria-label="Trashed bookings" className="space-y-3">
        <h3 className="font-semibold">Booking Trash ({data.snapshot.retainedReservations.length})</h3>
        {data.snapshot.retainedReservations.length === 0 && <p>No bookings in Trash.</p>}
        {data.snapshot.retainedReservations.map((r) => (
          <div key={r.id} className="space-y-2 rounded-xl border border-edge p-3">
            <h4 className="font-semibold">{r.title}</h4>
            <BookingRetainedLinks row={r} />
            <button
              type="button"
              className={bookingReviewButton}
              disabled={busy || data.retained}
              onClick={() => void state.change(r.id, 'restore', r.title)}
            >
              Restore {r.title}
            </button>
          </div>
        ))}
      </section>
      <section aria-label="Active bookings" className="space-y-3">
        <h3 className="font-semibold">Active bookings</h3>
        {data.active.map((r) => (
          <div key={r.id} className="space-y-2 rounded-xl border border-edge p-3">
            <h4 className="font-semibold">{r.title}</h4>
            <BookingRetainedLinks row={r} />
            <button
              type="button"
              className={bookingReviewButton}
              disabled={busy || data.retained}
              onClick={() => void state.change(r.id, 'trash', r.title)}
            >
              Move {r.title} to Trash…
            </button>
          </div>
        ))}
      </section>
      <section aria-label="Booking lifecycle proposals" className="space-y-3">
        <h3 className="font-semibold">Family Trash and restore proposals</h3>
        {data.proposals.length === 0 && <p>No pending Trash or restore proposals.</p>}
        {data.proposals.map((q) => (
          <div key={q.id} className="space-y-2 rounded-xl border border-edge p-3">
            <h4>{label(q.reservation_id)}</h4>
            <p>
              {q.action === 'trash' ? 'Proposed move to booking Trash' : 'Proposed booking restoration'} ·{' '}
              {data.snapshot.view.complete.booking_roster.find((p) => p.person_id === q.author_person_id)
                ?.display_name ?? 'Family member'}
            </p>
            {q.can_review ? (
              <button
                type="button"
                className={bookingReviewButton}
                disabled={busy || data.retained}
                onClick={() => void state.review(q.id, label(q.reservation_id))}
              >
                Review {q.action === 'trash' ? 'Trash' : 'restore'} proposal
              </button>
            ) : (
              <p>Awaiting Family review.</p>
            )}
            {data.own.includes(q.id) && <Withdraw state={state} id={q.id} />}
          </div>
        ))}
      </section>
      {all.length === 0 && <p>No bookings in this Trip.</p>}
    </div>
  );
}
function Withdraw({ state, id }: { state: ReturnType<typeof useBookingLifecycleWorkspace>; id: string }) {
  const [confirm, setConfirm] = useState(false);
  if (!state.data) return null;
  return confirm ? (
    <div role="group" aria-label="Confirm lifecycle proposal withdrawal">
      <p>Withdraw this exact pending proposal? An already approved change stays completed.</p>
      <button type="button" className={bookingReviewButton} disabled={state.busy} onClick={() => setConfirm(false)}>
        Keep proposal
      </button>{' '}
      <button
        type="button"
        className={bookingReviewButton}
        disabled={state.busy}
        onClick={() => void state.withdraw(id)}
      >
        Confirm proposal withdrawal
      </button>
    </div>
  ) : (
    <button
      type="button"
      className={bookingReviewButton}
      disabled={state.busy || state.data.retained}
      onClick={() => setConfirm(true)}
    >
      Withdraw my proposal…
    </button>
  );
}
function BookingRetainedLinks({ row }: { row: Reservation }) {
  const budget = useTripStore((s) => s.budgetItems),
    files = useTripStore((s) => s.files);
  const costs = budget.filter((b) => b.reservation_id === row.id),
    linkedFiles = filesFor(row, files);
  return (
    <div className="space-y-1 text-sm text-content-muted">
      {costs.map((cost) => (
        <p key={cost.id}>
          Kept expense: {cost.name} · {cost.total_price} {cost.currency ?? ''}
        </p>
      ))}
      {linkedFiles.map((file) => (
        <p key={file.id}>Kept file: {file.original_name}</p>
      ))}
      {row.travelers?.length ? <p>Travelers: {row.travelers.map((p) => p.username).join(', ')}</p> : null}
    </div>
  );
}

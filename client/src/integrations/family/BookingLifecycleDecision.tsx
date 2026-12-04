import { useEffect, useRef, useState } from 'react';
import type { LifecycleFormResult } from './bookingLifecycleForm';
import { bookingReviewButton } from './BookingReviewDecision';
import type { LifecycleSelection } from './useBookingLifecycleWorkspace';
import { lifecycleResultText } from './useBookingLifecycleWorkspace';
export function BookingLifecycleDecision({
  selection,
  current,
  done,
  back,
}: {
  selection: LifecycleSelection;
  current: () => boolean;
  done: (status: string) => Promise<unknown>;
  back: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [locked, setLocked] = useState(false),
    [note, setNote] = useState('');
  const [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [cancel, setCancel] = useState(false);
  const live = useRef(true),
    flight = useRef(false),
    { form } = selection;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      form.close();
    };
  }, [form]);
  const run = async (work: () => Promise<LifecycleFormResult>) => {
    if (flight.current || !live.current || !current()) return;
    flight.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await work();
      if (live.current && current()) {
        setMessage(lifecycleResultText(result.status));
        await done(
          result.status === 'committed' &&
            result.outcome.acknowledgement?.format === 'family.booking-lifecycle-review-receipt.v1'
            ? result.outcome.acknowledgement.decision
            : result.status
        );
      }
    } catch (e) {
      if (live.current && current())
        setError(e instanceof Error ? e.message : 'The original booking action is retained.');
    } finally {
      flight.current = false;
      if (live.current && current()) setBusy(false);
    }
  };
  const submit = (choice: boolean | 'direct' | 'propose') =>
    run(() => {
      const promise =
        selection.kind === 'review'
          ? selection.form.submit({ accept: choice === true, note: note || null })
          : selection.form.submit(choice as 'direct' | 'propose');
      setLocked(true);
      return promise;
    });
  const { context, action } = form,
    counts = context.preserved_counts,
    blocked = context.dependency_blocks[action];
  return (
    <section
      className="space-y-4"
      aria-label={
        selection.kind === 'review' ? 'Review booking lifecycle proposal' : 'Confirm booking lifecycle action'
      }
      aria-busy={busy}
    >
      <h3 className="font-semibold">{selection.title}</h3>
      <p>
        {action === 'trash'
          ? 'Move this booking out of the active list? It can be restored from Booking Trash.'
          : 'Restore this same booking to the active list?'}{' '}
        Costs, files and traveler links stay with this Trip.
      </p>
      <p>
        {counts.expenses} {counts.expenses === 1 ? 'expense' : 'expenses'} · {counts.files} linked{' '}
        {counts.files === 1 ? 'file' : 'files'} · {counts.travelers} traveler{' '}
        {counts.travelers === 1 ? 'link' : 'links'} kept
      </p>
      {blocked && context.blockers.length > 0 && (
        <ul className="space-y-2" aria-label="Booking dependency blockers">
          {context.blockers.map((b, i) => (
            <li key={i}>{blockerText[b.kind]}</li>
          ))}
        </ul>
      )}
      {selection.kind === 'review' && (
        <label className="block">
          Family review note
          <textarea
            className="mt-2 block w-full rounded-xl border border-edge bg-surface-card p-3"
            rows={3}
            maxLength={20000}
            value={note}
            disabled={busy || locked}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      )}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <div className="flex flex-wrap gap-2">
        <LifecycleSubmitButtons selection={selection} locked={locked} busy={busy} blocked={blocked} submit={submit} />
        {locked && (
          <>
            <button type="button" className={bookingReviewButton} disabled={busy} onClick={() => void run(form.check)}>
              Check original action
            </button>
            <button type="button" className={bookingReviewButton} disabled={busy} onClick={() => void run(form.retry)}>
              Retry original action
            </button>
            <button type="button" className={bookingReviewButton} disabled={busy} onClick={() => setCancel(true)}>
              Cancel original attempt…
            </button>
          </>
        )}
        <button type="button" className={bookingReviewButton} disabled={busy} onClick={back}>
          Back to booking Trash
        </button>
      </div>
      {cancel && (
        <div
          role="group"
          aria-label="Confirm booking attempt cancellation"
          className="space-y-3 rounded-xl border border-edge p-3"
        >
          <p>
            Cancel this exact attempt? A completed change stays completed. Closing this dialog does not cancel an
            attempt.
          </p>
          <button type="button" className={bookingReviewButton} disabled={busy} onClick={() => setCancel(false)}>
            Keep original attempt
          </button>{' '}
          <button type="button" className={bookingReviewButton} disabled={busy} onClick={() => void run(form.cancel)}>
            Confirm attempt cancellation
          </button>
        </div>
      )}
      {!context.authority.direct && !context.authority.propose && selection.kind === 'change' && (
        <p>Current Family permission is required to change this booking.</p>
      )}
    </section>
  );
}
const blockerText = {
  active_stay: 'This booking is linked to an active lodging. Manage that lodging first.',
  current_day: 'This booking is anchored to a current itinerary day. Update its schedule first.',
  active_visit: 'This booking is linked to an active visit. Update that visit first.',
  unsupported_reference: 'A linked record needs reconciliation before this booking can change.',
};

function LifecycleSubmitButtons({
  selection,
  locked,
  busy,
  blocked,
  submit,
}: {
  selection: LifecycleSelection;
  locked: boolean;
  busy: boolean;
  blocked: boolean;
  submit: (choice: boolean | 'direct' | 'propose') => Promise<void>;
}) {
  const { context, action } = selection.form;
  const verb = action === 'trash' ? 'Move to booking Trash' : 'Restore booking';
  return (
    <>
      {!locked && selection.kind === 'change' && context.authority.direct && (
        <button
          type="button"
          className={bookingReviewButton}
          disabled={busy || blocked}
          onClick={() => void submit('direct')}
        >
          {verb}
        </button>
      )}
      {!locked && selection.kind === 'change' && context.authority.propose && (
        <button
          type="button"
          className={bookingReviewButton}
          disabled={busy || blocked}
          onClick={() => void submit('propose')}
        >
          {action === 'trash' ? 'Propose moving to Trash' : 'Propose restoring booking'}
        </button>
      )}
      {!locked && selection.kind === 'review' && (
        <>
          <button
            type="button"
            className={bookingReviewButton}
            disabled={busy || blocked}
            onClick={() => void submit(true)}
          >
            Approve {action === 'trash' ? 'moving to Trash' : 'restoration'}
          </button>
          <button type="button" className={bookingReviewButton} disabled={busy} onClick={() => void submit(false)}>
            Reject proposal
          </button>
        </>
      )}
    </>
  );
}

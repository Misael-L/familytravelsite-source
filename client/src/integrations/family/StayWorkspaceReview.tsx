import { useEffect, useRef, useState } from 'react';
import type { stayCreationIntent } from './stayCreationContract';
import { stayButton, StayField } from './StayWorkspaceFields';
import type { StayReviewSelection } from './StayWorkspaceLists';
import type { StayWorkspaceData, StayWorkspaceSession } from './stayWorkspacePort';
import { stayUiError } from './stayWorkspaceUi';
type ReviewForm = Awaited<ReturnType<StayWorkspaceSession['review']>>;
export function StayWorkspaceReview({
  session,
  selection,
  data,
  done,
  failed,
  cancel,
}: {
  session: StayWorkspaceSession;
  selection: StayReviewSelection;
  data: StayWorkspaceData;
  done: (result: { status: string; data: StayWorkspaceData }) => void;
  failed: () => void;
  cancel: () => void;
}) {
  const [note, setNote] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [locked, setLocked] = useState(false);
  const original = useRef<{ form: ReviewForm; decision: { accept: boolean; note: string | null } } | null>(null),
    live = useRef(true),
    flight = useRef(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      original.current?.form.close();
    };
  }, []);
  const submit = async (accept: boolean) => {
    if (flight.current || !live.current || !session.current()) return;
    flight.current = true;
    setBusy(true);
    setError('');
    try {
      if (!original.current) {
        const form = await session.review(selection.kind, selection.proposal);
        if (!live.current || !session.current()) {
          form.close();
          return;
        }
        original.current = { form, decision: { accept, note: note || null } };
        setLocked(true);
      }
      const result = await original.current.form.submit(original.current.decision);
      if (live.current && session.current())
        done({
          ...result,
          status:
            result.status === 'committed'
              ? original.current.decision.accept
                ? 'approved'
                : 'review_rejected'
              : result.status,
        });
    } catch (e) {
      if (live.current && session.current()) {
        setError(stayUiError(e));
        failed();
      }
    } finally {
      flight.current = false;
      if (live.current && session.current()) setBusy(false);
    }
  };
  return (
    <section className="space-y-4" aria-label="Review lodging proposal">
      <h3 className="text-lg font-semibold">Family lodging proposal</h3>
      <StayProposalDetails selection={selection} data={data} />
      <StayField label="Family review note">
        <textarea
          className="w-full rounded-xl border border-edge bg-surface-card p-3"
          rows={3}
          disabled={busy || locked || !selection.proposal.can_review}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </StayField>
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={stayButton} disabled={busy} onClick={cancel}>
          Back to lodgings
        </button>
        {selection.proposal.can_review &&
          (locked ? (
            <button type="button" className={stayButton} disabled={busy} onClick={() => void submit(false)}>
              Retry original Family review
            </button>
          ) : (
            <>
              <button type="button" className={stayButton} disabled={busy} onClick={() => void submit(false)}>
                Reject full lodging proposal
              </button>
              <button type="button" className={stayButton} disabled={busy} onClick={() => void submit(true)}>
                Approve full lodging proposal
              </button>
            </>
          ))}
      </div>
    </section>
  );
}
function StayProposalDetails({ selection, data }: { selection: StayReviewSelection; data: StayWorkspaceData }) {
  const intent = selection.proposal.intent;
  if ('action' in intent && intent.action === 'trash') {
    const source = data.view.stays.find((r) => r.calendar.stay_id === intent.stay_id);
    return (
      <p>
        {source?.location.name ?? 'Retained lodging'}: move this lodging to Trash. The hotel reservation is kept.
        {intent.payload.keep_stop
          ? ' Keep its arrival as an independent stop.'
          : ' Trash only its own unshared arrival.'}
      </p>
    );
  }
  const target = 'stay' in intent ? intent.stay : intent.payload.target;
  const lodging = data.choices?.locations.find((l) => l.id === target.location_id)?.name ?? 'Selected lodging';
  const lines = [...describeTarget(target), ...describeHotel(intent, data), describeArrival(intent)];
  return (
    <div className="space-y-2 rounded-2xl border border-edge p-3 text-sm">
      <p className="font-medium">{lodging}</p>
      {lines.map((line, index) => (
        <p key={index} className="whitespace-pre-wrap">
          {line}
        </p>
      ))}
    </div>
  );
}
type Target = ReturnType<typeof stayCreationIntent.parse>['stay'];
function describeTarget(target: Target) {
  const dates = target.dates;
  const window = target.check_in_window_end
    ? ` – ${target.check_in_window_end}${target.check_in_window_end_day_offset ? ' next day' : ''}`
    : '';
  return [
    dates.kind === 'civil'
      ? `${dates.arrival_date} – ${dates.departure_date}`
      : `Day ${dates.arrival.day_index} – Day ${dates.departure.day_index}`,
    `Check-in: ${target.check_in_time ?? 'Not set'}${window}`,
    `Check-out: ${target.check_out_time ?? 'Not set'} · ${target.time_zone ?? 'No time zone'}`,
    ...(target.notes ? ['Stay notes: ' + target.notes] : []),
  ];
}
function describeHotel(intent: StayReviewSelection['proposal']['intent'], data: StayWorkspaceData) {
  if ('stay' in intent) {
    const hotel = intent.booking;
    if (!hotel) return ['No hotel reservation will be created.'];
    return [
      `New hotel reservation: ${hotel.title} · ${hotel.status}`,
      `Hotel dates: ${hotel.dates.start_date ?? 'Not set'} – ${hotel.dates.end_date ?? 'Not set'}`,
      ...(hotel.notes ? ['Hotel notes: ' + hotel.notes] : []),
      ...(hotel.confirmation_code ? ['Confirmation: ' + hotel.confirmation_code] : []),
      ...(hotel.url ? ['Booking link: ' + hotel.url] : []),
    ];
  }
  if (intent.action === 'trash') return ['The hotel reservation is kept.'];
  const link = intent.payload.booking;
  if (link.kind === 'retain') return ['Keep the current hotel link.'];
  const selected = link.reservation_id;
  return [
    selected
      ? `Link hotel: ${data.choices?.hotels.find((h) => h.id === selected)?.title ?? 'Selected reservation'}. Existing reservation facts are kept.`
      : 'Unlink the hotel reservation. Its facts are kept.',
  ];
}
function describeArrival(intent: StayReviewSelection['proposal']['intent']) {
  if ('stay' in intent)
    return intent.arrival ? 'Add the requested arrival to the itinerary.' : 'Do not create an arrival.';
  if (intent.action === 'trash')
    return intent.payload.keep_stop ? 'Keep its own arrival.' : 'Trash only its own unshared arrival.';
  return {
    preserve: 'Preserve the stay’s own arrival.',
    ensure: 'Ensure an arrival at the selected lodging/day.',
    release: 'Leave the arrival as an independent stop.',
  }[intent.payload.arrival.policy];
}

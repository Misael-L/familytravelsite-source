import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Modal from '../../components/shared/Modal';
import { offlineSessionEpoch } from '../../db/offlineDb';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { onFamilyActorChange } from './actorEvents';
import { BookingReviewDecision, bookingReviewButton } from './BookingReviewDecision';
import { bookingReviewPerson } from './bookingReviewPresentation';
import type { BookingReviewWorkspaceView } from './bookingReviewWorkspaceContract';
import type { BookingReviewWorkspacePort, BookingReviewWorkspaceSession } from './bookingReviewWorkspacePort';
import { FamilyPlannerTaskRecovery } from './FamilyPlannerTaskRecovery';
import { FamilyTransportProposalReview } from './FamilyTransportProposalReview';
import { useFamilyPlannerController } from './plannerControllerContext';
export function FamilyBookingReviewEntry() {
  const controller = useFamilyPlannerController(),
    publication = controller?.publication,
    port = controller?.owner.bookingReview;
  const transport = controller?.owner.transportProposals;
  return publication?.current() && publication.layer === 'published' ? (
    <>
      {port && <FamilyBookingReview key={publication.trip} port={port} tripId={publication.trip} />}
      {transport && (
        <FamilyTransportProposalReview
          key={'transport/' + publication.trip}
          port={transport}
          tripId={publication.trip}
        />
      )}
    </>
  ) : null;
}
/** One dialog and one durable session for the shared desktop and phone entry. */
export function FamilyBookingReview({ port, tripId }: { port: BookingReviewWorkspacePort; tripId: string | number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="mb-3 flex justify-end">
        <button type="button" className={bookingReviewButton} onClick={() => setOpen(true)}>
          Family booking proposals
        </button>
      </div>
      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title="Family booking proposals"
        dialogLabel="Family booking proposals"
        size="2xl"
        align="top"
      >
        {open && <BookingReviewPanel port={port} tripId={tripId} />}
      </Modal>
    </>
  );
}
function BookingReviewPanel({ port, tripId }: { port: BookingReviewWorkspacePort; tripId: string | number }) {
  useSyncExternalStore(onPrivateSessionEnd, offlineSessionEpoch);
  const { offline } = useNetworkMode();
  const [, force] = useState(0),
    [session, setSession] = useState<BookingReviewWorkspaceSession | null>(null),
    [view, setView] = useState<BookingReviewWorkspaceView | null>(null),
    [selected, setSelected] = useState<string | null>(null),
    [attempt, setAttempt] = useState(0),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [withdraw, setWithdraw] = useState<string | null>(null),
    [retained, setRetained] = useState(false);
  const live = useRef(false),
    flight = useRef(false),
    active = useRef<BookingReviewWorkspaceSession | null>(null);
  useEffect(() => onFamilyActorChange(() => force((n) => n + 1)), []);
  useEffect(() => {
    live.current = true;
    let stopped = false,
      owned: BookingReviewWorkspaceSession | undefined;
    void port
      .open(tripId)
      .then(async (s) => {
        if (stopped) {
          s.close();
          return;
        }
        owned = s;
        active.current = s;
        setSession(s);
        const pending = await s.retained();
        if (!stopped && s.current()) {
          setView(s.initial);
          setRetained(pending);
        }
      })
      .catch((e) => {
        if (!stopped) setError(e instanceof Error ? e.message : 'Booking proposals could not be loaded.');
      })
      .finally(() => {
        if (!stopped) setBusy(false);
      });
    return () => {
      stopped = true;
      live.current = false;
      owned?.close();
      if (active.current === owned) active.current = null;
    };
  }, [port, tripId, attempt]);
  const current = () => live.current && active.current?.current() === true;
  const run = async (work: (s: BookingReviewWorkspaceSession) => Promise<void>) => {
    if (flight.current || !current() || !active.current) return;
    flight.current = true;
    setBusy(true);
    setError('');
    try {
      await work(active.current);
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : 'This proposal action could not be completed.');
    } finally {
      flight.current = false;
      if (current()) setBusy(false);
    }
  };
  const load = async (s: BookingReviewWorkspaceSession, refresh = false) => {
    const data = await (refresh ? s.refresh() : s.read()),
      pending = await s.retained();
    if (current()) {
      setView(data);
      setRetained(pending);
    }
  };
  const done = (result: { status: string; data: BookingReviewWorkspaceView }) => {
    if (!current()) return;
    setView(result.data);
    setSelected(null);
    setWithdraw(null);
    setError('');
    setMessage(resultText(result.status));
    void active.current.retained().then(
      (value) => {
        if (current()) setRetained(value);
      },
      (error: unknown) => {
        if (current()) setError(error instanceof Error ? error.message : 'Original recovery could not be inspected.');
      }
    );
  };
  if (session && !session.current())
    return (
      <p role="alert" className="p-4">
        This booking review session ended. Close the dialog and reopen the current Trip.
      </p>
    );
  const proposal = view?.proposals.find((q) => q.id === selected);
  return (
    <div className="space-y-4 p-4 sm:p-5" aria-busy={busy}>
      {offline && <p role="status">Reconnect to review or withdraw a booking proposal. Your open review is kept.</p>}
      <fieldset className="m-0 min-w-0 space-y-4 border-0 p-0" disabled={offline}>
        {error && <p role="alert">{error}</p>}
        <p role="status">{busy ? 'Loading booking proposals…' : message}</p>
        {proposal && view && session ? (
          <BookingReviewDecision
            key={proposal.id}
            session={session}
            view={view}
            proposal={proposal}
            done={done}
            back={() => {
              setSelected(null);
              void run((s) => load(s));
            }}
          />
        ) : (
          <>
            <button
              type="button"
              className={bookingReviewButton}
              disabled={busy}
              onClick={() => {
                if (!session) {
                  setBusy(true);
                  setError('');
                  setAttempt((n) => n + 1);
                } else void run((s) => load(s));
              }}
            >
              Refresh proposals
            </button>
            {view && !view.proposals.length && !busy && <p>No pending booking proposals.</p>}
            {view && (
              <ul className="space-y-3">
                {view.proposals.map((q) => (
                  <li key={q.id} className="space-y-2 rounded-xl border border-edge p-3">
                    <h3 className="font-semibold">
                      {q.intent.booking.title ??
                        view.current.find((c) => c.reservation_id === q.intent.reservation_id)?.state?.booking.record
                          .title ??
                        'Booking proposal'}
                    </h3>
                    <p>
                      {'conversion' in q.intent
                        ? `Convert ${q.intent.conversion.from_type} to ${q.intent.conversion.to_type}`
                        : q.intent.action === 'create'
                          ? 'New booking'
                          : 'Booking update'}{' '}
                      · {bookingReviewPerson(view, q.author_person_id)}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className={bookingReviewButton}
                        disabled={busy}
                        onClick={() => setSelected(q.id)}
                      >
                        View full proposal
                      </button>
                      {q.own_original && (
                        <button
                          type="button"
                          className={bookingReviewButton}
                          disabled={busy}
                          onClick={() => setWithdraw(q.id)}
                        >
                          Withdraw my proposal…
                        </button>
                      )}
                    </div>
                    {withdraw === q.id && (
                      <div role="group" aria-label="Confirm proposal withdrawal" className="space-y-2">
                        <p>
                          Withdraw your entire pending proposal? If it was already approved, its published booking stays
                          saved.
                        </p>
                        <button
                          type="button"
                          className={bookingReviewButton}
                          disabled={busy}
                          onClick={() => setWithdraw(null)}
                        >
                          Keep proposal
                        </button>{' '}
                        <button
                          type="button"
                          className={bookingReviewButton}
                          disabled={busy}
                          onClick={() => void run(async (s) => done(await s.withdraw(view, q.id)))}
                        >
                          Confirm proposal withdrawal
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {retained && session && (
              <FamilyPlannerTaskRecovery
                recovery={session.recovery}
                problem={{ current: session.current, retry: () => run((s) => load(s, true)) }}
              />
            )}
          </>
        )}
      </fieldset>
    </div>
  );
}
function resultText(status: string) {
  const text: Record<string, string> = {
    approved: 'The full booking proposal was approved.',
    rejected: 'The full booking proposal was rejected.',
    cancelled: 'The original review attempt was cancelled. This attempt did not decide its proposal.',
    superseded: 'Another Family decision already settled this proposal.',
    withdrawn: 'Your pending booking proposal was withdrawn.',
    already_published: 'This proposal was already approved. Its published booking remains saved.',
    already_rejected: 'This proposal was already rejected.',
  };
  return text[status] ?? 'The original proposal decision is confirmed.';
}

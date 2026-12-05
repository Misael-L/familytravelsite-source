import { useEffect, useRef, useState } from 'react';
import Modal from '../../components/shared/Modal';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { onFamilyActorChange } from './actorEvents';
import { FamilyPlannerTaskRecovery } from './FamilyPlannerTaskRecovery';
import { transportButton, transportInput } from './transportFormStyles';
import { TransportProposalDetails } from './TransportProposalDetails';
import type { TransportProposalPort, TransportReviewSession } from './transportProposalPort';
import { transportPersonName } from './transportWorkspaceContract';

export function FamilyTransportProposalReview({
  port,
  tripId,
}: {
  port: TransportProposalPort;
  tripId: string | number;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="mb-3 flex justify-end">
        <button type="button" className={transportButton} onClick={() => setOpen(true)}>
          Transport proposals
        </button>
      </div>
      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title="Transport proposals"
        dialogLabel="Transport proposals"
        size="2xl"
        align="top"
      >
        {open && <TransportReviewOpening port={port} tripId={tripId} />}
      </Modal>
    </>
  );
}
function TransportReviewOpening({ port, tripId }: { port: TransportProposalPort; tripId: string | number }) {
  const [attempt, setAttempt] = useState(0);
  return <TransportReviewPanel key={attempt} port={port} tripId={tripId} refresh={() => setAttempt((n) => n + 1)} />;
}
function useTransportReview({
  port,
  tripId,
  refresh,
}: {
  port: TransportProposalPort;
  tripId: string | number;
  refresh: () => void;
}) {
  const [session, setSession] = useState<TransportReviewSession | null>(null),
    [selected, setSelected] = useState<string | null>(null),
    [busy, setBusy] = useState(true),
    [ended, setEnded] = useState(false),
    [locked, setLocked] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [note, setNote] = useState(''),
    [withdraw, setWithdraw] = useState<string | null>(null);
  const active = useRef<TransportReviewSession | null>(null),
    live = useRef(true),
    flight = useRef(false),
    original = useRef<{ id: string; accept: boolean; note: string | null } | null>(null);
  const { offline } = useNetworkMode();
  useEffect(() => {
    let stopped = false;
    live.current = true;
    const retire = () => {
      stopped = true;
      active.current?.close();
      active.current = null;
      setSession(null);
      setEnded(true);
    };
    const a = onPrivateSessionEnd(retire),
      b = onFamilyActorChange(retire);
    void port
      .openReview(tripId)
      .then((s) => {
        if (stopped) {
          s.close();
          return;
        }
        active.current = s;
        setSession(s);
      })
      .catch((e) => {
        if (!stopped) setError(e instanceof Error ? e.message : 'Transport review could not load.');
      })
      .finally(() => {
        if (!stopped) setBusy(false);
      });
    return () => {
      stopped = true;
      live.current = false;
      active.current?.close();
      active.current = null;
      a();
      b();
    };
  }, [port, tripId]);
  const current = () => live.current && active.current?.current() === true;
  const run = async (work: (s: TransportReviewSession) => Promise<void>) => {
    if (flight.current || !active.current || !current() || offline) return;
    flight.current = true;
    setBusy(true);
    setError('');
    try {
      await work(active.current);
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : 'The transport action could not finish.');
    } finally {
      flight.current = false;
      if (current()) setBusy(false);
    }
  };
  const decide = (accept: boolean) =>
    void run(async (s) => {
      if (!original.current) {
        s.validate(selected, accept, note || null);
        original.current = { id: selected, accept, note: note || null };
        setLocked(true);
      }
      const p = original.current,
        out = await s.decide(p.id, p.accept, p.note);
      if (current())
        setMessage(
          out.acknowledgement?.status === 'rejected'
            ? 'The full transport proposal was rejected.'
            : 'The full transport proposal was approved.'
        );
    });
  const w = session?.workspace,
    q = w?.view.proposals.find((p) => p.id === selected),
    c = w?.view.current.find((p) => p.reservation_id === q?.intent.reservation_id)?.state;
  return {
    session,
    selected,
    setSelected,
    busy,
    ended,
    locked,
    error,
    message,
    setMessage,
    note,
    setNote,
    withdraw,
    setWithdraw,
    offline,
    current,
    run,
    decide,
    w,
    q,
    c,
    refresh,
  };
}
type ReviewModel = ReturnType<typeof useTransportReview>;
function TransportReviewPanel(props: { port: TransportProposalPort; tripId: string | number; refresh: () => void }) {
  const m = useTransportReview(props);
  const { session, busy, ended, locked, error, message, offline, w, q, refresh } = m;
  if (ended || (!offline && session && !session.current()))
    return (
      <p role="alert" className="p-4">
        This transport review session ended. Close the dialog and reopen the current Trip.
      </p>
    );
  return (
    <section className="min-w-0 space-y-4 p-4 sm:p-5" aria-busy={busy}>
      {offline && <p role="status">Reconnect to review or withdraw a transport proposal.</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <fieldset disabled={busy || offline || !!message} className="min-w-0 space-y-4 border-0 p-0">
        {!session && !error && <p role="status">Loading transport proposals…</p>}
        {w && q ? <TransportReviewDetail m={m} /> : w && <TransportProposalList m={m} />}
      </fieldset>
      <TransportReviewRecovery m={m} />
      <button
        type="button"
        className={transportButton}
        disabled={busy || offline || (locked && !message)}
        onClick={() => {
          refresh();
        }}
      >
        Refresh transport proposals
      </button>
    </section>
  );
}

function TransportReviewDetail({ m }: { m: ReviewModel }) {
  const { w, q, c, note, setNote, locked, decide, setSelected } = m;
  return (
    <>
      <p>
        Proposed by {transportPersonName(w, q.author_person_id)} ·{' '}
        {q.intent.action === 'create' ? 'New transport' : 'Transport update'}
      </p>
      <TransportProposalDetails
        title="Proposed transport"
        document={q.intent.document}
        travelers={q.intent.travelers}
        labels={w}
      />
      <TransportProposalDetails
        title="Current published transport"
        document={c?.document ?? null}
        travelers={c?.travelers ?? []}
        labels={w}
      />
      {!q.can_review ? (
        <p>You can view this proposal. Approval and rejection require Family review permission.</p>
      ) : (
        <>
          <label className="block">
            Family review note
            <textarea
              rows={3}
              className={transportInput}
              disabled={locked}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <p className="text-sm text-content-muted">
            Approval rechecks the complete Trip, route, clocks and traveler roster before publishing.
          </p>
          {locked ? (
            <button type="button" className={transportButton} onClick={() => decide(false)}>
              Retry original review
            </button>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={transportButton} onClick={() => decide(false)}>
                Reject full transport proposal
              </button>
              <button
                type="button"
                className={transportButton}
                disabled={q.intent.action === 'create' ? !!c : !c}
                onClick={() => decide(true)}
              >
                Approve full transport proposal
              </button>
            </div>
          )}
        </>
      )}
      {!locked && (
        <button
          type="button"
          className={transportButton}
          onClick={() => {
            setSelected(null);
            setNote('');
          }}
        >
          Back to proposals
        </button>
      )}
    </>
  );
}
function TransportProposalList({ m }: { m: ReviewModel }) {
  const { w, setSelected, withdraw, setWithdraw, run, current } = m;
  const setMessage = (message: string) => m.setMessage(message);
  return (
    <>
      {!w.view.proposals.length && <p>No pending transport proposals.</p>}
      <ul className="space-y-3">
        {w.view.proposals.map((p) => (
          <li key={p.id} className="space-y-2 rounded-xl border border-edge p-3">
            <h3 className="font-semibold">{p.intent.document.header.title}</h3>
            <p>{transportPersonName(w, p.author_person_id)}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={transportButton} onClick={() => setSelected(p.id)}>
                View full transport proposal
              </button>
              {w.own_originals.some((o) => o.proposal_id === p.id) && (
                <button type="button" className={transportButton} onClick={() => setWithdraw(p.id)}>
                  Withdraw my transport proposal…
                </button>
              )}
            </div>
            {withdraw === p.id && (
              <div role="group" aria-label="Confirm transport proposal withdrawal" className="space-y-2">
                <p>Withdraw this entire pending transport proposal? An already published transport stays saved.</p>
                <button type="button" className={transportButton} onClick={() => setWithdraw(null)}>
                  Keep proposal
                </button>{' '}
                <button
                  type="button"
                  className={transportButton}
                  onClick={() =>
                    void run(async (s) => {
                      const out = await s.withdraw(p.id);
                      if (current())
                        setMessage(
                          out.status === 'cancelled'
                            ? 'Your transport proposal was withdrawn.'
                            : out.status === 'committed'
                              ? 'This transport was already published and remains saved.'
                              : 'The original transport decision is confirmed.'
                        );
                    })
                  }
                >
                  Confirm transport withdrawal
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

function TransportReviewRecovery({ m }: { m: ReviewModel }) {
  const { error, session, busy, current, refresh } = m;
  return (
    <>
      {' '}
      {error && session && !busy && (
        <FamilyPlannerTaskRecovery
          recovery={session.recovery}
          problem={{
            current,
            retry: async () => {
              refresh();
            },
          }}
        />
      )}
    </>
  );
}

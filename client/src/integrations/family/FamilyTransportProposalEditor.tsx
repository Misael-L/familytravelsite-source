import { useEffect, useMemo, useRef, useState } from 'react';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useNetworkMode } from '../../hooks/useNetworkMode';
import { onFamilyActorChange } from './actorEvents';
import { FamilyPlannerTaskRecovery } from './FamilyPlannerTaskRecovery';
import { FamilyTransportCatalog } from './FamilyTransportCatalog';
import { FamilyTransportFrame } from './FamilyTransportFrame';
import { TransportDocumentFields } from './TransportDocumentFields';
import type { TransportFormCatalog } from './transportFormCatalog';
import { transportFormDocument, type TransportFormDraft } from './transportFormDraft';
import { transportButton } from './transportFormStyles';
import type { TransportNativeRequest } from './transportNativePort';
import type { TransportProposalPort, TransportProposalSession } from './transportProposalPort';

export function FamilyTransportProposalEditor(props: {
  port: TransportProposalPort;
  request: TransportNativeRequest;
  phone?: boolean;
  onClose: () => void;
}) {
  const identity = useMemo(
    () => ({
      key: crypto.randomUUID(),
      port: props.port,
      trip: props.request.tripId,
      reservation: props.request.reservationId,
    }),
    [props.port, props.request.tripId, props.request.reservationId]
  );
  return <ProposalEditorOpening key={identity.key} {...props} />;
}
function useProposalEditor({
  port,
  request,
  onClose,
}: {
  port: TransportProposalPort;
  request: TransportNativeRequest;
  phone?: boolean;
  onClose: () => void;
}) {
  const [session, setSession] = useState<TransportProposalSession | null>(null),
    [draft, setDraft] = useState<TransportFormDraft | null>(null),
    [publication, setPublication] = useState<'direct' | 'propose'>('propose'),
    [travelers, setTravelers] = useState<string[]>([]),
    [catalog, setCatalog] = useState<TransportFormCatalog>({ endpoints: [], carriers: [] }),
    [routePending, setRoutePending] = useState(false),
    [busy, setBusy] = useState(false),
    [locked, setLocked] = useState(false),
    [ended, setEnded] = useState(false),
    [error, setError] = useState(''),
    [result, setResult] = useState('');
  const active = useRef<TransportProposalSession | null>(null),
    live = useRef(true),
    flight = useRef(false),
    original = useRef<{ draft: TransportFormDraft; publication: 'direct' | 'propose'; travelers: string[] } | null>(
      null
    );
  const { offline } = useNetworkMode();
  const [opening] = useState(() => structuredClone(request));
  useEffect(() => {
    let stopped = false;
    live.current = true;
    const retire = () => {
      stopped = true;
      active.current?.close();
      active.current = null;
      setDraft(null);
      setSession(null);
      setEnded(true);
    };
    const privateEnd = onPrivateSessionEnd(retire),
      actorEnd = onFamilyActorChange(retire);
    void port
      .open(opening)
      .then((s) => {
        if (stopped) {
          s.close();
          return;
        }
        active.current = s;
        setSession(s);
        setDraft(structuredClone(s.initial));
        setPublication(s.context.admission.direct ? 'direct' : 'propose');
        setTravelers(s.context.state?.travelers ?? []);
      })
      .catch((e) => {
        if (!stopped) setError(e instanceof Error ? e.message : 'Transport details could not load.');
      });
    return () => {
      stopped = true;
      live.current = false;
      active.current?.close();
      active.current = null;
      privateEnd();
      actorEnd();
    };
  }, [port, opening]);
  const current = () => live.current && active.current?.current() === true;
  const close = () => {
    live.current = false;
    active.current?.close();
    onClose();
  };
  const submit = async () => {
    if (result) {
      close();
      return;
    }
    const s = active.current;
    if (!s || !draft || flight.current || routePending || offline || !current()) return;
    setError('');
    try {
      if (!original.current) {
        s.validate({ publication, travelers, document: transportFormDocument(draft, s.days) });
        original.current = { draft: structuredClone(draft), publication, travelers: [...travelers].sort() };
        setLocked(true);
      }
      flight.current = true;
      setBusy(true);
      const frozen = original.current;
      const out = await s.save({
        publication: frozen.publication,
        travelers: frozen.travelers,
        document: transportFormDocument(frozen.draft, s.days),
      });
      if (current())
        setResult(
          out.status === 'proposed'
            ? 'Your transport proposal was sent for Family review. It is not published yet.'
            : 'Transport saved.'
        );
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : 'The original transport could not be saved.');
    } finally {
      flight.current = false;
      if (current()) setBusy(false);
    }
  };
  const inaccessible = ended || (!offline && session !== null && !session.current());
  return {
    session,
    draft,
    setDraft,
    publication,
    setPublication,
    travelers,
    setTravelers,
    catalog,
    setCatalog,
    routePending,
    setRoutePending,
    busy,
    locked,
    error,
    result,
    offline,
    current,
    close,
    submit,
    inaccessible,
  };
}
function ProposalEditorOpening({
  port,
  request,
  phone = false,
  onClose,
}: {
  port: TransportProposalPort;
  request: TransportNativeRequest;
  phone?: boolean;
  onClose: () => void;
}) {
  const m = useProposalEditor({ port, request, onClose });
  const { draft, publication, routePending, busy, locked, result, offline, close, submit, inaccessible } = m;
  return (
    <FamilyTransportFrame
      phone={phone}
      title={request.reservationId === undefined ? 'New transport' : 'Edit transport'}
      close={close}
      submit={() => void submit()}
      disabled={!result && (!draft || busy || routePending || offline || inaccessible)}
      label={
        result
          ? 'Done'
          : busy
            ? 'Saving…'
            : locked
              ? 'Retry original save'
              : publication === 'propose'
                ? 'Propose transport'
                : 'Save transport'
      }
      draft={inaccessible ? null : draft}
    >
      <ProposalEditorBody m={m} />
    </FamilyTransportFrame>
  );
}

type EditorModel = ReturnType<typeof useProposalEditor>;
function PublicationChoice({ m }: { m: EditorModel }) {
  const { session, publication, setPublication } = m;
  return (
    <fieldset className="flex flex-wrap gap-3 rounded-xl border border-edge p-3">
      <legend>Save choice</legend>
      {session.context.admission.direct && (
        <label>
          <input
            type="radio"
            name="transport-publication"
            checked={publication === 'direct'}
            onChange={() => setPublication('direct')}
          />{' '}
          Save directly
        </label>
      )}
      {session.context.admission.propose && (
        <label>
          <input
            type="radio"
            name="transport-publication"
            checked={publication === 'propose'}
            onChange={() => setPublication('propose')}
          />{' '}
          Propose for Family review
        </label>
      )}
    </fieldset>
  );
}
function TravelerChoices({ m }: { m: EditorModel }) {
  const { session, travelers, setTravelers } = m;
  return (
    <fieldset className="space-y-2 rounded-xl border border-edge p-3">
      <legend>Travelers on this transport</legend>
      {session.workspace.people
        .filter((p) => p.available && p.active && p.on_trip)
        .map((p) => (
          <label key={p.person_id} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={travelers.includes(p.person_id)}
              onChange={(e) =>
                setTravelers((ids) =>
                  e.target.checked ? [...ids, p.person_id].sort() : ids.filter((id) => id !== p.person_id)
                )
              }
            />
            {p.display_name}
            {p.is_guest ? ' (guest)' : ''}
          </label>
        ))}
      {travelers.some((id) => !session.context.roster.includes(id)) && (
        <p role="alert">An earlier traveler is no longer eligible. Remove that selection before saving.</p>
      )}
      {session.workspace.people
        .filter((p) => travelers.includes(p.person_id) && (!p.active || !p.on_trip || !p.available))
        .map((p) => (
          <label key={p.person_id} className="flex gap-2">
            <input
              type="checkbox"
              checked
              onChange={() => setTravelers((ids) => ids.filter((id) => id !== p.person_id))}
            />
            {p.display_name} (unavailable)
          </label>
        ))}
    </fieldset>
  );
}

function ProposalEditorBody({ m }: { m: EditorModel }) {
  const {
    session,
    draft,
    setDraft,
    catalog,
    setCatalog,
    routePending,
    setRoutePending,
    busy,
    locked,
    error,
    result,
    offline,
    current,
    close,
    inaccessible,
  } = m;
  return (
    <>
      {' '}
      {inaccessible ? (
        <p role="alert">This transport session ended. Close the editor and reopen the current Trip.</p>
      ) : (
        <>
          {error && <p role="alert">{error}</p>}
          {result && <p role="status">{result}</p>}
          {offline && <p role="status">Reconnect before saving. Your open edits are kept.</p>}
          {!draft && !error && <p role="status">Loading transport details…</p>}
          {session && draft && (
            <fieldset disabled={busy || locked || !!result || offline} className="min-w-0 space-y-4 border-0 p-0">
              <PublicationChoice m={m} />
              <TravelerChoices m={m} />
              <FamilyTransportCatalog
                session={session}
                disabled={routePending}
                add={(choices) =>
                  setCatalog((c) => ({
                    endpoints: [...c.endpoints, ...choices.endpoints],
                    carriers: [...c.carriers, ...choices.carriers],
                  }))
                }
              />
              <TransportDocumentFields
                value={draft}
                days={session.days}
                catalog={catalog}
                disabled={false}
                change={setDraft}
                routePending={setRoutePending}
              />
            </fieldset>
          )}
          {locked && !result && (
            <p className="text-sm text-content-muted">
              This original save keeps its publication, route, clocks and travelers. Retry or recover it before changing
              those choices.
            </p>
          )}
          {locked && !busy && error && session && (
            <FamilyPlannerTaskRecovery
              recovery={session.recovery}
              problem={{
                current,
                retry: async () => {
                  await session.refresh();
                  if (current()) close();
                },
              }}
            />
          )}
          {result && (
            <button type="button" className={transportButton} onClick={close}>
              Close transport
            </button>
          )}
        </>
      )}
    </>
  );
}

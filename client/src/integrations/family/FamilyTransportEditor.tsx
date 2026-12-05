import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { offlineSessionEpoch } from '../../db/offlineDb';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { onFamilyActorChange } from './actorEvents';
import { FamilyPlannerTaskRecovery } from './FamilyPlannerTaskRecovery';
import { FamilyTransportCatalog } from './FamilyTransportCatalog';
import { FamilyTransportConversion } from './FamilyTransportConversion';
import { FamilyTransportFrame } from './FamilyTransportFrame';
import { FamilyTransportProposalEditor } from './FamilyTransportProposalEditor';
import { TransportDocumentFields } from './TransportDocumentFields';
import type { TransportFormCatalog } from './transportFormCatalog';
import { transportFormDocument, type TransportFormDraft } from './transportFormDraft';
import { assertConversionFacts } from './transportLegacyDraft';
import { transportNativeError, transportNativeSaveLabel, transportNativeTitle } from './transportNativeError';
import type { TransportNativePort, TransportNativeRequest, TransportNativeSession } from './transportNativePort';
import type { TransportProposalPort } from './transportProposalPort';

type Props = {
  port: TransportNativePort | undefined;
  proposalPort?: TransportProposalPort;
  normalized?: boolean;
  request: TransportNativeRequest;
  phone?: boolean;
  onClose: () => void;
};
export function FamilyTransportEditor(props: Props) {
  const identity = useMemo(
    () => ({
      port: props.port,
      trip: props.request.tripId,
      booking: props.request.reservationId,
      key: crypto.randomUUID(),
    }),
    [props.port, props.request.tripId, props.request.reservationId]
  );
  if (props.proposalPort && (props.request.reservationId === undefined || props.normalized))
    return (
      <FamilyTransportProposalEditor
        port={props.proposalPort}
        request={props.request}
        phone={props.phone}
        onClose={props.onClose}
      />
    );
  return <TransportEditorOpening key={identity.key} {...props} />;
}
function TransportEditorOpening({
  port,
  request,
  phone = false,
  onClose,
}: {
  port: TransportNativePort | undefined;
  request: TransportNativeRequest;
  phone?: boolean;
  onClose: () => void;
}) {
  useSyncExternalStore(onPrivateSessionEnd, offlineSessionEpoch);
  const [session, setSession] = useState<TransportNativeSession | null>(null),
    [draft, setDraft] = useState<TransportFormDraft | null>(null),
    [catalog, setCatalog] = useState<TransportFormCatalog>({ endpoints: [], carriers: [] }),
    [busy, setBusy] = useState(false),
    [pending, setPending] = useState(false),
    [locked, setLocked] = useState(false),
    [note, setNote] = useState(''),
    [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState(() => (port ? '' : 'Transport editing is not available in this planner session yet.')),
    [, force] = useState(0);
  const live = useRef(true),
    active = useRef<TransportNativeSession | null>(null),
    flight = useRef(false),
    original = useRef<{ draft: TransportFormDraft; note: string; confirmed: boolean } | null>(null);
  useEffect(() => onFamilyActorChange(() => force((n) => n + 1)), []);
  useEffect(() => {
    live.current = true;
    let stopped = false,
      owned: TransportNativeSession | undefined;
    if (!port) return;
    void port
      .open(structuredClone(request))
      .then((value) => {
        if (stopped) {
          value.close();
          return;
        }
        owned = value;
        active.current = value;
        setSession(value);
        setDraft(structuredClone(value.initial));
      })
      .catch((e) => {
        if (!stopped) setError(transportNativeError(e));
      });
    return () => {
      stopped = true;
      live.current = false;
      owned?.close();
      if (active.current === owned) active.current = null;
    };
    // The exact opening request owns its observation; prop refreshes cannot rebase typed work.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [port, request.tripId, request.reservationId]);
  const current = () => live.current && active.current?.current() === true;
  const close = () => {
    live.current = false;
    active.current?.close();
    onClose();
  };
  const submit = async () => {
    const value = active.current;
    if (!value || !draft || pending || flight.current || !current()) return;
    const valid = () => current() && active.current === value;
    setError('');
    try {
      if (!original.current) {
        const document = transportFormDocument(draft, value.days);
        if (value.conversion) {
          assertConversionFacts(value.initial, document);
          if (!confirmed || !note.trim() || new TextEncoder().encode(note).length > 4096)
            throw new Error('Review the original booking and explain the chosen clocks before converting.');
        }
        original.current = { draft: structuredClone(draft), note, confirmed };
        setLocked(true);
      }
      flight.current = true;
      setBusy(true);
      await value.save(original.current.draft, original.current.note, original.current.confirmed);
      if (valid()) close();
    } catch (e) {
      if (valid()) setError(transportNativeError(e));
    } finally {
      if (active.current === value) flight.current = false;
      if (valid()) setBusy(false);
    }
  };
  const ended = session !== null && !session.current();
  const title = transportNativeTitle(!!session?.conversion, request.reservationId !== undefined);
  return (
    <FamilyTransportFrame
      phone={phone}
      title={title}
      close={close}
      submit={() => void submit()}
      disabled={!draft || busy || pending || ended}
      label={transportNativeSaveLabel(busy, locked, !!session?.conversion)}
      draft={ended ? null : draft}
    >
      {ended ? (
        <p role="alert">This transport session ended. Close the editor and reopen the current Trip.</p>
      ) : (
        <TransportEditorContent
          model={{ session, draft, catalog, busy, pending, locked, note, confirmed, error }}
          actions={{ setDraft, setCatalog, setPending, setNote, setConfirmed, current, close }}
        />
      )}
    </FamilyTransportFrame>
  );
}
function TransportEditorContent({
  model,
  actions,
}: {
  model: {
    session: TransportNativeSession | null;
    draft: TransportFormDraft | null;
    catalog: TransportFormCatalog;
    busy: boolean;
    pending: boolean;
    locked: boolean;
    note: string;
    confirmed: boolean;
    error: string;
  };
  actions: {
    setDraft: (draft: TransportFormDraft) => void;
    setCatalog: (f: (c: TransportFormCatalog) => TransportFormCatalog) => void;
    setPending: (pending: boolean) => void;
    setNote: (note: string) => void;
    setConfirmed: (confirmed: boolean) => void;
    current: () => boolean;
    close: () => void;
  };
}) {
  const { session, draft, catalog, busy, pending, locked, note, confirmed, error } = model;
  const { setDraft, setCatalog, setPending, setNote, setConfirmed, current, close } = actions;
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {!draft && !error && <p role="status">Loading transport details…</p>}
      {session &&
        draft &&
        (session.conversion ? (
          <FamilyTransportConversion
            session={session}
            value={draft}
            note={note}
            confirmed={confirmed}
            disabled={busy || locked}
            change={setDraft}
            setNote={setNote}
            setConfirmed={setConfirmed}
          />
        ) : (
          <>
            <FamilyTransportCatalog
              session={session}
              disabled={busy || locked || pending}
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
              disabled={busy || locked}
              change={setDraft}
              routePending={setPending}
            />
          </>
        ))}
      {locked && (
        <p className="text-sm text-content-muted">
          This form is frozen for its original save. Retry keeps the same fields and choices. Original work can also be
          checked from Trip recovery after closing.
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
    </>
  );
}

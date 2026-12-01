import { Building2 } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import Modal from '../../components/shared/Modal';
import { offlineSessionEpoch, type QueuedMutation } from '../../db/offlineDb';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { onFamilyActorChange } from './actorEvents';
import { FamilyStayCancellation } from './FamilyStayCancellation';
import { StayWorkspaceEditor, type StayEditSelection } from './StayWorkspaceEditor';
import { stayButton } from './StayWorkspaceFields';
import { StayWorkspaceLists, type StayReviewSelection } from './StayWorkspaceLists';
import { stayWorkspaceNavigation, type StayWorkspaceLaunch } from './stayWorkspaceNavigation';
import type { StayWorkspaceData, StayWorkspacePort, StayWorkspaceSession } from './stayWorkspacePort';
import { StayWorkspaceReview } from './StayWorkspaceReview';
import { launchedStaySelection } from './stayWorkspaceSelection';
import { stayResultText, stayUiError } from './stayWorkspaceUi';

/** One shared dialog for desktop and phone, using the retained-command website port. */
export function FamilyStayWorkspace({ port, tripId }: { port: StayWorkspacePort; tripId: number | string }) {
  const navigation = stayWorkspaceNavigation(port);
  const launch = useSyncExternalStore(navigation.subscribe, navigation.get, navigation.get);
  const open = launch !== null;
  const endRef = useRef(() => {});
  useEffect(() => () => navigation.clear(), [navigation]);
  return (
    <>
      <button
        type="button"
        style={{ visibility: open ? 'hidden' : undefined }}
        tabIndex={open ? -1 : 0}
        aria-hidden={open}
        className="fixed bottom-[calc(1rem+var(--bottom-nav-h,0px))] end-4 z-[var(--z-bar)] flex items-center gap-2 rounded-full border border-edge bg-surface-card px-4 py-2 text-content"
        onClick={() => navigation.open({ action: 'browse', current: () => true })}
      >
        <Building2 size={18} />
        Lodgings · Trash · Family review
      </button>
      <Modal
        isOpen={open}
        onClose={() => {
          endRef.current();
          navigation.clear();
        }}
        title="Lodgings"
        dialogLabel="Lodgings"
        size="2xl"
        align="top"
      >
        {launch && <StayWorkspacePanel port={port} tripId={tripId} endRef={endRef} launch={launch} />}
      </Modal>
    </>
  );
}
function StayWorkspacePanel({
  port,
  tripId,
  endRef,
  launch,
}: {
  port: StayWorkspacePort;
  tripId: number | string;
  endRef: RefObject<() => void>;
  launch: StayWorkspaceLaunch;
}) {
  const [initialLaunch] = useState(() => launch);
  useSyncExternalStore(onPrivateSessionEnd, offlineSessionEpoch);
  const [, force] = useState(0),
    [session, setSession] = useState<StayWorkspaceSession | null>(null),
    [data, setData] = useState<StayWorkspaceData | null>(null),
    [busy, setBusy] = useState(true),
    [message, setMessage] = useState(''),
    [error, setError] = useState(''),
    [selection, setSelection] = useState<StayEditSelection | null>(null),
    [review, setReview] = useState<StayReviewSelection | null>(null),
    [withdraw, setWithdraw] = useState<QueuedMutation | null>(null);
  const live = useRef(true),
    flight = useRef(false),
    publication = useRef(0),
    active = useRef<StayWorkspaceSession | null>(null);
  useEffect(() => onFamilyActorChange(() => force((n) => n + 1)), []);
  useEffect(() => {
    live.current = true;
    let stopped = false;
    let owned: StayWorkspaceSession | undefined;
    const dispose = () => {
      stopped = true;
      live.current = false;
      owned?.close();
      if (active.current === owned) active.current = null;
    };
    const exit = () => {
      dispose();
      force((n) => n + 1);
    };
    endRef.current = exit;
    void port
      .open(tripId)
      .then(async (value) => {
        if (stopped) {
          value.close();
          return;
        }
        owned = value;
        active.current = value;
        setSession(value);
        const result = await value.read();
        if (!stopped && value.current()) {
          setData(result);
          setSelection(launchedStaySelection(initialLaunch, result));
        }
      })
      .catch((e: unknown) => {
        if (!stopped) setError(stayUiError(e));
      })
      .finally(() => {
        if (!stopped) setBusy(false);
      });
    return () => {
      dispose();
      if (endRef.current === exit) endRef.current = () => {};
    };
  }, [port, tripId, endRef, initialLaunch]);
  const current = () => live.current && active.current?.current() === true;
  const run = async (work: (s: StayWorkspaceSession) => Promise<void>) => {
    if (flight.current || !current() || !active.current) return;
    flight.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await work(active.current);
    } catch (e) {
      if (current()) setError(stayUiError(e));
    } finally {
      flight.current = false;
      if (current()) setBusy(false);
    }
  };
  const done = (result: { status: string; data: StayWorkspaceData }) => {
    if (!current()) return;
    publication.current++;
    setError('');
    setData(result.data);
    setSelection(null);
    setReview(null);
    setWithdraw(null);
    setMessage(stayResultText(result.status));
  };
  const failed = () => {
    if (!current()) return;
    const version = ++publication.current;
    void run(async (s) => {
      const result = await s.read();
      if (current() && publication.current === version) setData(result);
    });
  };
  if (session && !session.current())
    return (
      <p className="p-4" role="alert">
        This lodging session ended. Close this dialog and reopen the current Trip.
      </p>
    );
  return (
    <div className="space-y-4 p-4 sm:p-5" aria-busy={busy}>
      {error && <p role="alert">{error}</p>}
      <p role="status" className="text-sm">
        {message || (busy ? 'Loading lodgings…' : '')}
      </p>
      {selection && session && data ? (
        <StayWorkspaceEditor
          session={session}
          data={data}
          selection={selection}
          done={done}
          failed={failed}
          cancel={() => setSelection(null)}
        />
      ) : review && session && data ? (
        <StayWorkspaceReview
          session={session}
          data={data}
          selection={review}
          done={done}
          failed={failed}
          cancel={() => setReview(null)}
        />
      ) : (
        <>
          <StayWorkspaceToolbar
            data={data}
            busy={busy}
            ready={session !== null}
            add={() => setSelection({ action: 'create' })}
            reload={() =>
              void run(async (s) => {
                const result = await s.refresh();
                if (current()) setData(result);
              })
            }
          />
          {data && (
            <StayWorkspaceLists
              data={data}
              busy={busy}
              edit={setSelection}
              review={setReview}
              recover={(row, action) => {
                if (action === 'cancel') setWithdraw(row);
                else
                  void run(async (s) => {
                    const result = await s.recover(row, action);
                    if (current()) done(result);
                  });
              }}
              more={() =>
                void run(async (s) => {
                  const result = await s.page(data);
                  if (current()) setData(result);
                })
              }
            />
          )}
          {withdraw && (
            <FamilyStayCancellation
              row={withdraw}
              busy={busy}
              dismiss={() => setWithdraw(null)}
              confirm={() =>
                void run(async (s) => {
                  const result = await s.recover(withdraw, 'cancel');
                  if (current()) done(result);
                })
              }
            />
          )}
        </>
      )}
    </div>
  );
}
function StayWorkspaceToolbar({
  data,
  busy,
  ready,
  add,
  reload,
}: {
  data: StayWorkspaceData | null;
  busy: boolean;
  ready: boolean;
  add: () => void;
  reload: () => void;
}) {
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={stayButton} disabled={busy || !ready} onClick={reload}>
          Reload lodgings and planner
        </button>
        <button type="button" className={stayButton} disabled={busy || !data?.choices?.locations.length} onClick={add}>
          Add lodging
        </button>
      </div>
      {data?.problem && <p role="alert">{data.problem} Retained work remains available below.</p>}
      {data?.choices && !data.choices.locations.length && (
        <p>Add an available lodging place to the itinerary before creating a stay.</p>
      )}
    </>
  );
}

import { useEffect, useRef, useState } from 'react';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import {
  currentPlannerFileUploadPort,
  type FileUploadRecoveryItem,
  type PlannerFileUploadPort,
} from '../../repo/plannerFileUploadPort';
import { captureReadSession } from '../../sync/readSession';

/** Retained originals require explicit retry. Closing this screen never removes bytes. */
export function FileUploadRecovery({ tripId, canUpload }: { tripId: number | string; canUpload: boolean }) {
  const port = currentPlannerFileUploadPort();
  return port ? <RecoveryControls key={String(tripId)} port={port} tripId={tripId} canUpload={canUpload} /> : null;
}
function RecoveryControls({ port, tripId, canUpload }: { port: PlannerFileUploadPort; tripId: number | string; canUpload: boolean }) {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const [state, setState] = useState<{ items: FileUploadRecoveryItem[]; error: string; busy: boolean }>({
    items: [],
    error: '',
    busy: false,
  });
  const [generation, refresh] = useState(0);
  useEffect(() => {
    const session = captureReadSession();
    let active = true,
      serial = 0;
    const current = () => active && session.current() && currentPlannerFileUploadPort() === port;
    const load = async () => {
      const request = ++serial;
      try {
        const items = (await port?.list(tripId)) ?? [];
        if (current() && serial === request) setState((s) => ({ items, error: '', busy: s.busy }));
      } catch (error) {
        if (current() && serial === request)
          setState((s) => ({
            ...s,
            error: error instanceof Error ? error.message : 'Upload recovery is unavailable.',
            busy: false,
          }));
      }
    };
    setState({ items: [], error: '', busy: false });
    void load();
    const changed = port?.subscribe(() => {
      void load();
    });
    const retired = onPrivateSessionEnd(() => {
      active = false;
      serial++;
      setState({ items: [], error: '', busy: false });
    });
    return () => {
      active = false;
      changed?.();
      retired();
    };
  }, [port, tripId, generation]);
  if (!port || (!state.items.length && !state.error)) return null;
  const retry = async (item: FileUploadRecoveryItem) => {
    const session = captureReadSession(),
      selected = port;
    setState((s) => ({ ...s, busy: true, error: '' }));
    try {
      await selected.retry(tripId, item.id);
      if (alive.current && session.current() && currentPlannerFileUploadPort() === selected) refresh((v) => v + 1);
    } catch (error) {
      if (alive.current && session.current() && currentPlannerFileUploadPort() === selected)
        setState((s) => ({
          ...s,
          busy: false,
          error: error instanceof Error ? error.message : 'The original upload is still retained.',
        }));
    }
  };
  return (
    <section
      aria-label="Uploads kept on this device"
      className="mx-7 my-3 rounded-2xl border border-edge bg-surface-secondary p-4 text-sm text-content max-md:mx-4"
    >
      <h3 className="font-semibold">Uploads kept on this device</h3>
      <p className="mt-1 text-content-muted">
        Your originals stay here after an interrupted upload. Retry the original before adding it again.
      </p>
      {!canUpload && state.items.some((item) => item.state === 'retained') && <p className="mt-2 text-content-muted">
        Retry will be available when this Trip permits uploads. Your original remains here.
      </p>}
      {state.error && (
        <p role="alert" className="mt-2 text-danger">
          {state.error}
        </p>
      )}
      <ul className="mt-2 space-y-2">
        {state.items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 break-words">
              {item.name} · {item.state === 'registered' ? 'Saved; files can be refreshed' : 'Waiting for confirmation'}
            </span>
            <button
              className="min-h-11 rounded-lg border border-edge bg-surface-card px-3 py-2 font-medium text-content-secondary hover:text-content disabled:opacity-50"
              disabled={state.busy || (item.state === 'retained' && !canUpload)}
              onClick={() => {
                void retry(item);
              }}
            >
              {item.state === 'registered' ? 'Refresh files' : 'Retry original upload'}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

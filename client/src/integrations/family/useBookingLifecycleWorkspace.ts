import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { offlineSessionEpoch } from '../../db/offlineDb';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { onFamilyActorChange } from './actorEvents';
import type { LifecycleForm } from './bookingLifecycleForm';
import type {
  BookingLifecycleWorkspaceData,
  BookingLifecycleWorkspacePort,
  BookingLifecycleWorkspaceSession,
} from './bookingLifecycleWorkspacePort';
export type LifecycleSelection =
  | { kind: 'change'; form: LifecycleForm<'direct' | 'propose'>; title: string }
  | { kind: 'review'; form: LifecycleForm<{ accept: boolean; note: string | null }>; title: string };
export function lifecycleResultText(status: string) {
  const messages: Record<string, string> = {
    committed: 'The original booking decision is confirmed.',
    approved: 'The Family booking proposal was approved.',
    proposed: 'Submitted for Family review. The published booking stays unchanged until approval.',
    cancelled: 'The original attempt is cancelled. A change already completed stays completed.',
    rejected: 'The booking proposal was rejected.',
    superseded: 'Another Family decision settled this proposal. This review did not run.',
    unknown: 'This original is still unresolved. Check it, retry it unchanged, or explicitly cancel it.',
  };
  return messages[status] ?? 'The original decision is retained.';
}
export function useBookingLifecycleWorkspace(
  port: BookingLifecycleWorkspacePort,
  tripId: number | string,
  initialId?: number
) {
  useSyncExternalStore(onPrivateSessionEnd, offlineSessionEpoch);
  const [, force] = useState(0),
    [session, setSession] = useState<BookingLifecycleWorkspaceSession | null>(null);
  const [data, setData] = useState<BookingLifecycleWorkspaceData | null>(null),
    [selection, setSelection] = useState<LifecycleSelection | null>(null);
  const [attempt, setAttempt] = useState(0),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const live = useRef(false),
    flight = useRef(false),
    active = useRef<BookingLifecycleWorkspaceSession | null>(null);
  useEffect(() => onFamilyActorChange(() => force((n) => n + 1)), []);
  useEffect(() => {
    live.current = true;
    let stopped = false;
    const close = () => {
      stopped = true;
      live.current = false;
      active.current?.close();
    };
    void initializeWorkspace(port, tripId, initialId, {
      current: () => !stopped,
      opened: (s) => {
        active.current = s;
        setSession(s);
      },
      data: setData,
      selection: setSelection,
    })
      .catch((e: unknown) => {
        if (!stopped) setError(e instanceof Error ? e.message : 'Booking Trash could not load.');
      })
      .finally(() => {
        if (!stopped) setBusy(false);
      });
    return close;
  }, [port, tripId, initialId, attempt]);
  const current = () => live.current && active.current?.current() === true;
  const run = async (work: (s: BookingLifecycleWorkspaceSession) => Promise<void>) => {
    if (flight.current || !current() || !active.current) return;
    flight.current = true;
    setBusy(true);
    setError('');
    try {
      await work(active.current);
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : 'The original booking action could not finish.');
    } finally {
      flight.current = false;
      if (current()) setBusy(false);
    }
  };
  const reload = () =>
    run(async (s) => {
      const next = await s.read();
      if (current()) setData(next);
    });
  const done = (status: string) =>
    run(async (s) => {
      if (current()) setMessage(lifecycleResultText(status));
      if (status === 'unknown') return;
      const next = await s.read();
      if (current()) {
        setData(next);
        setSelection(null);
      }
    });
  return {
    session,
    data,
    selection,
    busy,
    error,
    message,
    current,
    run,
    reload,
    done,
    setSelection,
    retryLoad: () => {
      if (active.current?.current()) return reload();
      setBusy(true);
      setError('');
      setAttempt((n) => n + 1);
    },
    change: (id: number, action: 'trash' | 'restore', title: string) =>
      selectionActions(run, current, data, setSelection).change(id, action, title),
    review: (id: string, title: string) => selectionActions(run, current, data, setSelection).review(id, title),
    close: () => {
      live.current = false;
      active.current?.close();
      force((n) => n + 1);
    },
    withdraw: (id: string) =>
      run(async (s) => {
        if (!data) return;
        const result = await s.withdraw(data, id);
        const next = await s.read();
        if (current()) {
          setData(next);
          setMessage(lifecycleResultText(result.status));
        }
      }),
  };
}

function selectionActions(
  run: (work: (s: BookingLifecycleWorkspaceSession) => Promise<void>) => Promise<void>,
  current: () => boolean,
  data: BookingLifecycleWorkspaceData | null,
  setSelection: (selection: LifecycleSelection) => void
) {
  return {
    change: (id: number, action: 'trash' | 'restore', title: string) =>
      run(async (s) => {
        const form = await s.prepare(id, action);
        if (current()) setSelection({ kind: 'change', form, title });
        else form.close();
      }),
    review: (id: string, title: string) =>
      run(async (s) => {
        if (!data) return;
        const form = await s.review(data, id);
        if (current()) setSelection({ kind: 'review', form, title });
        else form.close();
      }),
  };
}

async function initializeWorkspace(
  port: BookingLifecycleWorkspacePort,
  tripId: string | number,
  initialId: number | undefined,
  observer: {
    current: () => boolean;
    opened: (s: BookingLifecycleWorkspaceSession) => void;
    data: (d: BookingLifecycleWorkspaceData) => void;
    selection: (s: LifecycleSelection) => void;
  }
) {
  const session = await port.open(tripId);
  if (!observer.current()) {
    session.close();
    return;
  }
  observer.opened(session);
  const data = await session.read();
  if (!observer.current() || !session.current()) return;
  observer.data(data);
  if (initialId === undefined) return;
  const row = data.active.find((r) => r.id === initialId);
  if (!row) throw new Error('This booking changed. Refresh its current Trash state.');
  const form = await session.prepare(initialId, 'trash');
  if (!observer.current() || !session.current()) {
    form.close();
    return;
  }
  observer.selection({ kind: 'change', form, title: row.title });
}

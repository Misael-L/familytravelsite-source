import type { TripLifecycleAction, TripLifecycleContext } from '@family/backend/lib/trips/lifecycle';
import type { Dispatch, SetStateAction } from 'react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { onFamilyActorChange } from './actorEvents';
import type { FamilyFrontendRepository } from './repository';
import { tripLifecycleDialogBinding, type TripLifecycleListResult } from './tripLifecycleDialogBinding';
import { checkedTripLifecycleEntry } from './tripLifecycleJournal';
import { tripLifecycleFailure } from './tripLifecycleOriginal';
type Binding = ReturnType<typeof tripLifecycleDialogBinding>;
type Action = 'submit' | 'retry' | 'inspect' | 'cancel' | 'confirm' | 'withdraw';
export function useTripLifecycleDialog(
  repo: FamilyFrontendRepository,
  selector: number,
  action: TripLifecycleAction,
  onConfirmed: (result: TripLifecycleListResult, current: () => boolean) => Promise<void> | void
) {
  const binding = useRef<Binding | null>(null),
    flight = useRef<Promise<void> | null>(null),
    publish = useRef(onConfirmed),
    intent = useRef<string | null>(null);
  useLayoutEffect(() => void (publish.current = onConfirmed), [onConfirmed]);
  const [entries, setEntries] = useState<OriginalCommandEntry[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [review, setReview] = useState<TripLifecycleContext | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [expired, setExpired] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  useLayoutEffect(() => {
    let live = true,
      unwatch = () => {},
      unactor = () => {},
      unrepo = () => {};
    let b: Binding | null = null;
    void (async () => {
      try {
        b = tripLifecycleDialogBinding(repo, selector, () => live);
        const active = b;
        binding.current = active;
        const expire = () => {
          if (live) {
            live = false;
            setEntries([]);
            setSelected(null);
            setReview(null);
            setError('');
            setNotice('');
            setExpired(true);
            setBusy(false);
            setLoading(false);
          }
        };
        const observe = () => {
          if (!active.current()) expire();
        };
        unwatch = onPrivateSessionEnd(expire);
        unactor = onFamilyActorChange(observe);
        unrepo = repo.subscribeContext(observe);
        const rows = await active.read();
        active.check();
        setEntries(rows);
        const pending = rows.find((e) => e.state === 'pending');
        setSelected(pending?.id ?? null);
        if (!pending && !isEffectivelyOffline()) {
          const w = await active.open();
          const value = await w.observe();
          active.check();
          setReview(value);
        }
      } catch (e) {
        if (live && (!b || b.current())) setError(e instanceof Error ? e.message : 'Trip action could not load.');
      } finally {
        if (live && (!b || b.current())) setLoading(false);
      }
    })();
    return () => {
      live = false;
      unwatch();
      unactor();
      unrepo();
      binding.current = null;
    };
  }, [repo, selector, action]);
  const frame: DialogFrame = {
    getBinding: () => binding.current,
    getFlight: () => flight.current,
    setFlight: (value) => {
      flight.current = value;
    },
    getIntent: () => intent.current,
    setIntent: (value) => {
      intent.current = value;
    },
    publish: (result, current) => publish.current(result, current),
    entries,
    selected,
    review,
    loading,
    busy,
    expired,
    error,
    notice,
    action,
    setEntries,
    setSelected,
    setReview,
    setBusy,
    setError,
    setNotice,
  };
  const entry = entries.find((e) => e.id === selected);
  return {
    entries,
    selected,
    review,
    loading,
    busy,
    expired,
    error,
    notice,
    entry,
    phase: entry ? checkedTripLifecycleEntry(entry).phase : null,
    select: (id: string) => lifecycleDialogActions(frame).select(id),
    refresh: () => lifecycleDialogActions(frame).refresh(),
    start: () => lifecycleDialogActions(frame).start(),
    action: (kind: Action) => lifecycleDialogActions(frame).action(kind),
  };
}
type DialogFrame = {
  getBinding(): Binding | null;
  getFlight(): Promise<void> | null;
  setFlight(value: Promise<void> | null): void;
  getIntent(): string | null;
  setIntent(value: string | null): void;
  publish(result: TripLifecycleListResult, current: () => boolean): Promise<void> | void;
  entries: OriginalCommandEntry[];
  selected: string | null;
  review: TripLifecycleContext | null;
  loading: boolean;
  busy: boolean;
  expired: boolean;
  error: string;
  notice: string;
  action: TripLifecycleAction;
  setEntries: Dispatch<SetStateAction<OriginalCommandEntry[]>>;
  setSelected: Dispatch<SetStateAction<string | null>>;
  setReview: Dispatch<SetStateAction<TripLifecycleContext | null>>;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string>>;
  setNotice: Dispatch<SetStateAction<string>>;
};
function lifecycleDialogActions(frame: DialogFrame) {
  const {
    getIntent,
    setIntent,
    publish,
    entries,
    selected,
    review,
    loading,
    busy,
    expired,
    error,
    notice,
    action,
    setEntries,
    setSelected,
    setReview,
    setError,
    setNotice,
  } = frame;
  const run = lifecycleDialogRunner(frame);
  const finish = async (b: Binding, w: Awaited<ReturnType<Binding['open']>>, saved: OriginalCommandEntry) => {
    setSelected(saved.id);
    const result = await b.confirm(w, saved);
    b.check();
    await publish(result, b.current);
    b.check();
  };
  const entry = entries.find((e) => e.id === selected),
    phase = entry ? checkedTripLifecycleEntry(entry).phase : null;
  return {
    entries,
    selected,
    review,
    loading,
    busy,
    expired,
    error,
    notice,
    entry,
    phase,
    select: (id: string) => {
      if (!busy) {
        setSelected(id || null);
        setError('');
        setNotice('');
      }
    },
    refresh: () =>
      run(async (b) => {
        const rows = await b.read();
        b.check();
        setEntries(rows);
        if (rows.some((e) => e.state === 'pending')) throw tripLifecycleFailure();
        const w = await b.open();
        const value = await w.observe();
        b.check();
        setSelected(null);
        setReview(value);
        setIntent(null);
      }),
    start: () =>
      run(async (b) => {
        if (!review) throw tripLifecycleFailure();
        const operation_id = getIntent() ?? crypto.randomUUID();
        setIntent(operation_id);
        const w = await b.open();
        b.check();
        let saved = (await w.entries()).find((e) => e.id === operation_id);
        if (!saved) saved = await w.prepare({ operation_id, action, context: review });
        b.check();
        setSelected(saved.id);
        if (checkedTripLifecycleEntry(saved).phase !== 'prepared') return;
        saved = await w.submit(saved);
        await finish(b, w, saved);
      }),
    action: (kind: Action) => {
      const expected = entry ? structuredClone(entry) : null;
      return run(async (b) => {
        if (!expected) throw tripLifecycleFailure();
        if (kind === 'withdraw') {
          await b.withdraw(expected);
          return;
        }
        const w = await b.open();
        b.check();
        const saved = kind === 'confirm' ? expected : await w[kind](expected);
        b.check();
        if (checkedTripLifecycleEntry(saved).phase === 'committed') await finish(b, w, saved);
        else if (kind === 'inspect' && saved.state === 'pending') setNotice('unknown');
      });
    },
  };
}

function lifecycleDialogRunner({
  getBinding,
  getFlight,
  setFlight,
  getIntent,
  setEntries,
  setSelected,
  setBusy,
  setError,
  setNotice,
}: DialogFrame) {
  const run = (work: (b: Binding) => Promise<void>) => {
    if (getFlight() !== null) return getFlight() ?? Promise.resolve();
    const b = getBinding();
    if (!b?.current()) return Promise.resolve();
    setBusy(true);
    setError('');
    setNotice('');
    const task = (async () => {
      try {
        b.check();
        await work(b);
      } catch (e) {
        if (b.current())
          setError(e instanceof Error ? e.message : 'Trip action not confirmed. Its saved request was preserved.');
      } finally {
        if (b.current()) {
          try {
            const rows = await b.read();
            b.check();
            setEntries(rows);
            const intended = getIntent();
            if (intended && rows.some((e) => e.id === intended)) setSelected((current) => current ?? intended);
          } catch (e) {
            if (b.current()) setError(e instanceof Error ? e.message : 'Saved Trip actions could not load.');
          }
          if (b.current()) setBusy(false);
        }
      }
    })();
    setFlight(task);
    void task.then(() => {
      if (getFlight() === task) setFlight(null);
    });
    return task;
  };
  return run;
}

import { useLayoutEffect, useRef, useState } from 'react';
import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { acquireLocalOriginalLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { onFamilyActorChange } from './actorEvents';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import type { FamilyFrontendRepository } from './repository';
import { planningCopyDialogPort, type RetainedCopyDialogPort } from './retainedCopyDialogPort';
import { tripPlanningCopyFailure } from './tripPlanningCopyOriginal';
type Published = Awaited<ReturnType<FamilyFrontendRepository['listTrips']>>;
type Binding = {
  check(): void;
  current(): boolean;
  read(): Promise<OriginalCommandEntry[]>;
  open(entry?: OriginalCommandEntry): ReturnType<RetainedCopyDialogPort['open']>;
  withdraw(entry: OriginalCommandEntry): Promise<unknown>;
};
export function useTripPlanningCopyDialog(
  repo: FamilyFrontendRepository,
  selector: number,
  title: string,
  onCopied: (result: Published) => void,
  port: RetainedCopyDialogPort = planningCopyDialogPort
) {
  const binding = useRef<Binding | null>(null),
    intent = useRef<{ operation_id: string; title: string } | null>(null),
    flight = useRef<Promise<void> | null>(null),
    publish = useRef(onCopied);
  useLayoutEffect(() => {
    publish.current = onCopied;
  }, [onCopied]);
  const [entries, setEntries] = useState<OriginalCommandEntry[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [expired, setExpired] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  useLayoutEffect(() => {
    let live = true;
    setEntries([]);
    setSelected(null);
    setLoading(true);
    setBusy(false);
    setExpired(false);
    setError('');
    setNotice('');
    intent.current = null;
    flight.current = null;
    let unwatch = () => {},
      unactor = () => {},
      unrepo = () => {};
    try {
      const owner = captureWriteSession(),
        ids = repo.knownViews()?.ids;
      if (!ids || !port.enabled()) throw tripPlanningCopyFailure();
      const trip = ids.uuid('trip', selector),
        context = repo.captureContext(trip, { revision: false }),
        origin = getSupabaseUrl();
      const check = () => {
        owner.assertCurrent();
        context.assertCurrent();
        if (!live || !port.enabled() || origin !== getSupabaseUrl() || repo.knownViews()?.ids !== ids)
          throw tripPlanningCopyFailure();
      };
      const current = () => {
        try {
          check();
          return true;
        } catch {
          return false;
        }
      };
      const read = async () => {
        check();
        const rows = await port.read(owner);
        check();
        return rows
          .filter((e) => {
            const p = port.checked(e).original;
            if (p.command.scope.trip_id !== trip) return false;
            if (e.row.tripId !== selector) throw tripPlanningCopyFailure();
            return true;
          })
          .sort((a, b) => b.row.createdAt - a.row.createdAt || a.id.localeCompare(b.id));
      };
      const expire = () => {
        if (live) {
          live = false;
          setEntries([]);
          setSelected(null);
          setExpired(true);
          setBusy(false);
          setLoading(false);
        }
      };
      const observe = () => {
        if (!current()) expire();
      };
      const b: Binding = {
        check,
        current,
        read,
        open: (entry) =>
          port.open(repo, { source: () => origin, disposed: () => !current(), canDispatch: port.enabled }, trip, entry),
        withdraw: async (entry) => {
          const release = await acquireLocalOriginalLock(owner);
          try {
            check();
            if (!release) throw tripPlanningCopyFailure();
            return await port.withdraw(owner, entry);
          } finally {
            release?.();
          }
        },
      };
      binding.current = b;
      unwatch = onPrivateSessionEnd(expire);
      unactor = onFamilyActorChange(observe);
      unrepo = repo.subscribeContext(observe);
      void read().then(
        (rows) => {
          if (b.current()) {
            setEntries(rows);
            setSelected((rows.find((e) => e.state === 'pending') ?? rows[0])?.id ?? null);
            setLoading(false);
          }
        },
        (e) => {
          if (b.current()) {
            setError(e instanceof Error ? e.message : 'Unable to read saved copy requests.');
            setLoading(false);
          }
        }
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Reopen the Trip list before copying.');
      setLoading(false);
      binding.current = null;
    }
    return () => {
      live = false;
      unwatch();
      unactor();
      unrepo();
      binding.current = null;
    };
  }, [repo, selector, port]);
  const entry = entries.find((e) => e.id === selected),
    checked = entry ? port.checked(entry) : null;
  const run = (work: (b: Binding) => Promise<void>) => {
    if (flight.current !== null) return flight.current;
    const b = binding.current;
    if (!b?.current()) return Promise.resolve();
    setBusy(true);
    setError('');
    setNotice('');
    const promise = (async () => {
      try {
        b.check();
        await work(b);
      } catch (e) {
        if (b.current()) setError(e instanceof Error ? e.message : 'Copy not confirmed. Check the saved request.');
      } finally {
        if (b.current()) {
          try {
            const rows = await b.read();
            b.check();
            setEntries(rows);
            if (intent.current && rows.some((e) => e.id === intent.current?.operation_id))
              setSelected((current) => current ?? intent.current?.operation_id ?? null);
          } catch (e) {
            if (b.current()) setError(e instanceof Error ? e.message : 'Saved copies could not be read.');
          }
          if (b.current()) setBusy(false);
        }
      }
    })();
    flight.current = promise;
    void promise.then(() => {
      if (flight.current === promise) flight.current = null;
    });
    return promise;
  };
  const finish = async (w: Awaited<ReturnType<Binding['open']>>, saved: OriginalCommandEntry, b: Binding) => {
    b.check();
    setSelected(saved.id);
    await w.confirm(saved, (result) => {
      b.check();
      publish.current(result);
    });
  };
  return {
    checked: port.checked,
    entries,
    selected,
    loading,
    busy,
    expired,
    error,
    notice,
    phase: checked?.phase ?? null,
    entry,
    select: (id: string) => {
      if (!busy) {
        setSelected(id);
        setError('');
        setNotice('');
      }
    },
    newCopy: () => {
      if (!busy && !entries.some((e) => e.state === 'pending')) {
        intent.current = null;
        setSelected(null);
        setError('');
        setNotice('');
      }
    },
    reload: () =>
      run(async (b) => {
        const rows = await b.read();
        b.check();
        setEntries(rows);
        setSelected((rows.find((e) => e.state === 'pending') ?? rows[0])?.id ?? null);
      }),
    start: () =>
      run(async (b) => {
        intent.current ??= { operation_id: crypto.randomUUID(), title };
        const original = { ...intent.current },
          w = await b.open();
        b.check();
        let saved = (await w.entries()).find((e) => e.id === original.operation_id);
        if (!saved) saved = await w.prepare(original);
        b.check();
        setSelected(saved.id);
        if (port.checked(saved).phase !== 'prepared') return;
        saved = await w.submit(saved);
        await finish(w, saved, b);
      }),
    action: (kind: 'submit' | 'retry' | 'inspect' | 'cancel' | 'confirm' | 'withdraw') => {
      const expected = entry ? structuredClone(entry) : null;
      return run(async (b) => {
        if (!expected) throw tripPlanningCopyFailure();
        if (kind === 'withdraw') {
          await b.withdraw(expected);
          return;
        }
        const w = await b.open(expected);
        b.check();
        const saved = kind === 'confirm' ? expected : await w[kind](expected);
        const phase = port.checked(saved).phase;
        if (phase === 'committed') await finish(w, saved, b);
        else if (kind === 'inspect' && ['prepared', 'attempted', 'cancellation_pending'].includes(phase))
          setNotice('unknown');
      });
    },
  };
}

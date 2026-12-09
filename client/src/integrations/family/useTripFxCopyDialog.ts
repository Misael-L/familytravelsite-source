import { useLayoutEffect, useRef, useState } from 'react';
import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { acquireLocalOriginalLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { onFamilyActorChange } from './actorEvents';
import { createAuthenticatedTripFxCopyWorkspace } from './authenticatedTripFxCopyWorkspace';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import type { FamilyFrontendRepository } from './repository';
import { checkedTripFxCopyEntry, readTripFxCopyJournal, withdrawPreparedTripFxCopy } from './tripFxCopyJournal';
import { tripFxCopyFailure } from './tripFxCopyOriginal';
type Published = Awaited<ReturnType<FamilyFrontendRepository['listTrips']>>;
type Binding = {
  check(): void;
  current(): boolean;
  read(): Promise<OriginalCommandEntry[]>;
  open(): ReturnType<typeof createAuthenticatedTripFxCopyWorkspace>;
  withdraw(entry: OriginalCommandEntry): Promise<unknown>;
};
export function useTripFxCopyDialog(
  repo: FamilyFrontendRepository,
  selector: number,
  title: string,
  onCopied: (result: Published) => void
) {
  const binding = useRef<Binding | null>(null),
    intent = useRef<{ operation_id: string; title: string } | null>(null),
    flight = useRef<Promise<void> | null>(null),
    publish = useRef(onCopied);
  publish.current = onCopied;
  const [entries, setEntries] = useState<OriginalCommandEntry[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [expired, setExpired] = useState(false),
    [error, setError] = useState('');
  useLayoutEffect(() => {
    let live = true;
    setEntries([]);
    setSelected(null);
    setLoading(true);
    setBusy(false);
    setExpired(false);
    setError('');
    intent.current = null;
    flight.current = null;
    let unwatch = () => {},
      unactor = () => {},
      unrepo = () => {};
    try {
      const owner = captureWriteSession(),
        ids = repo.knownViews()?.ids;
      if (!ids) throw tripFxCopyFailure();
      const trip = ids.uuid('trip', selector),
        context = repo.captureContext(trip, { revision: false }),
        origin = getSupabaseUrl();
      const check = () => {
        owner.assertCurrent();
        context.assertCurrent();
        if (
          !live ||
          !expenseFxRecoveryQualificationEnabled() ||
          origin !== getSupabaseUrl() ||
          repo.knownViews()?.ids !== ids
        )
          throw tripFxCopyFailure();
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
        const snapshot = await readTripFxCopyJournal(owner);
        check();
        return snapshot.entries
          .filter((e) => {
            const p = checkedTripFxCopyEntry(e).original;
            if (p.command.scope.trip_id !== trip) return false;
            if (e.row.tripId !== selector) throw tripFxCopyFailure();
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
        open: () =>
          createAuthenticatedTripFxCopyWorkspace(
            repo,
            { source: () => origin, disposed: () => !current(), canDispatch: expenseFxRecoveryQualificationEnabled },
            trip
          ),
        withdraw: async (entry) => {
          const release = await acquireLocalOriginalLock(owner);
          try {
            check();
            if (!release) throw tripFxCopyFailure();
            return await withdrawPreparedTripFxCopy(owner, entry);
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
  }, [repo, selector]);
  const entry = entries.find((e) => e.id === selected),
    checked = entry ? checkedTripFxCopyEntry(entry) : null;
  const run = (work: (b: Binding) => Promise<void>) => {
    if (flight.current) return flight.current;
    const b = binding.current;
    if (!b?.current()) return Promise.resolve();
    setBusy(true);
    setError('');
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
    entries,
    selected,
    loading,
    busy,
    expired,
    error,
    phase: checked?.phase ?? null,
    entry,
    select: (id: string) => {
      if (!busy) {
        setSelected(id);
        setError('');
      }
    },
    newCopy: () => {
      if (!busy && !entries.some((e) => e.state === 'pending')) {
        intent.current = null;
        setSelected(null);
        setError('');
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
        if (checkedTripFxCopyEntry(saved).phase !== 'prepared') return;
        saved = await w.submit(saved);
        await finish(w, saved, b);
      }),
    action: (kind: 'submit' | 'retry' | 'inspect' | 'confirm' | 'withdraw') => {
      const expected = entry ? structuredClone(entry) : null;
      return run(async (b) => {
        if (!expected) throw tripFxCopyFailure();
        if (kind === 'withdraw') {
          await b.withdraw(expected);
          return;
        }
        const w = await b.open();
        b.check();
        const saved = kind === 'confirm' ? expected : await w[kind](expected);
        await finish(w, saved, b);
      });
    },
  };
}

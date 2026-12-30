import { useLayoutEffect, useRef, useState } from 'react';
import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { onFamilyActorChange } from './actorEvents';
import type { FamilyFrontendRepository } from './repository';
import { prepareTripPeopleCommand, type TripPeopleContext, type TripPeopleDesired } from './tripPeopleCommandContract';
import type { TripPeopleView } from './tripPeopleContract';
import { tripPeopleEditorBinding } from './tripPeopleEditorBinding';
import { checkedTripPeopleEntry } from './tripPeopleJournal';
import { tripPeopleFailure } from './tripPeopleOriginal';
type Binding = Awaited<ReturnType<typeof tripPeopleEditorBinding>>;
type Action = 'submit' | 'retry' | 'inspect' | 'cancel' | 'withdraw';
type Review = { desired: TripPeopleDesired; context: TripPeopleContext; operation_id: string };
export function useTripPeopleEditor(
  repo: FamilyFrontendRepository,
  tripId: number,
  onConfirmed: (current: () => boolean) => Promise<void> | void
) {
  const binding = useRef<Binding | null>(null),
    flight = useRef<Promise<void> | null>(null),
    intent = useRef<(Review & { operation_id: string }) | null>(null),
    publish = useRef(onConfirmed);
  useLayoutEffect(() => {
    publish.current = onConfirmed;
  }, [onConfirmed]);
  const [bound, setBound] = useState<Binding | null>(null),
    [armed, setArmed] = useState(false),
    [view, setView] = useState<TripPeopleView | null>(null),
    [entries, setEntries] = useState<OriginalCommandEntry[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [draft, setDraft] = useState<TripPeopleDesired | null>(null),
    [review, setReview] = useState<Review | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [expired, setExpired] = useState(false),
    [error, setError] = useState(false),
    [notice, setNotice] = useState<'saved' | 'unknown' | null>(null);
  useLayoutEffect(() => {
    let live = true;
    const stops: (() => void)[] = [];
    const expire = () => {
      if (!live) return;
      live = false;
      binding.current = null;
      setBound(null);
      intent.current = null;
      setArmed(false);
      setView(null);
      setEntries([]);
      setSelected(null);
      setDraft(null);
      setReview(null);
      setNotice(null);
      setError(false);
      setExpired(true);
      setBusy(false);
      setLoading(false);
    };
    const observe = () => {
      if (binding.current && !binding.current.current()) expire();
    };
    stops.push(
      onPrivateSessionEnd(expire),
      onFamilyActorChange(observe),
      repo.subscribeContext(observe),
      useTripStore.subscribe(observe)
    );
    void (async () => {
      try {
        const b = await tripPeopleEditorBinding(repo, tripId, () => live);
        if (!live) return;
        binding.current = b;
        setBound(b);
        const rows = await b.read();
        b.check();
        setEntries(rows);
        setSelected(rows.find((e) => e.state === 'pending')?.id ?? null);
        if (!isEffectivelyOffline()) {
          const value = await b.load();
          b.check();
          setView(value);
        }
      } catch {
        if (live) setError(true);
      } finally {
        if (live) setLoading(false);
      }
    })();
    return () => {
      live = false;
      binding.current = null;
      for (const stop of stops) stop();
    };
  }, [repo, tripId]);
  const valid = () => !!binding.current?.current();
  const run = (work: (b: Binding) => Promise<void>) => {
    if (flight.current !== null) return flight.current;
    const b = binding.current;
    if (!b?.current()) return Promise.resolve();
    setBusy(true);
    setError(false);
    setNotice(null);
    const task = (async () => {
      try {
        await work(b);
      } catch {
        if (b.current()) setError(true);
      } finally {
        if (b.current()) {
          try {
            const rows = await b.read();
            b.check();
            setEntries(rows);
            const pending = rows.find((e) => e.state === 'pending');
            if (pending) setSelected(pending.id);
            else if (intent.current && rows.some((e) => e.id === intent.current?.operation_id))
              setSelected(intent.current.operation_id);
          } catch {
            if (b.current()) setError(true);
          }
          if (b.current()) setBusy(false);
        }
      }
    })();
    flight.current = task;
    void task.then(() => {
      if (flight.current === task) flight.current = null;
    });
    return task;
  };
  const ended = expired || !!(bound && !bound.current());
  const entry = entries.find((e) => e.id === selected),
    pending = entries.some((e) => e.state === 'pending');
  const reset = () => {
    intent.current = null;
    setArmed(false);
    setDraft(null);
    setReview(null);
  };
  const finish = async (b: Binding, e: OriginalCommandEntry) => {
    b.check();
    setSelected(e.id);
    reset();
    setView(null);
    const value = await b.confirm(e);
    b.check();
    setView(value);
    setNotice('saved');
    await publish.current(b.current);
    b.check();
  };
  return {
    view: ended ? null : view,
    entries: ended ? [] : entries,
    selected: ended ? null : selected,
    draft: ended ? null : draft,
    review: ended ? null : review,
    entry: ended ? undefined : entry,
    phase: !ended && entry ? checkedTripPeopleEntry(entry).phase : null,
    loading,
    busy,
    expired: ended,
    error,
    notice,
    pending,
    armed: !ended && armed,
    begin: (desired: TripPeopleDesired) => {
      if (!valid() || busy || loading || pending || intent.current) return;
      setSelected(null);
      setDraft(structuredClone(desired));
      setReview(null);
      setNotice(null);
      setError(false);
    },
    changeName: (name: string) => {
      if (!valid() || busy || review || intent.current || draft?.kind !== 'guest') return;
      setDraft({ ...draft, name });
    },
    edit: () => {
      if (valid() && !busy && !intent.current) {
        setReview(null);
        setError(false);
      }
    },
    select: (id: string) => {
      if (!valid() || busy) return;
      setSelected(id);
      reset();
      setNotice(null);
      setError(false);
    },
    refresh: () =>
      run(async (b) => {
        const rows = await b.read();
        b.check();
        const value = await b.load();
        b.check();
        setView(value);
        if (!rows.some((e) => e.state === 'pending')) {
          reset();
          setSelected(null);
        }
      }),
    reviewChange: () =>
      run(async (b) => {
        if (!draft || pending || intent.current) throw tripPeopleFailure();
        const desired = structuredClone(draft),
          w = await b.open();
        b.check();
        const subject =
          desired.kind === 'membership'
            ? desired.person_id
            : desired.kind === 'guest'
              ? desired.guest_person_id
              : desired.target_person_id;
        const context = await w.observe(desired.kind, subject);
        b.check();
        const operation_id = crypto.randomUUID();
        prepareTripPeopleCommand(context, desired, operation_id, context.scope);
        setReview({ desired, context, operation_id });
      }),
    save: () =>
      run(async (b) => {
        if (!review || pending) throw tripPeopleFailure();
        const original = intent.current ?? structuredClone(review);
        intent.current = original;
        setArmed(true);
        const w = await b.open();
        b.check();
        let e = (await b.read()).find((e) => e.id === original.operation_id);
        b.check();
        if (!e) e = await w.prepare(original);
        b.check();
        setSelected(e.id);
        if (checkedTripPeopleEntry(e).phase === 'prepared') e = await w.submit(e);
        b.check();
        if (checkedTripPeopleEntry(e).phase === 'committed') await finish(b, e);
      }),
    action: (kind: Action) => {
      const expected = entry ? structuredClone(entry) : null;
      return run(async (b) => {
        if (!expected) throw tripPeopleFailure();
        let saved: OriginalCommandEntry;
        if (kind === 'withdraw') saved = await b.withdraw(expected);
        else {
          const w = await b.open();
          b.check();
          saved = await w[kind](expected);
        }
        b.check();
        if (checkedTripPeopleEntry(saved).phase === 'committed') await finish(b, saved);
        else if (saved.state === 'pending') setNotice('unknown');
        else {
          reset();
          setSelected(saved.id);
        }
      });
    },
  };
}

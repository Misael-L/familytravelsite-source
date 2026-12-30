import { useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { onFamilyActorChange } from './actorEvents';
import type { FamilyFrontendRepository } from './repository';
import { parseTripInvitationCommand, type TripInvitationCommand } from './tripInvitationCommand';
import type { parseTripInvitationContext } from './tripInvitationContext';
import { tripInvitationEditorBinding } from './tripInvitationEditorBinding';
import { checkedTripSharingEntry as checkedTripInvitationEntry } from './tripSharingJournal';
import { tripSharingFailure as tripInvitationFailure } from './tripSharingOriginal';
import { tripSharingCommandsQualified } from './tripSharingQualification';
type Binding = Awaited<ReturnType<typeof tripInvitationEditorBinding>>;
type Action = 'submit' | 'retry' | 'inspect' | 'cancel' | 'withdraw';
type Review = { command: TripInvitationCommand; operation_id: string };
type TripInvitationView = Awaited<ReturnType<typeof parseTripInvitationContext>>;
export function useTripInvitationEditor(repo: FamilyFrontendRepository, token: string) {
  const binding = useRef<Binding | null>(null),
    flight = useRef<Promise<void> | null>(null),
    intent = useRef<(Review & { operation_id: string }) | null>(null),
    navigate = useNavigate();
  const [bound, setBound] = useState<Binding | null>(null),
    [armed, setArmed] = useState(false),
    [view, setView] = useState<TripInvitationView | null>(null),
    [entries, setEntries] = useState<OriginalCommandEntry[]>([]),
    [selected, setSelected] = useState<string | null>(null),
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
        const b = await tripInvitationEditorBinding(repo, token, () => live);
        if (!live) return;
        binding.current = b;
        setBound(b);
        const rows = await b.read();
        b.check();
        setEntries(rows);
        setSelected(rows.find((e) => e.state === 'pending')?.id ?? null);
        if (!isEffectivelyOffline() && tripSharingCommandsQualified()) {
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
  }, [repo, token]);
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
    setReview(null);
  };
  const finish = async (b: Binding, e: OriginalCommandEntry) => {
    b.check();
    setSelected(e.id);
    reset();
    setView(null);
    setNotice('saved');
  };
  return {
    view: ended ? null : view,
    entries: ended ? [] : entries,
    selected: ended ? null : selected,
    review: ended ? null : review,
    entry: ended ? undefined : entry,
    phase: !ended && entry ? checkedTripInvitationEntry(entry).phase : null,
    loading,
    busy,
    expired: ended,
    error,
    notice,
    pending,
    armed: !ended && armed,
    select: (id: string) => {
      if (!valid() || busy) return;
      setSelected(id);
      reset();
      setNotice(null);
      setError(false);
    },
    openTrip: () =>
      run(async (b) => {
        const native = await b.destination(
          entry && checkedTripInvitationEntry(entry).phase === 'committed' ? entry : undefined
        );
        b.check();
        void navigate('/trips/' + native);
      }),
    edit: () => {
      if (valid() && !busy && !intent.current) setReview(null);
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
        if (!view || pending || intent.current || view.admission.already_attending) throw tripInvitationFailure();
        const context = await b.load();
        b.check();
        if (context.admission.already_attending) throw tripInvitationFailure();
        const operation_id = crypto.randomUUID();
        const command = parseTripInvitationCommand({
          format: 'family.trip-invitation-command.v1',
          operation_id,
          scope: context.scope,
          link_id: context.link.link_id,
          token_sha256: b.hash,
          expected_revision: context.expected_revision,
          subject_sha256: context.subject_sha256,
        });
        setView(context);
        setReview({ command, operation_id });
      }),
    save: () =>
      run(async (b) => {
        if (!review || pending) throw tripInvitationFailure();
        const original = intent.current ?? structuredClone(review);
        intent.current = original;
        setArmed(true);
        const w = await b.open(original.command.scope.trip_id);
        b.check();
        let e = (await b.read()).find((e) => e.id === original.operation_id);
        b.check();
        if (!e) e = await w.prepare(original.command);
        b.check();
        setSelected(e.id);
        if (checkedTripInvitationEntry(e).phase === 'prepared') e = await w.submit(e);
        b.check();
        if (checkedTripInvitationEntry(e).phase === 'committed') await finish(b, e);
      }),
    action: (kind: Action) => {
      const expected = entry ? structuredClone(entry) : null;
      return run(async (b) => {
        if (!expected) throw tripInvitationFailure();
        let saved: OriginalCommandEntry;
        if (kind === 'withdraw') saved = await b.withdraw(expected);
        else {
          const w = await b.open(checkedTripInvitationEntry(expected).original.command.scope.trip_id);
          b.check();
          saved = await w[kind](expected);
        }
        b.check();
        if (checkedTripInvitationEntry(saved).phase === 'committed') await finish(b, saved);
        else if (saved.state === 'pending') setNotice('unknown');
        else {
          reset();
          setSelected(saved.id);
        }
      });
    },
  };
}

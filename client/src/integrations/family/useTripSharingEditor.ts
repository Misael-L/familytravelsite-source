import { useLayoutEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { onFamilyActorChange } from './actorEvents';
import type { FamilyFrontendRepository } from './repository';
import {
  createTripLinkSecret,
  type parseTripLinkContext,
  type tripLinkPermissions,
  type TripLinkPurpose,
} from './tripLinkLifecycleContract';
import { parseTripSharingCommand, type TripSharingCommand } from './tripSharingCommandContract';
import { tripSharingEditorBinding } from './tripSharingEditorBinding';
import { checkedTripSharingEntry } from './tripSharingJournal';
import { tripSharingFailure } from './tripSharingOriginal';
import { tripSharingCommandsQualified } from './tripSharingQualification';
type Binding = Awaited<ReturnType<typeof tripSharingEditorBinding>>;
type Action = 'submit' | 'retry' | 'inspect' | 'cancel' | 'withdraw';
type View = ReturnType<typeof parseTripLinkContext>;
type Desired = { kind: 'issue'; permissions: z.infer<typeof tripLinkPermissions>; days: number } | { kind: 'revoke' };
type Review = { command: TripSharingCommand; operation_id: string };
export function useTripSharingEditor(
  repo: FamilyFrontendRepository,
  tripId: number,
  purpose: TripLinkPurpose = 'public_read'
) {
  const binding = useRef<Binding | null>(null),
    flight = useRef<Promise<void> | null>(null),
    intent = useRef<(Review & { operation_id: string }) | null>(null),
    secret = useRef<{ operation_id: string; token: string } | null>(null);
  const [bound, setBound] = useState<Binding | null>(null),
    [armed, setArmed] = useState(false),
    [view, setView] = useState<View | null>(null),
    [entries, setEntries] = useState<OriginalCommandEntry[]>([]),
    [selected, setSelected] = useState<string | null>(null),
    [draft, setDraft] = useState<Desired | null>(null),
    [review, setReview] = useState<Review | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [expired, setExpired] = useState(false),
    [error, setError] = useState(false),
    [notice, setNotice] = useState<'saved' | 'unknown' | null>(null),
    [link, setLink] = useState<{ id: string; token: string } | null>(null),
    [copied, setCopied] = useState(false);
  useLayoutEffect(() => {
    let live = true;
    const stops: (() => void)[] = [];
    const expire = () => {
      if (!live) return;
      live = false;
      binding.current = null;
      setBound(null);
      intent.current = null;
      secret.current = null;
      setLink(null);
      setCopied(false);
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
        const b = await tripSharingEditorBinding(repo, tripId, () => live, purpose);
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
      secret.current = null;
      for (const stop of stops) stop();
    };
  }, [repo, tripId, purpose]);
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
  const visibleEntries = entries.filter((e) => {
    const c = checkedTripSharingEntry(e).original.command;
    return c.format === 'family.trip-link-command.v1' && c.purpose === purpose;
  });
  const entry = visibleEntries.find((e) => e.id === selected),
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
    const bearer = secret.current?.operation_id === e.id ? secret.current.token : null;
    reset();
    setLink(null);
    setCopied(false);
    setView(null);
    const value = await b.confirm(e);
    b.check();
    setView(value);
    setNotice('saved');
    const c = checkedTripSharingEntry(e).original.command;
    if (
      bearer &&
      c.format === 'family.trip-link-command.v1' &&
      c.purpose === purpose &&
      c.desired.kind === 'issue' &&
      value.state.current?.link_id === c.desired.link_id &&
      !value.state.current.expired
    )
      setLink({ id: c.desired.link_id, token: bearer });
    secret.current = null;
  };
  return {
    view: ended ? null : view,
    url:
      !ended && link && view?.state.current?.link_id === link.id && !view.state.current.expired
        ? `${window.location.origin}/${purpose === 'trip_invite' ? 'join' : 'shared'}/${link.token}`
        : null,
    copied: !ended && copied,
    copy: () =>
      run(async (b) => {
        if (!link) throw tripSharingFailure();
        const now = await b.load();
        b.check();
        setView(now);
        if (now.state.current?.link_id !== link.id || now.state.current.expired) {
          setLink(null);
          throw tripSharingFailure();
        }
        await navigator.clipboard.writeText(
          `${window.location.origin}/${purpose === 'trip_invite' ? 'join' : 'shared'}/${link.token}`
        );
        b.check();
        setCopied(true);
      }),
    entries: ended ? [] : visibleEntries,
    selected: ended ? null : selected,
    draft: ended ? null : draft,
    review: ended ? null : review,
    entry: ended ? undefined : entry,
    phase: !ended && entry ? checkedTripSharingEntry(entry).phase : null,
    loading,
    busy,
    expired: ended,
    error,
    notice,
    pending,
    armed: !ended && armed,
    begin: (desired: Desired) => {
      if (!valid() || busy || loading || pending || intent.current) return;
      setSelected(null);
      setDraft(structuredClone(desired));
      setReview(null);
      setNotice(null);
      setError(false);
    },
    edit: () => {
      if (valid() && !busy && !intent.current) {
        setReview(null);
        secret.current = null;
        setError(false);
      }
    },
    select: (id: string) => {
      if (!valid() || busy) return;
      setSelected(id);
      reset();
      secret.current = null;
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
        if (value.state.current?.link_id !== link?.id || value.state.current?.expired) {
          setLink(null);
          setCopied(false);
        }
        if (!rows.some((e) => e.state === 'pending')) {
          reset();
          setSelected(null);
        }
      }),
    reviewChange: () =>
      run(async (b) => {
        if (!draft || pending || intent.current) throw tripSharingFailure();
        const desired = structuredClone(draft),
          w = await b.open();
        b.check();
        const context = await w.observeLink(purpose);
        b.check();
        if (desired.kind === 'issue' && (!context.admission.issue || ![1, 7, 30].includes(desired.days)))
          throw tripSharingFailure();
        const operation_id = crypto.randomUUID();
        const bearer = desired.kind === 'issue' ? await createTripLinkSecret(purpose) : null;
        b.check();
        const command = parseTripSharingCommand({
          format: 'family.trip-link-command.v1',
          operation_id,
          scope: context.scope,
          purpose,
          expected_trip_revision: context.expected_trip_revision,
          expected_link_revision: context.state.revision,
          desired:
            desired.kind === 'revoke'
              ? { kind: 'revoke' }
              : {
                  kind: 'issue',
                  link_id: crypto.randomUUID(),
                  token_sha256: bearer!.token_sha256,
                  expires_at: new Date(Date.now() + desired.days * 86400000).toISOString(),
                  permissions: purpose === 'trip_invite' ? null : desired.permissions,
                },
        });
        secret.current = bearer ? { operation_id, token: bearer.token } : null;
        setView(context);
        setReview({ command, operation_id });
      }),
    save: () =>
      run(async (b) => {
        if (!review || pending) throw tripSharingFailure();
        const original = intent.current ?? structuredClone(review);
        intent.current = original;
        setArmed(true);
        const w = await b.open();
        b.check();
        let e = (await b.read()).find((e) => e.id === original.operation_id);
        b.check();
        if (!e) e = await w.prepare(original.command);
        b.check();
        setSelected(e.id);
        if (checkedTripSharingEntry(e).phase === 'prepared') e = await w.submit(e);
        b.check();
        if (checkedTripSharingEntry(e).phase === 'committed') await finish(b, e);
      }),
    action: (kind: Action) => {
      const expected = entry ? structuredClone(entry) : null;
      return run(async (b) => {
        if (!expected) throw tripSharingFailure();
        let saved: OriginalCommandEntry;
        if (kind === 'withdraw') saved = await b.withdraw(expected);
        else {
          const w = await b.open();
          b.check();
          saved = await w[kind](expected);
        }
        b.check();
        if (checkedTripSharingEntry(saved).phase === 'committed') await finish(b, saved);
        else if (saved.state === 'pending') setNotice('unknown');
        else {
          reset();
          setSelected(saved.id);
        }
      });
    },
  };
}

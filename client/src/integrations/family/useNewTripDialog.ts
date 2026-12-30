import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react';
import type { NewTripDraftHead, NewTripDraftRevision } from '../../db/newTripDraftRows';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { normalizeImageFile } from '../../utils/convertHeic';
import { onFamilyActorChange } from './actorEvents';
import { openAuthenticatedNewTripWorkspace } from './authenticatedNewTripWorkspace';
import type { NewTripDraft } from './newTripDraftContract';
import { parseNewTripDraft } from './newTripDraftContract';
import type { NewTripSubmissionView } from './newTripSubmissionJournal';
import { newTripCommandFromDraft } from './newTripSubmissionState';
import type { FamilyFrontendRepository } from './repository';
type Binding = Awaited<ReturnType<typeof openAuthenticatedNewTripWorkspace>>;
type Saved = { head: NewTripDraftHead; revision: NewTripDraftRevision };
export function emptyNewTripDraft(person: string, currency: string): NewTripDraft {
  return {
    format: 'family.new-trip-draft.v1',
    step: 'basics',
    fields: {
      name: '',
      notes: '',
      start_date: '',
      end_date: '',
      day_count: 7,
      currency_code: currency,
      country_ids: [],
      place_ids: [],
      traveler_person_ids: [person],
      primary_country_id: null,
      occasion: 'trip',
      reminder_days: 3,
    },
    labels: { countries: {}, places: {}, travelers: {} },
    queries: { cover: '', country: '', place: '' },
    custom_reminder: false,
    cover: { kind: 'none' },
  };
}
// This owner keeps autosave, close/dispose and dispatch on the same refs; command and
// recovery state machines are separate modules. Splitting these lifetimes risks late effects.
// eslint-disable-next-line max-lines-per-function
export function useNewTripDialog(repo: FamilyFrontendRepository, defaultCurrency: string) {
  const [saveError, setSaveError] = useState(false);
  const [binding, setBinding] = useState<Binding | null>(null),
    [draft, setDraft] = useState<NewTripDraft | null>(null),
    [saved, setSaved] = useState<Saved | null>(null),
    [choices, setChoices] = useState<Saved[]>([]),
    [submissions, setSubmissions] = useState<NewTripSubmissionView[]>([]),
    [busy, setBusy] = useState(false),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(false),
    [expired, setExpired] = useState(false),
    [loaded, setLoaded] = useState(false),
    [image, setImage] = useState<{ bytes: ArrayBuffer; mime: string } | null>(null);
  const defaultRef = useRef(defaultCurrency);
  useLayoutEffect(() => {
    defaultRef.current = defaultCurrency;
  }, [defaultCurrency]);
  const live = useRef(false),
    bound = useRef<Binding | null>(null),
    latest = useRef<NewTripDraft | null>(null),
    record = useRef<Saved | null>(null),
    dirty = useRef(false),
    pendingBytes = useRef<ArrayBuffer | undefined>(undefined),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    flight = useRef<Promise<Saved | null> | null>(null),
    action = useRef(false);
  const publish = (next: Saved) => {
    record.current = next;
    if (live.current) {
      setSaved(next);
      setChoices((rows) => [...rows.filter((r) => r.head.id !== next.head.id), next]);
    }
  };
  const flush = async (): Promise<Saved | null> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (flight.current !== null) return flight.current.then(() => (dirty.current ? flush() : record.current));
    const b = bound.current;
    if (!b || !record.current || !latest.current) return null;
    if (!dirty.current) return record.current;
    if (live.current) setSaving(true);
    const task = (async () => {
      try {
        while (dirty.current && record.current && latest.current) {
          const desired = parseNewTripDraft(latest.current),
            bytes = pendingBytes.current,
            current = record.current;
          dirty.current = false;
          try {
            const next = await b.save(
              current.head.id,
              current.head.revision,
              desired,
              desired.cover.kind === 'upload' ? bytes : undefined
            );
            publish(next);
            if (live.current) {
              setError(false);
              setSaveError(false);
            }
          } catch (e) {
            dirty.current = true;
            if (live.current) {
              setError(true);
              setSaveError(true);
            }
            throw e;
          }
        }
        return record.current;
      } finally {
        if (live.current) setSaving(false);
      }
    })();
    flight.current = task;
    try {
      return await task;
    } finally {
      if (flight.current === task) flight.current = null;
    }
  };
  const handleSaveFailure = () => {
    if (live.current) setError(true);
  };
  const update = (value: NewTripDraft, bytes?: ArrayBuffer) => {
    if (!live.current || !bound.current?.current() || action.current) return;
    let next: NewTripDraft;
    try {
      next = parseNewTripDraft(value);
    } catch {
      setError(true);
      setSaveError(true);
      return;
    }
    latest.current = next;
    if (bytes) pendingBytes.current = bytes;
    dirty.current = true;
    setDraft(next);
    setError(false);
    setSaving(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void flush().catch(handleSaveFailure);
    }, 250);
  };
  const install = async (b: Binding, next: Saved) => {
    await flush();
    b.check();
    record.current = next;
    latest.current = next.revision.draft;
    dirty.current = false;
    pendingBytes.current = undefined;
    if (!live.current) return;
    setSaved(next);
    setDraft(next.revision.draft);
    setImage(null);
    setError(false);
    if (next.revision.draft.cover.kind === 'upload') {
      const c = next.revision.draft.cover,
        data = await b.image(next.head.id, c.sha256);
      b.check();
      if (live.current && record.current?.head.id === next.head.id) {
        pendingBytes.current = data;
        setImage({ bytes: data, mime: c.mime_type });
      }
    }
  };
  const run = async (work: (b: Binding) => Promise<void>) => {
    const b = bound.current;
    if (action.current || !b?.current()) return;
    action.current = true;
    setBusy(true);
    setError(false);
    try {
      await flush();
      b.check();
      await work(b);
    } catch {
      if (live.current && b.current()) setError(true);
    } finally {
      if (live.current && b.current()) {
        try {
          const rows = await b.controller.read();
          b.check();
          if (live.current) setSubmissions(rows);
        } catch {
          setError(true);
        }
        setBusy(false);
      }
      action.current = false;
    }
  };
  const flushOnLifecycle = useEffectEvent(flush),
    installOnLifecycle = useEffectEvent(install);
  useLayoutEffect(() => {
    live.current = true;
    let disposed = false;
    const expire = () => {
      if (!live.current) return;
      disposed = true;
      live.current = false;
      bound.current?.dispose();
      bound.current = null;
      setBinding(null);
      setDraft(null);
      setSaved(null);
      setChoices([]);
      setSubmissions([]);
      setImage(null);
      setBusy(false);
      setSaving(false);
      setExpired(true);
    };
    const observe = () => {
      if (bound.current && !bound.current.current()) expire();
    };
    const stops = [onPrivateSessionEnd(expire), onFamilyActorChange(observe), repo.subscribeContext(observe)];
    void (async () => {
      try {
        const b = await openAuthenticatedNewTripWorkspace(repo, () => disposed);
        if (disposed) {
          b.dispose();
          return;
        }
        bound.current = b;
        setBinding(b);
        const [rows, originals] = await Promise.all([b.drafts(), b.controller.read()]);
        b.check();
        if (disposed) return;
        setChoices(rows.filter((r) => !r.head.archived));
        setSubmissions(originals);
        const existing = rows.find((r) => !r.head.archived);
        if (existing) await installOnLifecycle(b, existing);
        else {
          const value = emptyNewTripDraft(b.scope.person_id, defaultRef.current),
            next = await b.save(crypto.randomUUID(), 0, value);
          b.check();
          if (disposed) return;
          publish(next);
          latest.current = value;
          setDraft(value);
        }
      } catch {
        if (!disposed) setError(true);
      } finally {
        if (!disposed) setLoaded(true);
      }
    })();
    return () => {
      if (timer.current) clearTimeout(timer.current);
      void flushOnLifecycle().catch(handleSaveFailure);
      disposed = true;
      live.current = false;
      bound.current?.dispose();
      for (const stop of stops) stop();
    };
  }, [repo]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current || action.current || flight.current !== null) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  const own = saved ? submissions.filter((v) => v.original.draftId === saved.head.id) : [];
  const item = own.find((v) => !['cancelled', 'withdrawn'].includes(v.state.creation.status)) ?? own[own.length - 1];
  const locked = !!item && !['cancelled', 'withdrawn'].includes(item.state.creation.status);
  const canReview = () => {
    try {
      if (!saved || !draft || !binding) return false;
      newTripCommandFromDraft({ ...saved.revision, draft }, binding.scope, crypto.randomUUID());
      return true;
    } catch {
      return false;
    }
  };
  return {
    binding,
    draft,
    saved,
    choices,
    submissions,
    item,
    locked,
    busy,
    saving,
    error,
    expired,
    saveError,
    loaded,
    image,
    update,
    flush,
    retrySave: () => {
      void flush().catch(handleSaveFailure);
    },
    canReview,
    choose: (id: string) =>
      run(async (b) => {
        const next = choices.find((r) => r.head.id === id);
        if (next) await install(b, next);
      }),
    start: () =>
      run(async (b) => {
        const value = emptyNewTripDraft(b.scope.person_id, defaultRef.current),
          next = await b.save(crypto.randomUUID(), 0, value);
        publish(next);
        latest.current = value;
        setDraft(value);
        setImage(null);
        pendingBytes.current = undefined;
      }),
    pickImage: (file: File) =>
      run(async (b) => {
        if (file.size < 1 || file.size > 8388608) throw Error('Invalid cover image');
        const normal = await normalizeImageFile(file);
        b.check();
        if (
          !['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'].includes(normal.type) ||
          normal.size < 1 ||
          normal.size > 8388608
        )
          throw Error('Invalid cover image');
        const bytes = await normal.arrayBuffer();
        b.check();
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
          n.toString(16).padStart(2, '0')
        ).join('');
        b.check();
        const value = latest.current,
          current = record.current;
        if (!value || !current) throw Error('Missing draft');
        const next = parseNewTripDraft({
          ...value,
          cover: {
            kind: 'upload',
            sha256: hash,
            mime_type: normal.type,
            byte_size: bytes.byteLength,
            file_name: normal.name,
            last_modified: normal.lastModified,
          },
        });
        const result = await b.save(current.head.id, current.head.revision, next, bytes);
        b.check();
        publish(result);
        latest.current = next;
        pendingBytes.current = bytes;
        setDraft(next);
        setImage({ bytes, mime: normal.type });
      }),
    pickPhoto: (id: string) =>
      run(async (b) => {
        const current = record.current,
          value = latest.current;
        if (!current || !value) throw Error('Missing draft');
        const selection = await b.photo(current.head.id, id);
        b.check();
        const next = parseNewTripDraft({ ...value, cover: { kind: 'external', selection } }),
          result = await b.save(current.head.id, current.head.revision, next);
        b.check();
        publish(result);
        latest.current = next;
        setDraft(next);
        setImage(null);
        pendingBytes.current = undefined;
      }),
    submit: (onSubmitted: (id: string) => void) =>
      run(async (b) => {
        const current = record.current;
        if (!current) throw Error('Missing draft');
        const v = await b.controller.prepare(
          { draftId: current.head.id, revision: current.head.revision, sha256: current.revision.sha256 },
          crypto.randomUUID()
        );
        b.check();
        const rows = await b.controller.read();
        b.check();
        if (live.current) setSubmissions(rows);
        const created = await b.controller.sendCreation(v);
        b.check();
        if (created.original.command.cover.kind === 'upload') {
          await b.controller.sendCover(created);
          b.check();
        }
        const trip = created.state.creation.acknowledgement?.trip_id;
        if (!trip) throw Error('Missing confirmed Trip');
        const archived = await b.archive(current.head, true);
        publish({ ...current, head: archived });
        b.check();
        onSubmitted(trip);
      }),
    recover: (
      method:
        | 'sendCreation'
        | 'inspectCreation'
        | 'cancelCreation'
        | 'sendCover'
        | 'inspectCover'
        | 'cancelCover'
        | 'withdraw'
    ) =>
      run(async (b) => {
        if (item) await b.controller[method](item);
      }),
    finish: (onSubmitted: (id: string) => void) =>
      run(async (b) => {
        if (!item?.state.creation.acknowledgement?.trip_id || item.state.creation.status !== 'committed') return;
        if (
          item.original.command.cover.kind === 'upload' &&
          !['applied', 'cancelled'].includes(item.state.cover.status)
        )
          return;
        b.check();
        if (record.current) await b.archive(record.current.head, true);
        b.check();
        onSubmitted(item.state.creation.acknowledgement.trip_id);
      }),
    close: async (onClose: () => void) => {
      if (!bound.current) {
        onClose();
        return;
      }
      try {
        await flush();
        if (bound.current?.current() && !dirty.current) onClose();
      } catch {
        if (live.current) setError(true);
      }
    },
  };
}

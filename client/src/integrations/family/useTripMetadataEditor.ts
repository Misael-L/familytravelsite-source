import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { normalizeImageFile } from '../../utils/convertHeic';
import { onFamilyActorChange } from './actorEvents';
import type { FamilyFrontendRepository } from './repository';
import { parseTripCoverDesiredV2 } from './tripCoverCommandContract';
import { tripCoverPhotoSelectionDesired, type TripCoverPhotoSelection } from './tripCoverSelectionContract';
import { copyTripCoverUploadBytesV2 } from './tripCoverUploadFrame';
import { metadataBytesDigest, type TripHeaderFields } from './tripMetadataCommandContract';
import { tripMetadataEditorBinding } from './tripMetadataEditorBinding';
import {
  prepareTripMetadataEditorCommand,
  type TripMetadataEditorDesired,
  type TripMetadataEditorReview,
} from './tripMetadataEditorContract';
import { checkedRetainedTripMetadataEntry } from './tripMetadataJournal';
import { tripMetadataFailure } from './tripMetadataOriginal';

type Binding = Awaited<ReturnType<typeof tripMetadataEditorBinding>>;
type View = Awaited<ReturnType<Binding['load']>>;
type Rows = Awaited<ReturnType<Binding['read']>>;
type Review = TripMetadataEditorReview;
type Action = 'submit' | 'retry' | 'inspect' | 'cancel' | 'withdraw';
export function useTripMetadataEditor(
  repo: FamilyFrontendRepository,
  tripId: number,
  onConfirmed: (current: () => boolean) => Promise<void> | void
) {
  const binding = useRef<Binding | null>(null),
    flight = useRef<Promise<void> | null>(null),
    intent = useRef<Review | null>(null),
    publish = useRef(onConfirmed);
  useLayoutEffect(() => {
    publish.current = onConfirmed;
  }, [onConfirmed]);
  const [bound, setBound] = useState<Binding | null>(null),
    [view, setView] = useState<View | null>(null),
    [rows, setRows] = useState<Rows>([]),
    [selected, setSelected] = useState<string | null>(null),
    [draft, setDraft] = useState<TripHeaderFields | null>(null),
    [cover, setCover] = useState<Review['desired'] | null>(null),
    [image, setImage] = useState<ArrayBuffer | undefined>(),
    [verifiedPhoto, setVerifiedPhoto] = useState<TripCoverPhotoSelection | null>(null),
    [review, setReview] = useState<Review | null>(null),
    [armed, setArmed] = useState(false),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [expired, setExpired] = useState(false),
    [error, setError] = useState(false),
    [notice, setNotice] = useState<'saved' | 'unknown' | null>(null);
  const reset = () => {
    intent.current = null;
    setArmed(false);
    setReview(null);
    setCover(null);
    setImage(undefined);
    setVerifiedPhoto(null);
  };
  const install = (v: View) => {
    setView(v);
    setDraft({
      ...v.header.header,
      occasion: v.header.header.occasion ?? 'trip',
      reminder_days: v.header.header.reminder_days ?? 0,
    });
  };
  useLayoutEffect(() => {
    let live = true;
    const expire = () => {
      if (!live) return;
      live = false;
      binding.current = null;
      setBound(null);
      intent.current = null;
      setArmed(false);
      setView(null);
      setRows([]);
      setSelected(null);
      setDraft(null);
      setCover(null);
      setImage(undefined);
      setVerifiedPhoto(null);
      setSavedImage(undefined);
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
    const stops = [
      onPrivateSessionEnd(expire),
      onFamilyActorChange(observe),
      repo.subscribeContext(observe),
      useTripStore.subscribe(observe),
    ];
    void (async () => {
      try {
        const b = await tripMetadataEditorBinding(repo, tripId, () => live);
        if (!live) return;
        binding.current = b;
        setBound(b);
        const entries = await b.read();
        b.check();
        setRows(entries);
        setSelected(entries.find((e) => e.entry.state === 'pending')?.entry.id ?? null);
        if (!isEffectivelyOffline()) {
          const v = await b.load();
          b.check();
          install(v);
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
            const entries = await b.read();
            b.check();
            setRows(entries);
            const pending = entries.find((e) => e.entry.state === 'pending');
            if (pending) setSelected(pending.entry.id);
            else if (intent.current && entries.some((e) => e.entry.id === intent.current?.operation_id))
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
  const pending = rows.some((e) => e.entry.state === 'pending'),
    item = rows.find((e) => e.entry.id === selected);
  const [savedImage, setSavedImage] = useState<{ entry: OriginalCommandEntry; bytes: ArrayBuffer }>();
  useEffect(() => {
    let live = true;
    const b = binding.current,
      command = item?.original.command;
    if (
      b &&
      item &&
      command &&
      command.format !== 'family.trip-header-command.v1' &&
      command.desired.kind === 'upload'
    ) {
      void b.image(item.entry).then(
        (bytes) => {
          if (live && b.current()) setSavedImage({ entry: item.entry, bytes });
        },
        () => {
          if (live && b.current()) setError(true);
        }
      );
    }
    return () => {
      live = false;
    };
  }, [item, bound]);
  const editable = () => valid() && !busy && !loading && !pending && !review && !intent.current;
  const finish = async (b: Binding, e: OriginalCommandEntry) => {
    b.check();
    setSelected(e.id);
    reset();
    setDraft(null);
    setView(null);
    const v = await b.confirm(e);
    b.check();
    install(v);
    setNotice('saved');
    await b.refreshPlanner();
    b.check();
    await publish.current(b.current);
    b.check();
  };
  const ended = expired || !!(bound && !bound.current());
  return {
    current: valid,
    coverV2: !ended && bound?.coverV2 === true,
    verifiedPhoto: ended ? null : verifiedPhoto,
    view: ended ? null : view,
    rows: ended ? [] : rows,
    selected: ended ? null : selected,
    item: ended ? undefined : item,
    draft: ended ? null : draft,
    cover: ended ? null : cover,
    image: ended ? undefined : image,
    savedImage: !ended && savedImage?.entry === item?.entry ? savedImage?.bytes : undefined,
    review: ended ? null : review,
    armed: !ended && armed,
    loading,
    busy,
    error,
    notice,
    pending,
    expired: ended,
    changeHeader: (change: Partial<TripHeaderFields>) => {
      if (editable() && draft) {
        setDraft({ ...draft, ...change });
        setNotice(null);
      }
    },
    chooseCover: (desired: Extract<TripMetadataEditorDesired, { kind: 'cover' }>) => {
      if (editable()) {
        if (binding.current?.coverV2 && (desired.desired.kind === 'remote' || desired.desired.kind === 'external')) {
          setError(true);
          return;
        }
        setCover(structuredClone(desired));
        setImage(undefined);
        setVerifiedPhoto(null);
        setNotice(null);
      }
    },
    verifyPhoto: (photoId: string) => {
      if (!editable() || !binding.current?.coverV2) return Promise.resolve();
      return run(async (b) => {
        const photo = await (await b.open()).verifyPhoto(photoId);
        b.check();
        const desired = tripCoverPhotoSelectionDesired(photo, { trip_id: b.trip, photo_id: photoId });
        setCover({ kind: 'cover', desired });
        setImage(undefined);
        setVerifiedPhoto(photo);
        setNotice(null);
      });
    },
    pickImage: (file: File) => {
      if (!editable()) return Promise.resolve();
      return run(async (b) => {
        if (file.size < 1 || file.size > 8388608) throw tripMetadataFailure();
        const normalized = await normalizeImageFile(file);
        b.check();
        if (normalized.size < 1 || normalized.size > 8388608) throw tripMetadataFailure();
        const bytes = await normalized.arrayBuffer();
        b.check();
        const sha256 = await metadataBytesDigest(bytes);
        b.check();
        const desired = {
          kind: 'cover' as const,
          desired: parseTripCoverDesiredV2({
            kind: 'upload',
            sha256,
            mime_type: normalized.type,
            byte_size: bytes.byteLength,
          }),
        };
        const w = await b.open();
        b.check();
        const context = await w.observe('cover');
        b.check();
        await prepareTripMetadataEditorCommand(context, desired, crypto.randomUUID());
        b.check();
        setCover(desired);
        setVerifiedPhoto(null);
        setImage(bytes);
      });
    },
    edit: () => {
      if (valid() && !busy && !intent.current) {
        setReview(null);
        setError(false);
      }
    },
    select: (id: string) => {
      if (valid() && !busy) {
        setSelected(id);
        reset();
        setNotice(null);
        setError(false);
      }
    },
    refresh: () =>
      run(async (b) => {
        const v = await b.load();
        b.check();
        install(v);
        if (!(await b.read()).some((e) => e.entry.state === 'pending')) {
          b.check();
          reset();
          setSelected(null);
        }
      }),
    reviewChange: (kind: 'header' | 'cover') =>
      run(async (b) => {
        if (pending || intent.current || review) throw tripMetadataFailure();
        const desired: TripMetadataEditorDesired =
          kind === 'header' && draft
            ? { kind: 'header', fields: structuredClone(draft) }
            : kind === 'cover' && cover
              ? structuredClone(cover)
              : (() => {
                  throw tripMetadataFailure();
                })();
        const bytes = image ? copyTripCoverUploadBytesV2(image) : undefined,
          w = await b.open();
        b.check();
        const context = await w.observe(kind);
        b.check();
        const operation_id = crypto.randomUUID();
        await prepareTripMetadataEditorCommand(context, desired, operation_id);
        b.check();
        setSelected(null);
        setReview({ operation_id, context, desired, ...(kind === 'cover' && bytes ? { image: bytes } : {}) });
      }),
    save: () =>
      run(async (b) => {
        if (!review || pending) throw tripMetadataFailure();
        const original = intent.current ?? structuredClone(review);
        intent.current = original;
        setArmed(true);
        const w = await b.open();
        b.check();
        let e = (await b.read()).find((e) => e.entry.id === original.operation_id)?.entry;
        b.check();
        if (!e) e = await w.prepare(original);
        b.check();
        setSelected(e.id);
        if ((await checkedRetainedTripMetadataEntry(e)).phase === 'prepared') e = await w.submit(e);
        b.check();
        if ((await checkedRetainedTripMetadataEntry(e)).phase === 'committed') await finish(b, e);
      }),
    action: (kind: Action) => {
      const expected = item ? structuredClone(item.entry) : null;
      return run(async (b) => {
        if (!expected) throw tripMetadataFailure();
        const e = kind === 'withdraw' ? await b.withdraw(expected) : await (await b.open())[kind](expected);
        b.check();
        if ((await checkedRetainedTripMetadataEntry(e)).phase === 'committed') await finish(b, e);
        else if (e.state === 'pending') setNotice('unknown');
        else {
          reset();
          setSelected(e.id);
        }
      });
    },
  };
}

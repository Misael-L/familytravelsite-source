import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { offlineSessionEpoch } from '../../db/offlineDb';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { onFamilyActorChange } from './actorEvents';
import type { BookingImportSaveReference } from './bookingImportSaveBinding';
import { ImportNativeConfirmationFields } from './ImportNativeConfirmationFields';
import { ImportNativeDetails } from './ImportNativeDetails';
import { nativeDraftIdentity, type ImportNativeDraft, type ImportNativePayload } from './importNativeDraftContract';
import type {
  ImportNativeEditingSession,
  ImportNativeEditorPort,
  ImportNativeEditorSession,
} from './importNativeEditorPort';
import { importNativeEditorError } from './importNativeFieldPresentation';
import { emptyImportNativeReview, importNativeReviewChoices } from './importNativeReviewState';
import { ImportReviewContinuationPrompt } from './ImportReviewContinuationPrompt';
import { transportButton } from './transportFormStyles';

type Props = {
  port: ImportNativeEditorPort;
  tripId: string | number;
  reference: BookingImportSaveReference;
  onClose: () => void;
  onContinueReview?: (reference: BookingImportSaveReference) => void;
};
export function FamilyImportNativeEditor(props: Props) {
  const identity = useMemo(
    () => ({
      port: props.port,
      trip: props.tripId,
      job: props.reference.jobId,
      item: props.reference.itemId,
      revision: props.reference.revision,
      key: crypto.randomUUID(),
    }),
    [props.port, props.tripId, props.reference.jobId, props.reference.itemId, props.reference.revision]
  );
  return <NativeReload key={identity.key} {...props} />;
}
function NativeReload(props: Props) {
  const [reload, setReload] = useState({ id: 0, message: '' });
  return (
    <NativeOpening
      key={reload.id}
      {...props}
      message={reload.message}
      reopen={(message) => setReload((v) => ({ id: v.id + 1, message }))}
    />
  );
}
function NativeOpening({
  port,
  tripId,
  reference,
  onClose,
  message,
  reopen,
  onContinueReview,
}: Props & { message: string; reopen: (message: string) => void }) {
  useSyncExternalStore(onPrivateSessionEnd, offlineSessionEpoch);
  const [, force] = useState(0),
    [session, setSession] = useState<ImportNativeEditorSession | null>(null),
    [error, setError] = useState('');
  useEffect(() => onFamilyActorChange(() => force((v) => v + 1)), []);
  const ref = useMemo(
    () => ({ jobId: reference.jobId, itemId: reference.itemId, revision: reference.revision }),
    [reference.jobId, reference.itemId, reference.revision]
  );
  useEffect(() => {
    let ended = false,
      owned: ImportNativeEditorSession | undefined;
    void port
      .open({ tripId, reference: ref })
      .then((s) => {
        if (ended) {
          s.close();
          return;
        }
        owned = s;
        setSession(s);
      })
      .catch((e) => {
        if (!ended) setError(importNativeEditorError(e));
      });
    return () => {
      ended = true;
      owned?.close();
    };
  }, [port, tripId, ref]);
  return (
    <section aria-label="Imported booking details" className="min-w-0 space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Review booking details</h2>
        <button type="button" className={transportButton} onClick={onClose}>
          Back to source review
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {!session && !error && <p role="status">Loading current Trip and booking choices…</p>}
      {session && !session.current() ? (
        <p role="alert">This import editor session ended. Reopen the current Trip. Your kept work is available.</p>
      ) : session?.kind === 'editor' ? (
        <NativeEditing session={session} reopen={reopen} />
      ) : session?.kind === 'recovery' ? (
        <NativeRecovery session={session} onContinueReview={onContinueReview} />
      ) : null}
    </section>
  );
}
function NativeEditing({
  session: s,
  reopen,
}: {
  session: ImportNativeEditingSession;
  reopen: (message: string) => void;
}) {
  const [draft, setDraft] = useState(s.initial),
    [value, setValue] = useState<ImportNativePayload>(() => structuredClone(s.initial.payload)),
    [review, setReview] = useState(emptyImportNativeReview),
    [matches, setMatches] = useState(s.contextMatches),
    [routePending, setRoutePending] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [contextConfirmed, setContextConfirmed] = useState(false),
    [days, setDays] = useState<string[]>([]);
  const live = useRef(true),
    flight = useRef(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const current = () => live.current && s.current(),
    dirty = nativeDraftIdentity(value) !== nativeDraftIdentity(draft.payload);
  const run = async (work: () => Promise<void>) => {
    if (flight.current || !current()) return;
    flight.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await work();
    } catch (e) {
      if (current()) setError(importNativeEditorError(e));
    } finally {
      flight.current = false;
      if (current()) setBusy(false);
    }
  };
  const accept = (d: ImportNativeDraft) => {
    if (!current()) return;
    setDraft(d);
    setValue(structuredClone(d.payload));
    setReview(emptyImportNativeReview());
    setMessage('Booking details kept. Confirm each source field before saving.');
  };
  const change = (p: ImportNativePayload) => {
    setValue(p);
    setReview(emptyImportNativeReview());
    setMessage('');
  };
  return (
    <div className="space-y-4" aria-busy={busy}>
      <p className="text-sm">
        Choose Keep booking details to retain edits before closing. Keeping details does not save a booking.
      </p>
      {error && <p role="alert">{error}</p>}
      <p role="status">{busy ? 'Working…' : message}</p>
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <ImportNativeDetails session={s} value={value} change={change} disabled={busy} routePending={setRoutePending} />
      </fieldset>
      {!matches && (
        <fieldset disabled={busy || routePending} className="space-y-3 rounded-xl border border-edge p-3">
          <legend className="font-semibold">Review changed Trip choices</legend>
          <p className="text-sm">
            Your kept details use earlier Trip choices or a previous sign-in. Review the current dates, travelers and
            saved places above before continuing.
          </p>
          {s.changedDays.map((id) => {
            const old = draft.calendar.find((d) => d.id === id),
              now = (s.context.kind === 'transport' ? s.context.days : s.context.context.days).find((d) => d.id === id);
            return (
              <label key={id} className="flex gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={days.includes(id)}
                  onChange={(e) => setDays((v) => (e.target.checked ? [...v, id] : v.filter((d) => d !== id)))}
                />
                I reviewed Day {old?.day_index ?? now?.day_index}: {old?.civil_day ?? 'dates not chosen'} →{' '}
                {now?.civil_day ?? 'dates not chosen'}.
              </label>
            );
          })}
          <label className="flex gap-2 text-sm">
            <input type="checkbox" checked={contextConfirmed} onChange={(e) => setContextConfirmed(e.target.checked)} />
            I reviewed these details against the current Trip and sign-in.
          </label>
          <button
            type="button"
            className={transportButton}
            disabled={!contextConfirmed || days.length !== s.changedDays.length}
            onClick={() =>
              void run(async () => {
                const next = await s.revalidate(draft.revision, value, days);
                accept(next);
                if (current()) setMatches(true);
              })
            }
          >
            Keep details with current Trip choices
          </button>
        </fieldset>
      )}
      <button
        type="button"
        className={transportButton}
        disabled={busy || routePending || !matches}
        onClick={() => void run(async () => accept(await s.keep(draft.revision, value)))}
      >
        Keep booking details
      </button>
      {dirty && (
        <p role="status" className="text-sm">
          There are edits to keep before confirmation.
        </p>
      )}
      <fieldset disabled={busy || routePending || dirty || !matches} className="min-w-0 space-y-4">
        <ImportNativeConfirmationFields session={s} draft={draft} value={review} change={setReview} />
        <button
          type="button"
          className={transportButton}
          disabled={!review.details || !review.followups || review.fields.size !== draft.projection.fields.length}
          onClick={() =>
            void run(async () => {
              try {
                const result = await s.save(draft.revision, importNativeReviewChoices(draft, review));
                if (current())
                  reopen(
                    result.status === 'proposed'
                      ? 'Booking submitted for Family review; the Trip was refreshed.'
                      : 'Booking saved; the Trip was refreshed.'
                  );
              } catch (e) {
                if (current() && (await s.hasOriginal())) {
                  reopen(`${importNativeEditorError(e)} The original operation is kept below.`);
                  return;
                }
                throw e;
              }
            })
          }
        >
          Confirm and save complete booking
        </button>
      </fieldset>
    </div>
  );
}
function NativeRecovery({
  session: s,
  onContinueReview,
}: {
  session: Extract<ImportNativeEditorSession, { kind: 'recovery' }>;
  onContinueReview?: Props['onContinueReview'];
}) {
  const [busy, setBusy] = useState(false),
    [status, setStatus] = useState(''),
    [error, setError] = useState('');
  const live = useRef(true),
    flight = useRef(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const run = async (action: 'check' | 'retry' | 'cancel' | 'startAgain') => {
    if (flight.current || !s.current()) return;
    flight.current = true;
    setBusy(true);
    setError('');
    try {
      if (action === 'startAgain') {
        const ref = await s.startAgain();
        if (live.current && s.current()) onContinueReview?.(ref);
        return;
      }
      const result = await s.recovery[action]();
      if (live.current && s.current()) setStatus(result.status);
    } catch (e) {
      if (live.current && s.current()) setError(importNativeEditorError(e));
    } finally {
      flight.current = false;
      if (live.current && s.current()) setBusy(false);
    }
  };
  return (
    <div className="space-y-3" aria-busy={busy}>
      <p className="text-sm">
        This item has a retained original save. Check its result before taking another action. Retrying uses that same
        operation.
      </p>
      <p role="status">
        {busy
          ? 'Checking the original operation…'
          : status === 'committed'
            ? 'The booking is saved and the Trip is refreshed.'
            : status === 'proposed'
              ? 'The booking is awaiting Family review.'
              : status === 'cancelled'
                ? 'The unconfirmed save is cancelled; its original work is kept.'
                : status === 'rejected'
                  ? 'The booking proposal was rejected; its original work is kept.'
                  : status === 'unknown'
                    ? 'No confirmed result yet. Keep or resolve this original operation.'
                    : 'Original save retained.'}
      </p>
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={busy} className="flex flex-wrap gap-2">
        <button type="button" className={transportButton} onClick={() => void run('check')}>
          Check original save
        </button>
        <button
          type="button"
          className={transportButton}
          disabled={status !== 'unknown'}
          onClick={() => void run('retry')}
        >
          Retry unchanged original
        </button>
        <button
          type="button"
          className={transportButton}
          disabled={status !== 'unknown' && status !== 'proposed'}
          onClick={() => void run('cancel')}
        >
          {status === 'proposed' ? 'Withdraw booking proposal' : 'Cancel unconfirmed save'}
        </button>
      </fieldset>
      {s.mayStartAgain && onContinueReview && (status === 'cancelled' || status === 'rejected') && (
        <ImportReviewContinuationPrompt kind="attempt" busy={busy} proceed={() => run('startAgain')} />
      )}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { FamilyImportFollowups, FamilyImportItemRow, FamilyImportJobRow } from '../../db/familyImportRows';
import { offlineSessionEpoch } from '../../db/offlineDb';
import { onPrivateSessionEnd } from '../../db/privateSessionEvents';
import { onFamilyActorChange } from './actorEvents';
import type { RetainedFamilyImport } from './bookingImportRetention';
import type { BookingImportSaveReference } from './bookingImportSaveBinding';
import { checkedImportSourceReview, importSourceFields, type ImportSourceCheck } from './bookingImportSourceReview';
import { ImportEarlierWork } from './ImportEarlierWork';
import { ImportReviewContinuationPrompt } from './ImportReviewContinuationPrompt';
import { importItemContinued } from './importReviewLineage';
import type { ImportSourceReviewPort, ImportSourceReviewSession } from './importSourceReviewPort';
import { transportButton, transportInput } from './transportFormStyles';

type Props = {
  port: ImportSourceReviewPort;
  tripId: string | number;
  onContinue?: (ref: BookingImportSaveReference) => Promise<void>;
  initialReference?: BookingImportSaveReference;
};
/** Shared desktop/phone source step. Closing it never skips or advances an item. */
export function FamilyImportSourceReview(props: Props) {
  const identity = useMemo(
    () => ({ port: props.port, trip: props.tripId, initial: props.initialReference, key: crypto.randomUUID() }),
    [props.port, props.tripId, props.initialReference]
  );
  return <SourceReviewOpening key={identity.key} {...props} />;
}
function SourceReviewOpening({ port, tripId, onContinue, initialReference }: Props) {
  useSyncExternalStore(onPrivateSessionEnd, offlineSessionEpoch);
  const [, force] = useState(0),
    [session, setSession] = useState<ImportSourceReviewSession | null>(null),
    [jobs, setJobs] = useState<FamilyImportJobRow[]>([]),
    [snapshot, setSnapshot] = useState<RetainedFamilyImport | null>(null),
    [selected, setSelected] = useState<string | null>(null),
    [busy, setBusy] = useState(true),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const active = useRef<ImportSourceReviewSession | null>(null),
    live = useRef(false),
    flight = useRef(false);
  useEffect(() => onFamilyActorChange(() => force((n) => n + 1)), []);
  useEffect(() => {
    live.current = true;
    let ended = false,
      owned: ImportSourceReviewSession | undefined;
    void port
      .open(tripId)
      .then(async (s) => {
        if (ended) {
          s.close();
          return;
        }
        owned = s;
        active.current = s;
        setSession(s);
        const list = await s.list();
        if (!ended && s.current()) setJobs(list);
        if (initialReference && !ended && s.current()) {
          const v = await s.read(initialReference.jobId),
            item = v.items.find((i) => i.id === initialReference.itemId);
          if (!item || item.revision !== initialReference.revision)
            throw new Error('Reopen the current separate source review. Earlier work is kept.');
          if (!ended && s.current()) {
            setSnapshot(v);
            setSelected(item.id);
          }
        }
      })
      .catch((e) => {
        if (!ended) setError(e instanceof Error ? e.message : 'Source reviews could not be loaded.');
      })
      .finally(() => {
        if (!ended) setBusy(false);
      });
    return () => {
      ended = true;
      live.current = false;
      owned?.close();
      if (active.current === owned) active.current = null;
    };
  }, [port, tripId, initialReference]);
  const current = () => live.current && active.current?.current() === true;
  const run = async (work: (s: ImportSourceReviewSession) => Promise<void>) => {
    if (flight.current || !current() || !active.current) return;
    flight.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await work(active.current);
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : 'This review could not be saved.');
    } finally {
      flight.current = false;
      if (current()) setBusy(false);
    }
  };
  if (session && !session.current())
    return <p role="alert">This source review session ended. Reopen the current Trip. Your original work is kept.</p>;
  const item = snapshot?.items.find((i) => i.id === selected);
  return (
    <section aria-label="Retained booking source reviews" aria-busy={busy} className="min-w-0 space-y-4 p-4 sm:p-5">
      <h2 className="text-lg font-semibold">Review imported documents</h2>
      <p className="text-sm text-content-muted">
        Extracted fields can be incomplete. Check them against your documents before opening booking details. Choose
        Keep source review to retain new decisions. Documents and kept reviews stay available after closing.
      </p>
      {error && <p role="alert">{error}</p>}
      <p role="status">{busy ? 'Loading source review…' : message}</p>
      {!snapshot ? (
        <>
          <button
            className={transportButton}
            type="button"
            disabled={busy || !session}
            onClick={() => void run(async (s) => setJobs(await s.list()))}
          >
            Refresh retained imports
          </button>
          {!busy && !jobs.length && <p>No retained imports for this Trip.</p>}
          <ul className="space-y-2">
            {jobs.map((j) => (
              <li key={j.id} className="rounded-xl border border-edge p-3">
                <button
                  className={transportButton}
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(async (s) => {
                      const v = await s.read(j.id);
                      if (current()) {
                        setSnapshot(v);
                        setSelected(null);
                      }
                    })
                  }
                >
                  Open import · {j.documentCount} document(s) · {j.status}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <button
            className={transportButton}
            type="button"
            disabled={busy}
            onClick={() => {
              setSnapshot(null);
              setSelected(null);
            }}
          >
            All retained imports
          </button>
          <ul className="text-sm">
            {snapshot.documents.map((d, i) => (
              <li key={d.id}>
                Document {i + 1}: {d.fileName} · {d.bytes} bytes
              </li>
            ))}
          </ul>
          {snapshot.job.warnings.map((w, i) => (
            <p key={i} className="text-sm">
              {w}
            </p>
          ))}
          {snapshot.job.status !== 'ready' && (
            <p role="status">
              {snapshot.job.status === 'error'
                ? snapshot.job.error
                : 'This import is still being read. Close and reopen it after reading finishes.'}
            </p>
          )}
          {!item ? (
            <ul className="space-y-2">
              {snapshot.items.map((i) => (
                <li key={i.id}>
                  <button className={transportButton} type="button" disabled={busy} onClick={() => setSelected(i.id)}>
                    {i.original.title} · entry {i.ordinal + 1} ·{' '}
                    {importItemContinued(snapshot.job, i.id)
                      ? 'Earlier entry'
                      : i.save !== undefined
                        ? 'Saved operation retained'
                        : i.decision}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <SourceItem
              key={`${item.id}:${item.revision}`}
              item={item}
              snapshot={snapshot}
              busy={busy}
              rereview={() =>
                run(async (s) => {
                  const next = await s.rereview({ jobId: snapshot.job.id, itemId: item.id, revision: item.revision });
                  if (current()) {
                    setSnapshot(next.snapshot);
                    setSelected(next.reference.itemId);
                    setMessage('Earlier work kept. Check every source choice in this separate entry.');
                  }
                })
              }
              back={() => setSelected(null)}
              confirm={(checks, followups) =>
                run(async (s) => {
                  const v = await s.confirm(
                    { jobId: snapshot.job.id, itemId: item.id, revision: item.revision },
                    checks,
                    followups
                  );
                  if (current()) {
                    setSnapshot(v);
                    setMessage('Source review kept. Booking details still need confirmation before saving.');
                  }
                })
              }
              skip={() =>
                run(async (s) => {
                  const v = await s.skip({ jobId: snapshot.job.id, itemId: item.id, revision: item.revision });
                  if (current()) {
                    setSnapshot(v);
                    setSelected(null);
                    setMessage('Item explicitly skipped. Its source document is kept.');
                  }
                })
              }
              proceed={
                onContinue
                  ? () =>
                      run(async (s) => {
                        const ref = await s.ready({ jobId: snapshot.job.id, itemId: item.id, revision: item.revision });
                        await onContinue(ref);
                      })
                  : undefined
              }
            />
          )}
        </>
      )}
    </section>
  );
}
function SourceItem({
  item,
  snapshot,
  busy,
  back,
  confirm,
  skip,
  proceed,
  rereview,
}: {
  item: FamilyImportItemRow;
  snapshot: RetainedFamilyImport;
  busy: boolean;
  back: () => void;
  confirm: (checks: ImportSourceCheck[], f: FamilyImportFollowups) => Promise<void>;
  skip: () => Promise<void>;
  proceed?: () => Promise<void>;
  rereview: () => Promise<void>;
}) {
  const fields = importSourceFields(item.original),
    stored =
      item.sourceReview === undefined
        ? null
        : checkedImportSourceReview(item.original, item.revision, item.sourceReview);
  const [checks, setChecks] = useState(() => new Map(stored?.fields.map((c) => [c.path, c]) ?? [])),
    [followups, setFollowups] = useState<FamilyImportFollowups>(
      item.followups ?? { attachDocumentIds: [], createExpense: false, createStay: false }
    ),
    [reviewed, setReviewed] = useState(false);
  const bound = item.save !== undefined;
  const draftHeld = item.nativeDraft !== undefined;
  const historical = importItemContinued(snapshot.job, item.id),
    sourceFrozen = sourceReviewFrozen(item) || historical;
  const unchanged =
    stored !== null &&
    JSON.stringify(fields.map((f) => checks.get(f.path))) === JSON.stringify(stored.fields) &&
    JSON.stringify(followups) === JSON.stringify(item.followups);
  const complete =
    checks.size === fields.length &&
    fields.every((f) => {
      const c = checks.get(f.path);
      return c && (c.decision === 'use' || !!c.note.trim());
    });
  const change = (path: string, decision: ImportSourceCheck['decision'], note = '') => {
    setChecks((c) => new Map(c).set(path, { path, decision, note }));
    setReviewed(false);
  };
  return (
    <div className="min-w-0 space-y-4">
      <button type="button" className={transportButton} disabled={busy} onClick={back}>
        Back to items
      </button>
      <h3 className="font-semibold">{item.original.title}</h3>
      <p className="text-sm">
        Source: document {snapshot.documents.findIndex((d) => d.id === item.documentId) + 1} ·{' '}
        {item.original.source.fileName}
      </p>
      <EarlierImportedValues item={item} />
      <ImportEarlierWork item={item} snapshot={snapshot} />
      {historical && (
        <p role="status">
          This earlier entry is read only. Open the current entry from Back to items. Any original save can still be
          checked.
        </p>
      )}
      {bound && (
        <p role="status">
          This item has an original save operation. Check or recover it before starting any new attempt.
        </p>
      )}
      {draftHeld && !bound && (
        <p role="status">
          This item has retained native booking details. Resume them, or start a separate source review while keeping
          these edits.
        </p>
      )}
      <fieldset disabled={busy || sourceFrozen} className="min-w-0 space-y-3">
        <legend className="font-semibold">Check each extracted field</legend>
        {fields.map((f) => {
          const c = checks.get(f.path);
          return (
            <div key={f.path} className="min-w-0 space-y-2 rounded-xl border border-edge p-3">
              <p className="text-sm font-semibold">{f.label}</p>
              <p className="whitespace-pre-wrap break-words text-sm">
                {f.value === null ? 'Not provided' : String(f.value)}
              </p>
              <label className="block text-sm">
                Decision · {f.label}
                <select
                  aria-label={`Decision · ${f.label}`}
                  className={transportInput}
                  value={c?.decision ?? ''}
                  onChange={(e) => {
                    const d = e.target.value;
                    if (d === 'use' || d === 'correct' || d === 'leave_unset') change(f.path, d, c?.note);
                    else {
                      setChecks((m) => {
                        const n = new Map(m);
                        n.delete(f.path);
                        return n;
                      });
                      setReviewed(false);
                    }
                  }}
                >
                  <option value="">Not checked</option>
                  <option value="use">Use this extracted value</option>
                  <option value="correct">Correct in booking details</option>
                  <option value="leave_unset">Leave unset in booking details</option>
                </select>
              </label>
              {c && (c.decision !== 'use' || c.note !== '') && (
                <label className="block text-sm">
                  Review note · {f.label}
                  <input
                    className={transportInput}
                    maxLength={4096}
                    value={c?.note ?? ''}
                    onChange={(e) => {
                      if (c) change(f.path, c.decision, e.target.value);
                    }}
                  />
                </label>
              )}
            </div>
          );
        })}
        <p className="text-sm">
          Corrections and omitted values need a note. These notes guide the next booking form; they do not change your
          source document.
        </p>
        <fieldset className="space-y-2">
          <legend className="font-semibold">Requested follow-ups</legend>
          {snapshot.documents.map((d, i) => (
            <label key={d.id} className="flex gap-2 text-sm">
              <input
                type="checkbox"
                checked={followups.attachDocumentIds.includes(d.id)}
                onChange={(e) => {
                  setFollowups({
                    ...followups,
                    attachDocumentIds: e.target.checked
                      ? [...followups.attachDocumentIds, d.id]
                      : followups.attachDocumentIds.filter((id) => id !== d.id),
                  });
                  setReviewed(false);
                }}
              />
              Attach document {i + 1}: {d.fileName}
            </label>
          ))}
          <label className="flex gap-2 text-sm">
            <input
              type="checkbox"
              checked={followups.createExpense}
              onChange={(e) => {
                setFollowups({ ...followups, createExpense: e.target.checked });
                setReviewed(false);
              }}
            />
            Create a linked expense
          </label>
          {item.original.type === 'hotel' && (
            <label className="flex gap-2 text-sm">
              <input
                type="checkbox"
                checked={followups.createStay}
                onChange={(e) => {
                  setFollowups({ ...followups, createStay: e.target.checked });
                  setReviewed(false);
                }}
              />
              Create a new stay
            </label>
          )}
        </fieldset>
        <p className="text-sm">
          File and expense saving are not available yet. Requested follow-ups stay recorded and block an incomplete
          booking save. Source documents are kept whether or not attachment is requested.
        </p>
        <label className="flex gap-2 text-sm">
          <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />I checked these
          extracted fields and chose every follow-up.
        </label>
        <button
          type="button"
          className={transportButton}
          disabled={!complete || !reviewed}
          onClick={() =>
            void confirm(
              fields.map((f) => checks.get(f.path) as ImportSourceCheck),
              followups
            )
          }
        >
          Keep source review
        </button>
      </fieldset>
      <SourceEntryActions
        {...{ busy, proceed, skip, rereview, bound, draftHeld, historical, unchanged, stored: stored !== null }}
      />
    </div>
  );
}

function SourceEntryActions({
  busy,
  proceed,
  skip,
  rereview,
  bound,
  draftHeld,
  historical,
  unchanged,
  stored,
}: {
  busy: boolean;
  proceed?: () => Promise<void>;
  skip: () => Promise<void>;
  rereview: () => Promise<void>;
  bound: boolean;
  draftHeld: boolean;
  historical: boolean;
  unchanged: boolean;
  stored: boolean;
}) {
  const [confirmSkip, setConfirmSkip] = useState(false);
  return (
    <>
      {stored && !bound && (
        <p role="status">This source review is retained. Native booking details have not been saved.</p>
      )}
      {proceed && (!historical || bound) && (
        <button
          type="button"
          className={transportButton}
          disabled={busy || (!unchanged && !bound)}
          onClick={() => void proceed()}
        >
          {sourceNextLabel(bound, draftHeld)}
        </button>
      )}
      {!historical && !bound && stored && (
        <ImportReviewContinuationPrompt kind="source" busy={busy} proceed={rereview} />
      )}
      {!bound && !draftHeld && !historical && (
        <div className="space-y-2">
          <button type="button" className={transportButton} disabled={busy} onClick={() => setConfirmSkip(true)}>
            Skip this item…
          </button>
          {confirmSkip && (
            <div role="group" aria-label="Confirm skipping item">
              <p>Skip this item and keep its source document?</p>
              <button type="button" className={transportButton} disabled={busy} onClick={() => setConfirmSkip(false)}>
                Keep reviewing
              </button>
              <button type="button" className={transportButton} disabled={busy} onClick={() => void skip()}>
                Confirm skip
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function sourceNextLabel(bound: boolean, draftHeld: boolean) {
  return bound ? 'Check original save' : draftHeld ? 'Resume native booking details' : 'Open native booking details';
}
function sourceReviewFrozen(item: FamilyImportItemRow) {
  return item.save !== undefined || item.nativeDraft !== undefined;
}
function EarlierImportedValues({ item }: { item: FamilyImportItemRow }) {
  if (!item.reviewed || JSON.stringify(item.reviewed) === JSON.stringify(item.original)) return null;
  return (
    <details className="space-y-2 text-sm">
      <summary>Earlier reviewed values are kept</summary>
      <p>Your earlier edits remain available for the native booking form.</p>
      <dl>
        {importSourceFields(item.reviewed).map((f) => (
          <div key={f.path}>
            <dt className="font-semibold">{f.label}</dt>
            <dd className="break-words">{f.value === null ? 'Not provided' : String(f.value)}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

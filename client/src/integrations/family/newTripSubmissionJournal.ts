import {
  NEW_TRIP_DRAFT_IMAGE_MAX_ROWS,
  NEW_TRIP_DRAFT_MAX_HEADS,
  NEW_TRIP_DRAFT_MAX_REVISIONS,
  NEW_TRIP_DRAFT_STORES,
} from '../../db/newTripDraftRows';
import {
  NEW_TRIP_SUBMISSION_MAX_BYTES,
  NEW_TRIP_SUBMISSION_MAX_EVENTS,
  NEW_TRIP_SUBMISSION_MAX_ORIGINALS,
  NEW_TRIP_SUBMISSION_STORES,
  type NewTripSubmissionEvent,
  type NewTripSubmissionOriginal,
} from '../../db/newTripSubmissionRows';
import { sourceBinding, sourceDatabaseName, sourceOwner, type SourceDatabaseOwner } from '../../db/sourceDatabase';
import type { captureWriteSession } from '../../sync/writeSession';
import {
  equalNewTrip,
  exactNewTrip,
  newTripId,
  parseNewTripCommand,
  parseNewTripScope,
  requireNewTrip,
  type NewTripScope,
} from './newTripCommandContract';
import {
  sameNewTripDraftSnapshot,
  validateNewTripDraftSnapshot,
  type NewTripDraftSnapshot,
  type NewTripJournalReader,
} from './newTripDraftStore';
import {
  newTripCommandFromDraft,
  newTripSubmissionFailure,
  newTripSubmissionState,
  parseNewTripSubmissionPayload,
  type NewTripSubmissionAction,
  type NewTripSubmissionEventPayload,
  type NewTripSubmissionState,
} from './newTripSubmissionState';
type Session = ReturnType<typeof captureWriteSession>;
type Snapshot = {
  drafts: NewTripDraftSnapshot;
  originals: NewTripSubmissionOriginal[];
  events: NewTripSubmissionEvent[];
};
export type NewTripSubmissionView = {
  original: NewTripSubmissionOriginal;
  tip: { sequence: number; sha256: string };
  state: NewTripSubmissionState;
};
const stores = [...NEW_TRIP_DRAFT_STORES, ...NEW_TRIP_SUBMISSION_STORES];
const integer = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const hash = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
const same = equalNewTrip;
export async function newTripSubmissionDigest(value: unknown) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)))),
    (b) => b.toString(16).padStart(2, '0')
  ).join('');
}
function content<T extends { sha256: string }>(row: T) {
  const { sha256: _sha256, ...value } = row;
  return value;
}
function context(session: NewTripJournalReader, scope?: NewTripScope): SourceDatabaseOwner {
  session.assertCurrent();
  const binding = sourceBinding(session.db.name);
  if (!sourceDatabaseName(session.db.name) || !binding?.current() || !binding.writable()) newTripSubmissionFailure();
  const owner = sourceOwner(binding.owner);
  if (scope)
    requireNewTrip(
      scope.family_id === owner.family_id && scope.user_id === owner.user_id && scope.person_id === owner.person_id
    );
  return owner;
}
function originalRow(raw: unknown): NewTripSubmissionOriginal {
  requireNewTrip(
    exactNewTrip(raw, [
      'format',
      'id',
      'draftId',
      'draftRevision',
      'draftSha256',
      'owner',
      'createdAt',
      'command',
      'sha256',
    ]) &&
      raw.format === 'family.new-trip-submission.v1' &&
      newTripId(raw.id) &&
      newTripId(raw.draftId) &&
      integer(raw.draftRevision) &&
      raw.draftRevision > 0 &&
      hash(raw.draftSha256) &&
      integer(raw.createdAt) &&
      hash(raw.sha256)
  );
  const owner = sourceOwner(raw.owner),
    command = parseNewTripCommand(raw.command);
  requireNewTrip(raw.id === command.operation_id && same(raw.owner, owner));
  return {
    format: 'family.new-trip-submission.v1',
    id: raw.id,
    draftId: raw.draftId,
    draftRevision: raw.draftRevision,
    draftSha256: raw.draftSha256,
    owner,
    createdAt: raw.createdAt,
    command,
    sha256: raw.sha256,
  };
}
function eventRow(raw: unknown): NewTripSubmissionEvent {
  requireNewTrip(
    exactNewTrip(raw, [
      'format',
      'id',
      'operationId',
      'sequence',
      'previousSha256',
      'owner',
      'createdAt',
      'payload',
      'sha256',
    ]) &&
      raw.format === 'family.new-trip-submission-event.v1' &&
      newTripId(raw.operationId) &&
      integer(raw.sequence) &&
      raw.sequence > 0 &&
      raw.id === `${raw.operationId}/${raw.sequence}` &&
      hash(raw.previousSha256) &&
      integer(raw.createdAt) &&
      hash(raw.sha256)
  );
  const owner = sourceOwner(raw.owner),
    payload = parseNewTripSubmissionPayload(raw.payload);
  requireNewTrip(same(raw.owner, owner));
  return {
    format: 'family.new-trip-submission-event.v1',
    id: raw.id,
    operationId: raw.operationId,
    sequence: raw.sequence,
    previousSha256: raw.previousSha256,
    owner,
    createdAt: raw.createdAt,
    payload,
    sha256: raw.sha256,
  };
}
function bounds(s: Snapshot) {
  if (
    s.originals.length > NEW_TRIP_SUBMISSION_MAX_ORIGINALS ||
    s.events.length > NEW_TRIP_SUBMISSION_MAX_EVENTS ||
    new TextEncoder().encode(JSON.stringify([s.originals, s.events])).length > NEW_TRIP_SUBMISSION_MAX_BYTES
  )
    newTripSubmissionFailure();
}
async function rawSnapshot(session: NewTripJournalReader): Promise<Snapshot> {
  session.assertCurrent();
  const db = session.db;
  const limits = [
    NEW_TRIP_DRAFT_MAX_HEADS,
    NEW_TRIP_DRAFT_MAX_REVISIONS,
    NEW_TRIP_DRAFT_IMAGE_MAX_ROWS,
    NEW_TRIP_SUBMISSION_MAX_ORIGINALS,
    NEW_TRIP_SUBMISSION_MAX_EVENTS,
  ];
  const counts = await Promise.all(stores.map((name) => db.table(name).count()));
  if (counts.some((count, i) => count > limits[i])) newTripSubmissionFailure();
  return {
    drafts: {
      heads: await db.familyNewTripDrafts.toArray(),
      revisions: await db.familyNewTripDraftRevisions.toArray(),
      images: await db.familyNewTripDraftImages.toArray(),
    },
    originals: await db.familyNewTripSubmissions.toArray(),
    events: await db.familyNewTripSubmissionEvents.toArray(),
  };
}
function view(s: Snapshot, original: NewTripSubmissionOriginal): NewTripSubmissionView {
  const events = s.events.filter((e) => e.operationId === original.id).sort((a, b) => a.sequence - b.sequence),
    last = events[events.length - 1];
  return {
    original: originalRow(original),
    tip: { sequence: last?.sequence ?? 0, sha256: last?.sha256 ?? original.sha256 },
    state: newTripSubmissionState(original, events),
  };
}
async function checkOriginal(s: Snapshot, raw: NewTripSubmissionOriginal, owner: SourceDatabaseOwner) {
  const o = originalRow(raw),
    draft = s.drafts.revisions.find((r) => r.draftId === o.draftId && r.revision === o.draftRevision);
  requireNewTrip(
    same(o.owner, owner) &&
      !!draft &&
      draft.sha256 === o.draftSha256 &&
      o.createdAt >= draft.createdAt &&
      same(o.command, newTripCommandFromDraft(draft, o.command.scope, o.id)) &&
      (await newTripSubmissionDigest(content(o))) === o.sha256
  );
  contextOwner(owner, o.command.scope);
}
export function assertNewTripSubmissionScope(session: Session, scope: NewTripScope) {
  return context(session, scope);
}
function contextOwner(owner: SourceDatabaseOwner, scope: NewTripScope) {
  requireNewTrip(
    owner.user_id === scope.user_id && owner.family_id === scope.family_id && owner.person_id === scope.person_id
  );
}
async function checkEvents(s: Snapshot, owner: SourceDatabaseOwner) {
  for (const original of s.originals) {
    const events = s.events.filter((e) => e.operationId === original.id).sort((a, b) => a.sequence - b.sequence);
    let previousHash = original.sha256,
      previousTime = original.createdAt;
    for (let n = 0; n < events.length; n++) {
      const e = eventRow(events[n]);
      requireNewTrip(
        e.sequence === n + 1 &&
          e.previousSha256 === previousHash &&
          same(e.owner, owner) &&
          e.createdAt >= previousTime &&
          (await newTripSubmissionDigest(content(e))) === e.sha256
      );
      previousHash = e.sha256;
      previousTime = e.createdAt;
    }
    newTripSubmissionState(original, events);
  }
  requireNewTrip(s.events.every((e) => s.originals.some((o) => o.id === e.operationId)));
}
async function checkedSnapshot(session: NewTripJournalReader) {
  const owner = context(session),
    db = session.db;
  const s = await db.transaction(
    'r',
    stores.map((name) => db.table(name)),
    () => rawSnapshot(session)
  );
  await validateNewTripDraftSnapshot(session, s.drafts);
  bounds(s);
  for (const o of s.originals) await checkOriginal(s, o, owner);
  await checkEvents(s, owner);
  for (const id of new Set(s.originals.map((o) => o.draftId))) {
    const active = s.originals
      .filter((o) => o.draftId === id)
      .map((o) => view(s, o))
      .filter((v) => !['cancelled', 'withdrawn'].includes(v.state.creation.status));
    requireNewTrip(active.length <= 1);
  }
  session.assertCurrent();
  return s;
}
async function commit<T>(session: Session, before: Snapshot, write: () => Promise<T>) {
  context(session);
  const db = session.db;
  const result = await db.transaction(
    'rw',
    stores.map((name) => db.table(name)),
    async () => {
      const now = await rawSnapshot(session);
      if (
        !same(before.originals, now.originals) ||
        !same(before.events, now.events) ||
        !sameNewTripDraftSnapshot(before.drafts, now.drafts)
      )
        newTripSubmissionFailure();
      session.assertCurrent();
      const value = await write();
      session.assertCurrent();
      return value;
    }
  );
  session.assertCurrent();
  return result;
}
function observedView(s: Snapshot, observed: NewTripSubmissionView) {
  const original = s.originals.find((o) => o.id === observed.original.id);
  if (!original) newTripSubmissionFailure();
  const fresh = view(s, original);
  if (!same(fresh.original, observed.original) || !same(fresh.tip, observed.tip)) newTripSubmissionFailure();
  return fresh;
}
export async function readNewTripSubmissions(session: NewTripJournalReader) {
  const s = await checkedSnapshot(session);
  return s.originals.map((o) => view(s, o));
}
export async function prepareNewTripSubmission(
  session: Session,
  reference: { draftId: string; revision: number; sha256: string },
  scope: NewTripScope,
  operationId: string
) {
  const ref = structuredClone(reference),
    current = parseNewTripScope(scope),
    owner = context(session, current);
  requireNewTrip(
    newTripId(operationId) && newTripId(ref.draftId) && integer(ref.revision) && ref.revision > 0 && hash(ref.sha256)
  );
  const before = await checkedSnapshot(session),
    draft = before.drafts.revisions.find((r) => r.draftId === ref.draftId && r.revision === ref.revision);
  const head = before.drafts.heads.find((h) => h.id === ref.draftId);
  requireNewTrip(!!draft && draft.sha256 === ref.sha256 && !!head && !head.archived && head.revision === ref.revision);
  const command = newTripCommandFromDraft(draft, current, operationId),
    existing = before.originals.find((o) => o.id === operationId);
  if (existing) {
    requireNewTrip(
      existing.draftId === ref.draftId && existing.draftRevision === ref.revision && same(existing.command, command)
    );
    return commit(session, before, async () => view(before, existing));
  }
  for (const o of before.originals.filter((o) => o.draftId === ref.draftId)) {
    const state = view(before, o).state.creation;
    requireNewTrip(['cancelled', 'withdrawn'].includes(state.status) && o.draftRevision <= ref.revision);
  }
  const value = {
    format: 'family.new-trip-submission.v1' as const,
    id: operationId,
    draftId: ref.draftId,
    draftRevision: ref.revision,
    draftSha256: ref.sha256,
    owner,
    createdAt: Math.max(Date.now(), draft.createdAt),
    command,
  };
  const original = { ...value, sha256: await newTripSubmissionDigest(value) },
    after = { ...before, originals: [...before.originals, original] };
  bounds(after);
  return commit(session, before, async () => {
    await session.db.familyNewTripSubmissions.add(original);
    return view(after, original);
  });
}
async function append(session: Session, observed: NewTripSubmissionView, payload: NewTripSubmissionEventPayload) {
  const expected = structuredClone(observed),
    p = parseNewTripSubmissionPayload(payload),
    owner = context(session);
  if (p.kind !== 'result') contextOwner(owner, p.scope);
  const before = await checkedSnapshot(session),
    fresh = observedView(before, expected),
    sequence = fresh.tip.sequence + 1;
  const previous = before.events.find((e) => e.operationId === fresh.original.id && e.sequence === fresh.tip.sequence);
  const value = {
    format: 'family.new-trip-submission-event.v1' as const,
    id: `${fresh.original.id}/${sequence}`,
    operationId: fresh.original.id,
    sequence,
    previousSha256: fresh.tip.sha256,
    owner,
    createdAt: Math.max(Date.now(), previous?.createdAt ?? fresh.original.createdAt),
    payload: p,
  };
  const event = { ...value, sha256: await newTripSubmissionDigest(value) },
    after = { ...before, events: [...before.events, event] };
  bounds(after);
  const result = view(after, fresh.original); // Validate the complete transition before writing anything.
  if (p.kind === 'action' && p.action === 'send' && p.layer === 'creation') {
    const head = before.drafts.heads.find((h) => h.id === fresh.original.draftId);
    requireNewTrip(!!head && !head.archived && head.revision === fresh.original.draftRevision);
  }
  return commit(session, before, async () => {
    await session.db.familyNewTripSubmissionEvents.add(event);
    return result;
  });
}
export function markNewTripSubmissionAction(
  session: Session,
  observed: NewTripSubmissionView,
  action: Omit<NewTripSubmissionAction, 'kind'>
) {
  return append(session, observed, { kind: 'action', ...action });
}
export function preserveNewTripSubmissionResult(session: Session, attempted: NewTripSubmissionView, raw: unknown) {
  return append(session, attempted, { kind: 'result', reply_to: attempted.tip.sequence, response: raw });
}
export function withdrawNewTripSubmission(session: Session, observed: NewTripSubmissionView, scope: NewTripScope) {
  return append(session, observed, { kind: 'withdraw', scope });
}

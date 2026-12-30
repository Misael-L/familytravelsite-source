import { z } from 'zod';
import {
  NEW_TRIP_DRAFT_IMAGE_MAX_BYTES,
  NEW_TRIP_DRAFT_IMAGE_MAX_ROWS,
  NEW_TRIP_DRAFT_MAX_HEADS,
  NEW_TRIP_DRAFT_MAX_METADATA_BYTES,
  NEW_TRIP_DRAFT_MAX_REVISIONS,
  NEW_TRIP_DRAFT_STORES,
  type NewTripDraftHead,
  type NewTripDraftImage,
  type NewTripDraftRevision,
} from '../../db/newTripDraftRows';
import { sourceBinding, sourceDatabaseName, sourceOwner } from '../../db/sourceDatabase';
import type { captureWriteSession } from '../../sync/writeSession';
import { newTripDraftSchema, parseNewTripDraft } from './newTripDraftContract';
import { assertRetainedNewTripPhoto } from './newTripPhotoSelectionContract';
import { copyTripCoverUploadBytesV2 } from './tripCoverUploadFrame';

type Session = ReturnType<typeof captureWriteSession>;
/** Read validation requires the same immutable owner, without a write-session capability. */
export type NewTripJournalReader = Pick<Session, 'db' | 'assertCurrent'>;
export type NewTripDraftSnapshot = {
  heads: NewTripDraftHead[];
  revisions: NewTripDraftRevision[];
  images: NewTripDraftImage[];
};
type Snapshot = NewTripDraftSnapshot;
const uuid = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const integer = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const ownerSchema = z.unknown().transform(sourceOwner);
const headSchema = z
  .object({
    format: z.literal('family.new-trip-draft-head.v1'),
    id: uuid,
    owner: ownerSchema,
    revision: integer.positive(),
    archived: z.boolean(),
    createdAt: integer,
    updatedAt: integer,
  })
  .strict();
const revisionSchema = z
  .object({
    format: z.literal('family.new-trip-draft-revision.v1'),
    id: z.string(),
    draftId: uuid,
    revision: integer.positive(),
    owner: ownerSchema,
    createdAt: integer,
    draft: newTripDraftSchema,
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .strict();
const imageSchema = z
  .object({
    format: z.literal('family.new-trip-draft-image.v1'),
    id: z.string(),
    draftId: uuid,
    owner: ownerSchema,
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    mime_type: z.enum(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']),
    byte_size: integer.positive().max(8388608),
    createdAt: integer,
    bytes: z.unknown().transform(copyTripCoverUploadBytesV2),
  })
  .strict();
function refuse(): never {
  throw Error(
    'The original New Trip draft changed, is unsupported or exceeds its local bound. Nothing was replaced or removed.'
  );
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const imageKey = (draftId: string, hash: string) => `${draftId}/${hash}`;
const revisionKey = (draftId: string, revision: number) => `${draftId}/${revision}`;
const jsonBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
async function digest(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
}
function revisionContent<T extends { sha256: string }>(row: T) {
  const { sha256: _sha256, ...content } = row;
  return content;
}
function context(session: NewTripJournalReader) {
  session.assertCurrent();
  const binding = sourceBinding(session.db.name);
  if (!sourceDatabaseName(session.db.name) || !binding?.current() || !binding.writable()) refuse();
  return sourceOwner(binding.owner);
}
function checkBounds(s: Snapshot) {
  if (
    s.heads.length > NEW_TRIP_DRAFT_MAX_HEADS ||
    s.revisions.length > NEW_TRIP_DRAFT_MAX_REVISIONS ||
    s.images.length > NEW_TRIP_DRAFT_IMAGE_MAX_ROWS ||
    s.images.reduce((n, image) => n + image.byte_size, 0) > NEW_TRIP_DRAFT_IMAGE_MAX_BYTES ||
    jsonBytes([s.heads, s.revisions]).length > NEW_TRIP_DRAFT_MAX_METADATA_BYTES
  )
    refuse();
}
/** Count before loading originals; an oversized/unknown store remains untouched and exportable. */
async function rawSnapshot(session: NewTripJournalReader): Promise<Snapshot> {
  session.assertCurrent();
  const db = session.db;
  const counts = await Promise.all(NEW_TRIP_DRAFT_STORES.map((name) => db.table(name).count()));
  if (
    counts[0] > NEW_TRIP_DRAFT_MAX_HEADS ||
    counts[1] > NEW_TRIP_DRAFT_MAX_REVISIONS ||
    counts[2] > NEW_TRIP_DRAFT_IMAGE_MAX_ROWS
  )
    refuse();
  return {
    heads: await db.familyNewTripDrafts.toArray(),
    revisions: await db.familyNewTripDraftRevisions.toArray(),
    images: await db.familyNewTripDraftImages.toArray(),
  };
}
async function checkRevision(s: Snapshot, row: NewTripDraftRevision, owner: ReturnType<typeof sourceOwner>) {
  const r = revisionSchema.parse(row),
    head = s.heads.find((h) => h.id === r.draftId);
  if (
    !head ||
    !same(r.owner, owner) ||
    r.id !== revisionKey(r.draftId, r.revision) ||
    r.revision > head.revision ||
    r.createdAt < head.createdAt ||
    r.createdAt > head.updatedAt ||
    (await digest(jsonBytes(revisionContent(r)).buffer)) !== r.sha256
  )
    refuse();
  parseNewTripDraft(r.draft);
  if (r.draft.cover.kind === 'external') {
    const scope = r.draft.cover.selection.scope;
    assertRetainedNewTripPhoto(r.draft.cover.selection, r.draftId, scope);
    if (scope.family_id !== owner.family_id || scope.user_id !== owner.user_id || scope.person_id !== owner.person_id)
      refuse();
  }
  if (r.draft.cover.kind === 'upload') {
    const c = r.draft.cover,
      i = s.images.find((i) => i.id === imageKey(r.draftId, c.sha256));
    if (!i || i.sha256 !== c.sha256 || i.byte_size !== c.byte_size || i.mime_type !== c.mime_type) refuse();
  }
}
async function checkedSnapshot(session: NewTripJournalReader) {
  context(session);
  const db = session.db;
  const s = await db.transaction(
    'r',
    NEW_TRIP_DRAFT_STORES.map((name) => db.table(name)),
    () => rawSnapshot(session)
  );
  return validateNewTripDraftSnapshot(session, s);
}
/** Validates a snapshot read with the command journal; does not grant dispatch authority. */
export async function validateNewTripDraftSnapshot(session: NewTripJournalReader, s: NewTripDraftSnapshot) {
  const owner = context(session);
  for (const row of s.heads) {
    const h = headSchema.parse(row);
    if (!same(h.owner, owner) || h.updatedAt < h.createdAt) refuse();
  }
  for (const row of s.revisions) await checkRevision(s, row, owner);
  for (const h of s.heads) {
    const revisions = s.revisions.filter((r) => r.draftId === h.id).sort((a, b) => a.revision - b.revision);
    if (
      revisions.length !== h.revision ||
      revisions.some((r, i) => r.revision !== i + 1) ||
      revisions[0].createdAt !== h.createdAt
    )
      refuse();
  }
  for (const row of s.images) {
    const i = imageSchema.parse(row);
    if (
      !same(i.owner, owner) ||
      i.id !== imageKey(i.draftId, i.sha256) ||
      i.byte_size !== i.bytes.byteLength ||
      (await digest(i.bytes)) !== i.sha256 ||
      !s.revisions.some(
        (r) => r.draftId === i.draftId && r.draft.cover.kind === 'upload' && r.draft.cover.sha256 === i.sha256
      )
    )
      refuse();
  }
  checkBounds(s);
  session.assertCurrent();
  return s;
}
export function sameNewTripDraftSnapshot(a: Snapshot, b: Snapshot) {
  if (!same(a, b)) return false;
  return a.images.every((image, n) => {
    const left = new Uint8Array(image.bytes),
      right = new Uint8Array(copyTripCoverUploadBytesV2(b.images[n].bytes));
    return left.length === right.length && left.every((value, p) => value === right[p]);
  });
}
/** All async hashing happens before the write transaction. Re-read and compare inside
 * that transaction so another tab, late sign-out or a quota failure cannot publish a partial save. */
async function commit<T>(session: Session, before: Snapshot, write: () => Promise<T>) {
  context(session);
  const db = session.db;
  const value = await db.transaction(
    'rw',
    NEW_TRIP_DRAFT_STORES.map((name) => db.table(name)),
    async () => {
      if (!sameNewTripDraftSnapshot(before, await rawSnapshot(session))) refuse();
      session.assertCurrent();
      const result = await write();
      session.assertCurrent();
      return result;
    }
  );
  session.assertCurrent();
  return value;
}
function requireRevision(s: Snapshot, head: NewTripDraftHead) {
  const revision = s.revisions.find((r) => r.draftId === head.id && r.revision === head.revision);
  if (!revision) refuse();
  return revision;
}
function prepareImage(
  draft: NewTripDraftRevision['draft'],
  bytes: ArrayBuffer | undefined,
  images: NewTripDraftImage[],
  head: NewTripDraftHead
) {
  const { id, owner, updatedAt: now } = head;
  let image: NewTripDraftImage | undefined;
  if (draft.cover.kind === 'upload') {
    const c = draft.cover,
      existing = images.find((i) => i.id === imageKey(id, c.sha256));
    if (existing && (existing.mime_type !== c.mime_type || existing.byte_size !== c.byte_size)) refuse();
    if (!existing) {
      if (!bytes) refuse();
      image = {
        format: 'family.new-trip-draft-image.v1',
        id: imageKey(id, c.sha256),
        draftId: id,
        owner,
        sha256: c.sha256,
        mime_type: c.mime_type,
        byte_size: c.byte_size,
        createdAt: now,
        bytes,
      };
    }
  }
  return image;
}
async function copyDraftImage(draft: NewTripDraftRevision['draft'], input: ArrayBuffer | undefined) {
  const bytes = input === undefined ? undefined : copyTripCoverUploadBytesV2(input);
  if (bytes && draft.cover.kind !== 'upload') refuse();
  if (
    draft.cover.kind === 'upload' &&
    bytes &&
    (bytes.byteLength !== draft.cover.byte_size || (await digest(bytes)) !== draft.cover.sha256)
  )
    refuse();
  return bytes;
}
export async function readNewTripDrafts(session: NewTripJournalReader) {
  const s = await checkedSnapshot(session);
  return s.heads.map((head) => ({
    head,
    revision: requireRevision(s, head),
  }));
}
export async function readNewTripDraftRevision(session: NewTripJournalReader, draftId: string, revision: number) {
  uuid.parse(draftId);
  integer.positive().parse(revision);
  const s = await checkedSnapshot(session),
    row = s.revisions.find((r) => r.id === revisionKey(draftId, revision));
  if (!row) refuse();
  return row;
}
export async function readNewTripDraftImage(session: NewTripJournalReader, draftId: string, sha256: string) {
  uuid.parse(draftId);
  const s = await checkedSnapshot(session),
    row = s.images.find((i) => i.id === imageKey(draftId, sha256));
  if (!row) refuse();
  return copyTripCoverUploadBytesV2(row.bytes);
}
/** Revision zero creates a new draft. Every later save must name the last revision
 * the editor actually read. No request, Trip allocation or automatic replay occurs here. */
export async function saveNewTripDraft(
  session: Session,
  draftId: string,
  expectedRevision: number,
  raw: unknown,
  input?: ArrayBuffer
) {
  const owner = context(session),
    id = uuid.parse(draftId),
    draft = parseNewTripDraft(raw);
  integer.max(Number.MAX_SAFE_INTEGER - 1).parse(expectedRevision);
  if (draft.cover.kind === 'external') {
    const scope = draft.cover.selection.scope;
    assertRetainedNewTripPhoto(draft.cover.selection, id, scope);
    if (scope.family_id !== owner.family_id || scope.user_id !== owner.user_id || scope.person_id !== owner.person_id)
      refuse();
  }
  const bytes = await copyDraftImage(draft, input);
  const before = await checkedSnapshot(session),
    previous = before.heads.find((h) => h.id === id);
  if ((previous?.revision ?? 0) !== expectedRevision || previous?.archived) refuse();
  const last = before.revisions.find((r) => r.id === revisionKey(id, expectedRevision));
  if (previous && last && same(last.draft, draft))
    return commit(session, before, async () => ({ head: previous, revision: last }));
  const now = Math.max(Date.now(), previous?.updatedAt ?? 0),
    revision = expectedRevision + 1;
  const head: NewTripDraftHead = {
    format: 'family.new-trip-draft-head.v1',
    id,
    owner,
    revision,
    archived: false,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };
  const content = {
    format: 'family.new-trip-draft-revision.v1' as const,
    id: revisionKey(id, revision),
    draftId: id,
    revision,
    owner,
    createdAt: now,
    draft,
  };
  const row: NewTripDraftRevision = { ...content, sha256: await digest(jsonBytes(content).buffer) };
  const image = prepareImage(draft, bytes, before.images, head);
  checkBounds({
    heads: [...before.heads.filter((h) => h.id !== id), head],
    revisions: [...before.revisions, row],
    images: [...before.images, ...(image ? [image] : [])],
  });
  return commit(session, before, async () => {
    if (image) await session.db.familyNewTripDraftImages.add(image);
    await session.db.familyNewTripDraftRevisions.add(row);
    await session.db.familyNewTripDrafts.put(head);
    return { head, revision: row };
  });
}
/** Hide/restore is explicit and compares the full observed head; originals remain preserved. */
export async function setNewTripDraftArchived(session: Session, expected: NewTripDraftHead, archived: boolean) {
  const observed = headSchema.parse(structuredClone(expected));
  if (typeof archived !== 'boolean') refuse();
  const before = await checkedSnapshot(session),
    head = before.heads.find((h) => h.id === observed.id);
  if (!head || !same(head, observed)) refuse();
  const next = { ...head, archived, updatedAt: Math.max(Date.now(), head.updatedAt) };
  return commit(session, before, async () => {
    await session.db.familyNewTripDrafts.put(next);
    return next;
  });
}

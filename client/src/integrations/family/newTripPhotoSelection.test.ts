import 'fake-indexeddb/auto';
import { Buffer } from 'node:buffer';
import { afterEach, expect, it, vi } from 'vitest';
import { readOriginalWorkArchive } from '../../../tests/browser/family-offline-lifecycle/original-work-reader.mjs';
import { familyImportFixture, importOwner } from '../../../tests/helpers/familyImport';
import { newTripPhoto } from '../../../tests/helpers/newTripPhoto';
import { metadataId as id } from '../../../tests/helpers/tripMetadataCommand';
import { detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureWriteSession } from '../../sync/writeSession';
import { readNewTripDrafts, saveNewTripDraft } from './newTripDraftStore';
import { parseNewTripPhotoRequest, parseNewTripPhotoSelection } from './newTripPhotoSelectionContract';
import { prepareNewTripSubmission } from './newTripSubmissionJournal';
import { emptyNewTripDraft } from './useNewTripDialog';
const scope = {
  version: 1 as const,
  layer: 'proposal' as const,
  family_id: importOwner.family_id,
  user_id: importOwner.user_id,
  person_id: importOwner.person_id,
  session_id: id(1),
};
const draftId = id(92),
  query = { family_id: scope.family_id, draft_id: draftId, photo_id: 'SyntheticPhoto1' };
it('binds verified pre-Trip metadata to the exact draft, actor and current session without inventing a Trip', () => {
  const raw = newTripPhoto(scope, draftId),
    p = parseNewTripPhotoSelection(raw, query, scope);
  raw.author.name = 'changed';
  expect(p.author.name).toBe('Synthetic Créatrice 東京');
  expect(p).not.toHaveProperty('trip_id');
  expect(Object.isFrozen(p.author)).toBe(true);
  expect(parseNewTripPhotoRequest(query)).toEqual(query);
});
it.each([
  'draft_id',
  'fact_id',
  'photo_id',
  'image_url',
  'thumb_url',
  'photo_url',
  'provider_url',
  'scope',
  'extra',
] as const)('refuses malformed verified selection %s', (key) => {
  const raw = {
    ...newTripPhoto(scope, draftId),
    [key]: key === 'scope' ? { ...scope, session_id: id(99) } : key === 'extra' ? true : 'wrong',
  };
  expect(() => parseNewTripPhotoSelection(raw, query, scope)).toThrow();
});
it.each([
  {},
  { ...query, trip_id: id(1) },
  { ...query, draft_id: 'NEW' },
  { ...query, photo_id: '../download' },
  { ...query, family_id: id(99) },
])('refuses non-exact or misbound selectors %#', (raw) => {
  if ('family_id' in raw && raw.family_id === id(99))
    expect(() => parseNewTripPhotoSelection(newTripPhoto(scope, draftId), raw, scope)).toThrow();
  else expect(() => parseNewTripPhotoRequest(raw)).toThrow();
});
let f: Awaited<ReturnType<typeof familyImportFixture>> | undefined;
afterEach(async () => {
  vi.restoreAllMocks();
  if (f) {
    await f.close();
    f = undefined;
  }
});
it('restores exact provider credits after a cold database reopen and projects only fact/hash into the command', async () => {
  f = await familyImportFixture(importOwner);
  let session = captureWriteSession();
  const selection = parseNewTripPhotoSelection(newTripPhoto(scope, draftId), query, scope),
    draft = emptyNewTripDraft(scope.person_id, 'EUR');
  draft.fields.name = 'Proposal';
  draft.fields.country_ids = [id(4)];
  draft.fields.primary_country_id = id(4);
  draft.cover = { kind: 'external', selection };
  const saved = await saveNewTripDraft(session, draftId, 0, draft);
  detachOfflineDatabase();
  await reopenForUser(importOwner.native_user);
  session = captureWriteSession();
  const [restored] = await readNewTripDrafts(session);
  expect(restored.revision.draft.cover).toEqual({ kind: 'external', selection });
  const original = await prepareNewTripSubmission(
    session,
    { draftId, revision: saved.head.revision, sha256: saved.revision.sha256 },
    { ...scope, session_id: id(70) },
    id(98)
  );
  expect(original.original.command.cover).toEqual({
    kind: 'external',
    fact_id: selection.fact_id,
    fact_sha256: selection.fact_sha256,
  });
  const out = await prepareOriginalWorkExport();
  try {
    const read = readOriginalWorkArchive(Buffer.from(await out.blob.arrayBuffer()));
    expect(read.data.new_trip_drafts.familyNewTripDraftRevisions[0].row.draft.cover).toEqual({
      kind: 'external',
      selection,
    });
  } finally {
    out.dispose();
  }
});
it.each(['draft', 'family', 'user', 'person'] as const)(
  'refuses retaining a verified selection for another %s',
  async (kind) => {
    f = await familyImportFixture(importOwner);
    const d = emptyNewTripDraft(scope.person_id, 'EUR'),
      p = newTripPhoto(scope, draftId);
    if (kind === 'draft') p.draft_id = id(99);
    else p.scope[(kind + '_id') as 'family_id' | 'user_id' | 'person_id'] = id(99);
    d.cover = { kind: 'external', selection: p as never };
    await expect(saveNewTripDraft(captureWriteSession(), draftId, 0, d)).rejects.toThrow();
    expect(await offlineDb.familyNewTripDrafts.count()).toBe(0);
  }
);

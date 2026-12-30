import 'fake-indexeddb/auto';
import { Buffer } from 'node:buffer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import policy from '../../../corePrimaryProfiles.json';
import { readOriginalWorkArchive } from '../../../tests/browser/family-offline-lifecycle/original-work-reader.mjs';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { NEW_TRIP_DRAFT_STORES } from '../../db/newTripDraftRows';
import { NEW_TRIP_SUBMISSION_STORES } from '../../db/newTripSubmissionRows';
import { detachOfflineDatabase, offlineDb, reopenForUser } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY, originalCommandDomains } from '../../db/originalCommandArchive';
import { mutationQueue } from '../../sync/mutationQueue';
import { captureReadSession } from '../../sync/readSession';
import { captureWriteSession } from '../../sync/writeSession';
import { prepareFamilyOriginalWorkExport } from './familyOriginalWorkExport';
import type { NewTripDraft } from './newTripDraftContract';
import { saveNewTripDraft } from './newTripDraftStore';
import { prepareNewTripSubmission } from './newTripSubmissionJournal';
import { activateFamilyFrontend } from './runtime';
import { metadataBytesDigest, metadataValueDigest } from './tripMetadataCommandContract';
import { retainTripMetadata } from './tripMetadataJournal';
import { retainTripSharing } from './tripSharingJournal';
import { parseTripSharingOriginal } from './tripSharingOriginal';
const source = ['https://costs-profile-fixture', '.supabase', '.co'].join('');
const owner = { ...importOwner, source };
const id = (n: number) => `fc343000-0000-4000-8000-${String(n).padStart(12, '0')}`;
vi.mock('../../../corePrimaryProfiles.json', async (original) => {
  const { default: actual } = await original<{ default: Record<string, string> }>();
  return {
    default: {
      ...actual,
      originSha256: 'a1540b191966ecfda795d4b45fb8b14bb01b2129ca977afdc8062d365b07c4ad',
      productionSiteSha256: 'b9c77cb813ca8d1ea1fa06a1fdfa3c55e1dee40349089d413bb0c0a1572988d6',
    },
  };
});
let fixture: Awaited<ReturnType<typeof familyImportFixture>>;
let session: ReturnType<typeof captureWriteSession>;
beforeEach(async () => {
  installTestLocks();
  activateFamilyFrontend();
  for (const [k, v] of Object.entries({
    VITE_DATA_PLANE: 'supabase',
    VITE_SUPABASE_URL: source,
    [policy.field]: policy.tripGovernanceProduction,
  }))
    vi.stubEnv(k, v);
  vi.stubGlobal('location', { origin: 'https://costs-production.example.invalid' });
  fixture = await familyImportFixture(owner);
  await fixture.repo.session();
  session = captureWriteSession();
});
afterEach(async () => {
  await fixture.close();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const scope = () => ({
  version: 1 as const,
  layer: 'published' as const,
  trip_id: importTrip,
  family_id: owner.family_id,
  user_id: owner.user_id,
  person_id: owner.person_id,
  session_id: id(5),
});
const sharing = () =>
  parseTripSharingOriginal({
    format: 'family.trip-sharing-original.v1',
    source_url: source,
    command: {
      format: 'family.trip-invitation-command.v1',
      operation_id: id(6),
      scope: scope(),
      link_id: id(7),
      token_sha256: 'a'.repeat(64),
      expected_revision: 1,
      subject_sha256: 'b'.repeat(64),
    },
  });
async function recover() {
  const name = offlineDb.name;
  vi.stubEnv(policy.field, policy.tripGovernanceFallback);
  detachOfflineDatabase();
  await reopenForUser(owner.native_user);
  expect(offlineDb.name).toBe(name);
  expect(offlineDb.verno).toBe(23);
  expect(() => captureWriteSession()).toThrow('paused');
  return captureReadSession();
}
async function archive() {
  const packet = await prepareFamilyOriginalWorkExport();
  if (!('dispose' in packet) || typeof packet.dispose !== 'function')
    throw Error('Current original-work archive required; no downgrade');
  try {
    return readOriginalWorkArchive(Buffer.from(await packet.blob.arrayBuffer()));
  } finally {
    packet.dispose();
  }
}
it('reopens browser23 and exports exact archive30 sharing originals without queuing or dispatching', async () => {
  const native = (await fixture.repo.views()).ids.register('trip', importTrip);
  const entry = await retainTripSharing(session, sharing(), native);
  const meta = await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
  expect(meta?.familyBookingCreationArchive).toHaveProperty('format', 'family.original-command-archive.v30');
  const next = vi.fn();
  vi.stubGlobal('fetch', next);
  const read = await recover();
  read.assertCurrent();
  await mutationQueue.flush();
  const packet = await archive();
  expect(packet.payload.native_version).toBe(23);
  expect(packet.payload.automatic_replay).toBe(false);
  expect(packet.data.queue.map((r: { row: unknown }) => r.row)).toEqual([entry.row]);
  expect(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY)).toEqual(meta);
  expect(originalCommandDomains(await offlineDb.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY))?.trip_sharing).toEqual([
    entry,
  ]);
  await expect(retainTripSharing(session, sharing(), native)).rejects.toThrow();
  expect(next).not.toHaveBeenCalled();
});
it('preserves an original cover binary and its digest while refusing stale writer closures', async () => {
  const native = (await fixture.repo.views()).ids.register('trip', importTrip);
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const original = {
    format: 'family.trip-metadata-original.v2' as const,
    source_url: source,
    command: {
      format: 'family.trip-cover-command.v2' as const,
      operation_id: id(6),
      scope: scope(),
      expected_revision: 1,
      cover_sha256: await metadataValueDigest({ kind: 'none' }),
      desired: {
        kind: 'upload' as const,
        sha256: await metadataBytesDigest(bytes.buffer),
        mime_type: 'image/png' as const,
        byte_size: bytes.length,
      },
    },
  };
  const entry = await retainTripMetadata(session, original, native, bytes.buffer);
  const rows = await offlineDb.familyTripMetadataImages.toArray();
  await recover();
  const packet = await archive();
  expect(packet.data.queue.map((r: { row: unknown }) => r.row)).toEqual([entry.row]);
  const raw = JSON.parse(JSON.stringify(packet.payload)) as { counts: Record<string, number> };
  expect(raw.counts.trip_metadata_images).toBe(1);
  expect(Buffer.from(packet.data.trip_metadata_images[0].row.bytes)).toEqual(Buffer.from(bytes));
  expect(await offlineDb.familyTripMetadataImages.toArray()).toEqual(rows);
  await expect(retainTripMetadata(session, original, native, bytes.buffer)).rejects.toThrow();
});
it('preserves unsent New Trip drafts, binary images and immutable submission chains as v11', async () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const sha256 = await metadataBytesDigest(bytes.buffer);
  const draft: NewTripDraft = {
    format: 'family.new-trip-draft.v1',
    step: 'review',
    fields: {
      name: 'Family proposal 東京',
      notes: 'Original notes\n',
      start_date: '',
      end_date: '',
      day_count: 7,
      currency_code: 'EUR',
      country_ids: [id(8)],
      place_ids: [],
      traveler_person_ids: [owner.person_id],
      primary_country_id: id(8),
      occasion: 'trip',
      reminder_days: 3,
    },
    labels: { countries: {}, places: {}, travelers: {} },
    queries: { cover: '', country: '', place: '' },
    custom_reminder: false,
    cover: {
      kind: 'upload',
      sha256,
      mime_type: 'image/png',
      byte_size: bytes.length,
      file_name: 'original.png',
      last_modified: 123,
    },
  };
  const saved = await saveNewTripDraft(session, id(6), 0, draft, bytes.buffer);
  const original = await prepareNewTripSubmission(
    session,
    { draftId: id(6), revision: saved.head.revision, sha256: saved.revision.sha256 },
    {
      version: 1,
      layer: 'proposal',
      family_id: owner.family_id,
      user_id: owner.user_id,
      person_id: owner.person_id,
      session_id: id(5),
    },
    id(7)
  );
  const stores = [...NEW_TRIP_DRAFT_STORES, ...NEW_TRIP_SUBMISSION_STORES];
  const snapshot = async () => Promise.all(stores.map((name) => offlineDb.table(name).toArray()));
  const before = await snapshot();
  await recover();
  const packet = await archive();
  expect(packet.data.new_trip_submissions.familyNewTripSubmissions[0].row).toEqual(original.original);
  expect(packet.payload.counts.new_trip_drafts.familyNewTripDraftImages).toBe(1);
  expect(Buffer.from(packet.data.new_trip_drafts.familyNewTripDraftImages[0].row.bytes)).toEqual(Buffer.from(bytes));
  expect(await snapshot()).toEqual(before);
  await expect(saveNewTripDraft(session, id(6), 1, draft, bytes.buffer)).rejects.toThrow();
});
it.each(['family', 'person', 'source', 'retired'])(
  'retires an exported archive after %s context changes',
  async (kind) => {
    const native = (await fixture.repo.views()).ids.register('trip', importTrip);
    await retainTripSharing(session, sharing(), native);
    await recover();
    const packet = await prepareFamilyOriginalWorkExport();
    if (!('dispose' in packet) || typeof packet.dispose !== 'function')
      throw Error('Current original-work archive required; no downgrade');
    try {
      if (kind === 'retired') fixture.end();
      else
        await fixture.switchTo({
          ...owner,
          ...(kind === 'family'
            ? { family_id: id(90) }
            : kind === 'person'
              ? { person_id: id(91) }
              : { source: 'https://foreign.invalid' }),
        });
      expect(() => packet.assertCurrent()).toThrow();
    } finally {
      packet.dispose();
    }
  }
);

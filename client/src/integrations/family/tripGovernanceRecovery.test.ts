import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import policy from '../../../corePrimaryProfiles.json';
import { familyImportFixture, importOwner, importTrip } from '../../../tests/helpers/familyImport';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { offlineDb } from '../../db/offlineDb';
import { ORIGINAL_COMMAND_ARCHIVE_KEY as KEY, type OriginalCommandEntry } from '../../db/originalCommandArchive';
import { setForcedOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { saveNewTripDraft } from './newTripDraftStore';
import { prepareNewTripSubmission } from './newTripSubmissionJournal';
import { familyAuthStore } from './repository';
import { createTripGovernanceRecovery } from './tripGovernanceRecovery';
import { markTripSharingAttempted, retainTripSharing } from './tripSharingJournal';
import { parseTripSharingOriginal } from './tripSharingOriginal';
const state = vi.hoisted(() => ({
  client: null as { rpc: ReturnType<typeof vi.fn> } | null,
  auth: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => state.client }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => state.client }));
vi.mock('@family/backend/supabase/stayRpc', () => ({ stayAuthIdentity: () => state.auth() }));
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
const source = ['https://costs-profile-fixture', '.supabase', '.co'].join(''),
  owner = { ...importOwner, source };
const id = (n: number) => `fb345000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const original = () =>
  parseTripSharingOriginal({
    format: 'family.trip-sharing-original.v1',
    source_url: source,
    command: {
      format: 'family.trip-invitation-command.v1',
      operation_id: id(1),
      scope: {
        version: 1,
        layer: 'published',
        trip_id: importTrip,
        family_id: owner.family_id,
        person_id: owner.person_id,
        user_id: owner.user_id,
        session_id: id(2),
      },
      link_id: id(3),
      token_sha256: 'a'.repeat(64),
      expected_revision: 4,
      subject_sha256: 'b'.repeat(64),
    },
  });
let fixture: Awaited<ReturnType<typeof familyImportFixture>>, entry: OriginalCommandEntry, visible: boolean;
const initial = familyAuthStore.getState();
const snapshot = async () => ({
  rows: await offlineDb.mutationQueue.toArray(),
  meta: await offlineDb.syncMeta.get(KEY),
});
function outcome(status = 'unknown', session = id(9)) {
  const p = original().command;
  return {
    format: 'family.trip-invitation-outcome.v1',
    operation_id: p.operation_id,
    current_scope: { ...p.scope, session_id: session },
    status,
    acknowledgement:
      status === 'unknown'
        ? null
        : {
            format: 'family.trip-invitation-ack.v1',
            operation_id: p.operation_id,
            trip_id: importTrip,
            person_id: owner.person_id,
            link_id: id(3),
            original_session_id: id(2),
            status,
            changed: status === 'committed' ? true : null,
            roster_id: status === 'committed' ? id(4) : null,
            revision_before: 4,
            revision_after: status === 'committed' ? 5 : null,
            read_current_required: true,
          },
  };
}
beforeEach(async () => {
  installTestLocks();
  setForcedOffline(false);
  visible = true;
  for (const [k, v] of Object.entries({
    VITE_DATA_PLANE: 'supabase',
    VITE_SUPABASE_URL: source,
    [policy.field]: policy.tripGovernanceProduction,
  }))
    vi.stubEnv(k, v);
  vi.stubGlobal('location', { origin: 'https://costs-production.example.invalid' });
  fixture = await familyImportFixture(owner);
  await fixture.repo.session();
  const session = captureWriteSession(),
    native = (await fixture.repo.views()).ids.register('trip', importTrip);
  entry = await retainTripSharing(session, original(), native);
  entry = await markTripSharingAttempted(session, entry, original().command.scope);
  familyAuthStore.setState({
    isAuthenticated: true,
    isLoading: false,
    authGate: 'ok',
    authCheckFailed: false,
    authUserId: owner.user_id,
    familyId: owner.family_id,
    personId: owner.person_id,
    membershipRole: 'patriarch',
    isSuperAdmin: false,
  });
  vi.stubEnv(policy.field, policy.tripGovernanceFallback);
  state.auth.mockReset().mockResolvedValue({ user_id: owner.user_id, session_id: id(9) });
  state.rpc.mockReset().mockResolvedValue({ data: outcome(), error: null });
  state.client = { rpc: state.rpc };
});
afterEach(async () => {
  await fixture.close();
  familyAuthStore.setState(initial, true);
  setForcedOffline(false);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const open = () => createTripGovernanceRecovery(() => visible);
it('discovers retained work without Auth/RPC calls or local writes', async () => {
  const before = await snapshot(),
    recovery = open(),
    saved = await recovery.snapshot();
  expect(saved.items).toEqual([
    { key: 'trip_sharing:' + entry.id, label: 'Sharing or invitation request', phase: 'attempted', canCheck: true },
  ]);
  expect(state.rpc).not.toHaveBeenCalled();
  expect(state.auth).not.toHaveBeenCalled();
  expect(await snapshot()).toEqual(before);
});
it.each(['unknown', 'committed', 'cancelled'])(
  'checks the original from a successor session and preserves bytes after %s',
  async (status) => {
    const before = await snapshot(),
      recovery = open();
    await recovery.snapshot();
    state.rpc.mockResolvedValue({ data: outcome(status), error: null });
    expect(await recovery.inspect('trip_sharing:' + entry.id)).toBe(status);
    expect(state.rpc).toHaveBeenCalledExactlyOnceWith('get_family_trip_invitation_outcome_v1', {
      p_command: original().command,
      p_cancel: false,
    });
    expect(await snapshot()).toEqual(before);
  }
);
it('refuses a result check without prior original discovery', async () => {
  await expect(open().inspect('trip_sharing:' + entry.id)).rejects.toThrow();
  expect(state.rpc).not.toHaveBeenCalled();
});
it.each(['visibility', 'role', 'Family', 'person', 'profile', 'offline', 'session', 'cross-tab'])(
  'refuses an in-flight result after %s changes',
  async (kind) => {
    const before = await snapshot(),
      recovery = open();
    await recovery.snapshot();
    let resolve!: (v: unknown) => void;
    state.rpc.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        })
    );
    const work = recovery.inspect('trip_sharing:' + entry.id);
    const observed = expect(work).rejects.toThrow();
    await vi.waitFor(() => expect(state.rpc).toHaveBeenCalledOnce());
    if (kind === 'visibility') visible = false;
    if (kind === 'role') familyAuthStore.setState({ membershipRole: 'child' });
    if (kind === 'Family') familyAuthStore.setState({ familyId: id(80) });
    if (kind === 'person') familyAuthStore.setState({ personId: id(81) });
    if (kind === 'profile') vi.stubEnv(policy.field, policy.tripGovernanceProduction);
    if (kind === 'offline') setForcedOffline(true);
    if (kind === 'session') state.auth.mockResolvedValue({ user_id: owner.user_id, session_id: id(83) });
    if (kind === 'cross-tab') await offlineDb.mutationQueue.update(entry.id, { attempts: 22 });
    resolve({ data: outcome('committed'), error: null });
    await observed;
    expect((await offlineDb.syncMeta.get(KEY))?.familyBookingCreationArchive).toEqual(
      before.meta?.familyBookingCreationArchive
    );
  }
);
it('preserves originals when the permission layer is closed', async () => {
  const before = await snapshot(),
    recovery = open();
  await recovery.snapshot();
  state.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied' } });
  await expect(recovery.inspect('trip_sharing:' + entry.id)).rejects.toThrow('cannot be checked');
  expect(await snapshot()).toEqual(before);
});
it.each(['session', 'operation', 'Family', 'acknowledgement'])('refuses forged %s response evidence', async (kind) => {
  const recovery = open();
  await recovery.snapshot();
  const value = outcome('committed');
  if (kind === 'session') value.current_scope.session_id = id(80);
  if (kind === 'operation') value.operation_id = id(81);
  if (kind === 'Family') value.current_scope.family_id = id(82);
  if (kind === 'acknowledgement' && value.acknowledgement) value.acknowledgement.original_session_id = id(83);
  state.rpc.mockResolvedValue({ data: value, error: null });
  await expect(recovery.inspect('trip_sharing:' + entry.id)).rejects.toThrow();
});
it('refuses overlapping explicit checks without duplicating a request', async () => {
  const recovery = open();
  await recovery.snapshot();
  let resolve!: (v: unknown) => void;
  state.rpc.mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      })
  );
  const work = recovery.inspect('trip_sharing:' + entry.id);
  await vi.waitFor(() => expect(state.rpc).toHaveBeenCalledOnce());
  await expect(recovery.inspect('trip_sharing:' + entry.id)).rejects.toThrow('already running');
  resolve({ data: outcome(), error: null });
  await work;
  expect(state.rpc).toHaveBeenCalledOnce();
});
it('keeps corrupt/unsupported journals visible as retained work without result admission', async () => {
  const meta = await offlineDb.syncMeta.get(KEY);
  if (!meta) throw Error('Original journal required');
  await offlineDb.syncMeta.put({
    ...meta,
    familyBookingCreationArchive: { format: 'family.original-command-archive.v999' },
  });
  const before = await snapshot(),
    recovery = open(),
    saved = await recovery.snapshot();
  expect(saved.items).toEqual([]);
  expect(saved.otherSaved).toBeGreaterThan(0);
  await expect(recovery.inspect('trip_sharing:' + entry.id)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
});
it.each(['mfa_challenge', 'mfa_enroll', 'suspended'] as const)('refuses construction at the %s gate', (authGate) => {
  familyAuthStore.setState({ authGate });
  expect(open).toThrow();
  expect(state.rpc).not.toHaveBeenCalled();
});
it('rechecks current export authority and refuses a lost manager grant', async () => {
  const recovery = open();
  state.rpc.mockResolvedValue({ data: { family_id: owner.family_id, can_manage: false, jobs: [] }, error: null });
  await expect(recovery.download(id(90))).rejects.toThrow();
  expect(state.rpc).toHaveBeenCalledExactlyOnceWith('list_family_export_jobs', { p_family_id: owner.family_id });
});

it('checks a validated New Trip journal through a read-only session without changing drafts or events', async () => {
  vi.stubEnv(policy.field, policy.tripGovernanceProduction);
  const writer = captureWriteSession();
  const draft = await saveNewTripDraft(writer, id(40), 0, {
    format: 'family.new-trip-draft.v1',
    step: 'review',
    fields: {
      name: 'Original family proposal',
      notes: '',
      start_date: '',
      end_date: '',
      day_count: 7,
      currency_code: 'EUR',
      country_ids: [id(41)],
      place_ids: [],
      traveler_person_ids: [owner.person_id],
      primary_country_id: id(41),
      occasion: 'trip',
      reminder_days: 3,
    },
    labels: { countries: {}, places: {}, travelers: {} },
    queries: { cover: '', country: '', place: '' },
    custom_reminder: false,
    cover: { kind: 'none' },
  });
  const view = await prepareNewTripSubmission(
    writer,
    { draftId: id(40), revision: draft.head.revision, sha256: draft.revision.sha256 },
    {
      version: 1,
      layer: 'proposal',
      family_id: owner.family_id,
      user_id: owner.user_id,
      person_id: owner.person_id,
      session_id: id(2),
    },
    id(42)
  );
  const records = async () => ({
    submissions: await offlineDb.familyNewTripSubmissions.toArray(),
    events: await offlineDb.familyNewTripSubmissionEvents.toArray(),
    drafts: await offlineDb.familyNewTripDrafts.toArray(),
  });
  const before = await records();
  vi.stubEnv(policy.field, policy.tripGovernanceFallback);
  const recovery = open();
  expect((await recovery.snapshot()).items).toContainEqual({
    key: 'new_trip:' + id(42),
    label: 'New trip request',
    phase: 'prepared',
    canCheck: true,
  });
  state.rpc.mockResolvedValue({
    error: null,
    data: {
      format: 'family.new-trip-outcome.v1',
      operation_id: id(42),
      current_scope: { ...view.original.command.scope, session_id: id(9) },
      status: 'unknown',
      acknowledgement: null,
      cover_outcome: null,
    },
  });
  expect(await recovery.inspect('new_trip:' + id(42))).toBe('unknown');
  expect(state.rpc).toHaveBeenCalledExactlyOnceWith('get_family_new_trip_outcome_v1', {
    p_command: view.original.command,
    p_cancel: false,
  });
  expect(await records()).toEqual(before);
  expect(() => captureWriteSession()).toThrow('paused');
});

it.each([
  { VITE_DATA_PLANE: 'nest' },
  { VITE_FAMILY_CORE_WRITER_PROFILE: 'primary-core-fallback-v1' },
  { VITE_FAMILY_UNREVIEWED_QUALIFICATION: 'yes' },
])('refuses unqualified recovery configuration before Auth or RPC %j', (extra) => {
  for (const [key, value] of Object.entries(extra)) vi.stubEnv(key, value);
  expect(open).toThrow();
  expect(state.auth).not.toHaveBeenCalled();
  expect(state.rpc).not.toHaveBeenCalled();
});

it('refuses a cached okay gate while current Family validation is pending', () => {
  familyAuthStore.setState({ isLoading: true, authGate: 'ok' });
  expect(open).toThrow();
  expect(state.auth).not.toHaveBeenCalled();
  expect(state.rpc).not.toHaveBeenCalled();
});

it('treats an actual export-history permission denial as no current access without exposing jobs', async () => {
  const recovery = open();
  state.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'not authorized' } });
  await expect(recovery.jobs()).resolves.toEqual({ familyId: owner.family_id, canManage: false, jobs: [] });
  await expect(recovery.download(id(90))).rejects.toThrow();
  expect(state.rpc.mock.calls.every(([name]) => name === 'list_family_export_jobs')).toBe(true);
});
it('does not relabel an export service failure as permission denial', async () => {
  const recovery = open();
  const error = { code: 'XX000', message: 'service unavailable' };
  state.rpc.mockResolvedValue({ data: null, error });
  await expect(recovery.jobs()).rejects.toBe(error);
});
it('does not turn a stale export permission response into a current access result', async () => {
  const recovery = open();
  state.rpc.mockImplementation(async () => {
    visible = false;
    return { data: null, error: { code: '42501', message: 'not authorized' } };
  });
  await expect(recovery.jobs()).rejects.toThrow('Recovery access changed');
});

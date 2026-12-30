import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { exactTripCapture } from '../../../tests/helpers/familyCompleteTripV5';
import { peopleTripCapture } from '../../../tests/helpers/familyCompleteTripV6';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { installTestLocks } from '../../../tests/helpers/webLocks';
import { setAuthed } from '../../sync/authGate';
import { projectCompleteTrip } from './completeTripProjection';
import { deriveCompleteTripV5, serializeCompleteTripV5 } from './completeTripV5';
import { currentPlannerBoundaryOwner } from './plannerBoundaryOwner';
import { createFamilyPlannerCohort } from './plannerCohort';
import { createPlannerBundle } from './plannerCohortBundle';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import type { FamilyHandler } from './transport';
const sdk = vi.hoisted(() => ({
  rpc: vi.fn(),
  complete: vi.fn(),
  tasks: vi.fn(),
  packing: vi.fn(),
  source: 'http://127.0.0.1:58071',
}));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => sdk.source }));
vi.mock('@family/backend/supabase/stayRpc', async (imported) => ({
  ...(await imported<object>()),
  stayAuthIdentity: async () => ({
    user_id: fixture.data.expenses.scope.user_id,
    session_id: fixture.data.expenses.scope.session_id,
  }),
}));
vi.mock('./completePlannerRead', () => ({ createCompletePlannerReader: () => ({ read: sdk.complete }) }));
vi.mock('./plannerTasks', async (imported) => ({
  ...(await imported<object>()),
  createPlannerTaskReader: () => ({ read: sdk.tasks }),
}));
vi.mock('./plannerPacking', async (imported) => ({
  ...(await imported<object>()),
  createPlannerPackingReader: () => ({ read: sdk.packing }),
}));
let fixture: ReturnType<typeof exactTripCapture>,
  repo: FamilyFrontendRepository,
  app: ReturnType<typeof vi.fn<FamilyHandler>>;
const read = () =>
  createPlannerBundle(repo, {} as never, app, () => false, {
    source: () => sdk.source,
    completePlanner: true,
    expenseCommands: true,
  })(fixture.scope.trip_id);
beforeEach(async () => {
  await resetOfflineTestDatabase();
  installTestLocks();
  setAuthed(true);
  sdk.source = 'http://127.0.0.1:58071';
  vi.stubEnv('VITE_FAMILY_EXPENSE_READ_QUALIFICATION', 'local-v5');
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', 'local-original-v1');
  fixture = exactTripCapture();
  const scope = fixture.scope;
  const actor: FamilySession = {
    userId: scope.user_id,
    familyId: scope.family_id,
    personId: scope.person_id,
    user: {
      username: 'Synthetic bundle',
      email: 'bundle@fixture.invalid',
      avatar_url: null,
      created_at: '2026-01-01',
    },
  };
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ source: sdk.source, userId: actor.userId, familyId: actor.familyId, personId: actor.personId })
  );
  await repo.session();
  const projected = await projectCompleteTrip(await serializeCompleteTripV5(fixture), () => {}),
    data = deriveCompleteTripV5(fixture.data);
  vi.spyOn(repo, 'tripHeader').mockResolvedValue(fixture.data.header as never);
  vi.spyOn(repo, 'categories').mockResolvedValue({ categories: projected.bundle.categories } as never);
  const fence = async () => {};
  sdk.complete.mockReset().mockResolvedValue({
    planner: { ...fixture.data.core.planner, state: projected.state },
    booking: { packet: data.booking, reservations: projected.bundle.reservations, fence },
    stays: { accommodations: projected.accommodations, generation: 'synthetic' },
    fence,
  });
  sdk.tasks.mockReset().mockResolvedValue({ packet: data.tasks, items: projected.bundle.todoItems, fence });
  sdk.packing.mockReset().mockResolvedValue({
    packet: data.packing,
    items: projected.bundle.packingItems,
    projection: projected.packing,
    categoryPacket: fixture.data.packing_categories_v2,
    fence,
  });
  sdk.rpc.mockReset().mockResolvedValue({ data: fixture.data.expenses, error: null });
  app = vi.fn<FamilyHandler>(async (request) => {
    if (request.pathname.endsWith('/budget')) throw Error('Legacy numeric budget request forbidden');
    if (request.pathname.endsWith('/files'))
      return {
        files: projected.bundle.files.map((f) => ({ ...f, reservation_title: f.reservation_title ?? null })),
      };
    if (request.pathname.endsWith('/members')) return { members: projected.bundle.members };
    if (request.pathname === '/tags') return { tags: projected.bundle.tags };
    throw Error('Unexpected ancillary request ' + request.pathname);
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  setAuthed(false);
  await resetOfflineTestDatabase();
});
it('uses the actual complete bundle join with one exact snapshot and no legacy budget read', async () => {
  const result = await read();
  expect(result.familyExpenseSnapshot).toEqual(fixture.data.expenses);
  expect(result.budgetItems[0].total_price).toBe(-0.03);
  expect(sdk.rpc).toHaveBeenCalledExactlyOnceWith('get_family_expense_snapshot_v1', {
    p_trip_id: fixture.scope.trip_id,
  });
  expect(app.mock.calls.some((c) => c[0].pathname.endsWith('/budget'))).toBe(false);
});
it.each(['revision', 'currency'] as const)(
  'refuses a mismatched %s across independently read planner/expense modules',
  async (field) => {
    const financial = structuredClone(fixture.data.expenses);
    if (field === 'revision') financial.trip_revision++;
    else financial.trip_currency_code = 'EUR';
    sdk.rpc.mockResolvedValueOnce({ data: financial, error: null });
    await expect(read()).rejects.toMatchObject({ code: 'planner_bundle_changed' });
  }
);
it('refuses closed qualification before any bundle request', async () => {
  vi.stubEnv('VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION', '');
  expect(() => read()).toThrow('not qualified');
  expect(sdk.complete).not.toHaveBeenCalled();
  expect(sdk.rpc).not.toHaveBeenCalled();
});
it('installs the typed expense workspace through the real complete cohort and revokes it on release', async () => {
  const cohort = createFamilyPlannerCohort(repo, {
    completePlanner: true,
    expenseCommands: true,
    application: app,
    source: () => sdk.source,
    reportError: () => {},
  });
  const release = cohort.install();
  try {
    await cohort.loadTrip(fixture.scope.trip_id);
    const owner = currentPlannerBoundaryOwner();
    expect(owner?.expenseWorkspace).toBe(cohort.expenseWorkspace);
    if (!owner?.expenseWorkspace) throw Error('Complete financial workspace is missing');
    const workspace = await owner.expenseWorkspace.open(fixture.scope.trip_id);
    expect(workspace.current()).toBe(true);
    release();
    expect(workspace.current()).toBe(false);
    await expect(
      workspace.observe({
        expense_id: crypto.randomUUID(),
        currency_code: 'USD',
        reservation_id: null,
      })
    ).rejects.toThrow();
    expect(currentPlannerBoundaryOwner()).toBeNull();
  } finally {
    release();
  }
});
it.each([
  [false, false],
  [true, false],
  [false, true],
])(
  'keeps the typed workspace absent without paired command=%s / complete=%s qualification',
  (expenseCommands, completePlanner) => {
    const cohort = createFamilyPlannerCohort(repo, {
      expenseCommands,
      completePlanner,
      application: app,
      reportError: () => {},
    });
    expect(cohort.expenseWorkspace).toBeUndefined();
    cohort.dispose();
  }
);

function completePeople() {
  vi.stubEnv('VITE_FAMILY_TRIP_PEOPLE_QUALIFICATION', 'local-read-v1');
  const people = peopleTripCapture().data.people;
  vi.mocked(repo.tripHeader).mockResolvedValue({
    ...fixture.data.header,
    family_trip_revision: fixture.data.core.trip_revision,
  } as never);
  sdk.rpc.mockImplementation(async (name: string) => ({
    data: name === 'get_family_trip_people_view_v1' ? structuredClone(people) : fixture.data.expenses,
    error: null,
  }));
  return people;
}
it('the complete online bundle binds people to its planner revision and keeps explicit guests/retired travelers instead of using legacy member rows', async () => {
  const people = completePeople(),
    bundle = await read();
  expect(bundle.members.filter((row) => row.username === 'Same name')).toEqual([
    expect.objectContaining({ is_guest: false, is_active: true, selectable: true }),
    expect.objectContaining({ is_guest: true, is_active: false, selectable: false }),
  ]);
  expect(bundle.members.some((row) => row.username === people.owner!.display_name)).toBe(false);
  expect(app.mock.calls.some(([request]) => request.pathname.endsWith('/members'))).toBe(false);
  // The checked packet belongs to preparation. The actual publication boundary
  // is separately exercised by plannerCohort.bundlePeople/coherentTripCapture.
  expect(bundle.familyTripPeopleSnapshot).toEqual(people);
});
it.each(['revision', 'header-revision', 'session', 'unknown', 'refused'])(
  'refuses a %s people read instead of a mixed bundle/legacy fallback',
  async (field) => {
    const people = completePeople();
    if (field === 'revision') people.revision = String(Number(people.revision) + 1);
    if (field === 'header-revision')
      vi.mocked(repo.tripHeader).mockResolvedValue({
        ...fixture.data.header,
        family_trip_revision: fixture.data.core.trip_revision + 1,
      } as never);
    if (field === 'session') people.scope.session_id = crypto.randomUUID();
    if (field === 'unknown') Object.assign(people, { peer_email: 'peer@fixture.invalid' });
    if (field === 'refused')
      sdk.rpc.mockImplementation(async (name: string) =>
        name === 'get_family_trip_people_view_v1'
          ? { data: null, error: { status: 403, code: '42501' } }
          : { data: fixture.data.expenses, error: null }
      );
    await expect(read()).rejects.toBeDefined();
    expect(app.mock.calls.some(([request]) => request.pathname.endsWith('/members'))).toBe(false);
  }
);

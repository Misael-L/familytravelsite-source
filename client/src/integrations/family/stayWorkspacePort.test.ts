import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { workspaceFixture } from '../../../tests/helpers/familyStayWorkspace';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { resetAllStores } from '../../../tests/helpers/store';
import { useTripStore } from '../../store/tripStore';
import { setAuthed } from '../../sync/authGate';
import type { createPlannerViewReader } from './plannerView';
import { FamilyFrontendRepository, type FamilySession } from './repository';
import { createStayWorkspacePort } from './stayWorkspacePort';
const mocks = vi.hoisted(() => ({ manager: vi.fn(), booking: vi.fn() }));
vi.mock('./stayWebsiteSession', () => ({ createStayWebsiteSession: mocks.manager }));
vi.mock('./plannerBookings', () => ({ createPlannerBookingReader: () => ({ read: mocks.booking }) }));
let f: ReturnType<typeof workspaceFixture>,
  repo: FamilyFrontendRepository,
  actor: FamilySession,
  source: string,
  planner: ReturnType<typeof createPlannerViewReader>,
  manager: Record<string, ReturnType<typeof vi.fn>>,
  form: {
    close: ReturnType<typeof vi.fn>;
    submit: ReturnType<typeof vi.fn<(body: unknown) => Promise<{ status: string }>>>;
    context: Record<string, unknown>;
    proposal: Record<string, unknown>;
  },
  refresh: ReturnType<typeof vi.fn<(trip: string) => Promise<void>>>;
beforeEach(async () => {
  resetAllStores();
  await resetOfflineTestDatabase();
  setAuthed(true);
  f = workspaceFixture();
  source = f.f.packet.source_url;
  actor = {
    userId: f.f.scope.user_id,
    personId: f.f.scope.person_id,
    familyId: f.f.scope.family_id,
    user: { username: 'Fixture', email: 'fixture@fixture.invalid', avatar_url: null, created_at: '2026-01-01' },
  };
  repo = new FamilyFrontendRepository(
    async () => actor,
    undefined,
    () => ({ userId: actor.userId, personId: actor.personId, familyId: actor.familyId, source })
  );
  await repo.session();
  const id = (await repo.views()).ids.register('trip', f.view.scope.trip_id);
  useTripStore.setState({ trip: { id } as never });
  planner = {
    read: vi.fn(async () => ({
      state: {
        trip_id: f.view.scope.trip_id,
        family_id: f.view.scope.family_id,
        trip_revision: f.view.revision,
        locations: f.choices.locations,
        days: f.choices.days,
      },
    })),
  } as unknown as typeof planner;
  mocks.booking.mockReset().mockImplementation(async () => ({
    packet: {
      trip_id: f.view.scope.trip_id,
      family_id: f.view.scope.family_id,
      user_id: f.view.scope.user_id,
      person_id: f.view.scope.person_id,
      trip_revision: f.view.revision,
      days: f.choices.days,
      bookings: f.choices.hotels.map((h) => ({ record: { ...h, type: 'hotel' } })),
    },
    fence: vi.fn(),
  }));
  form = {
    close: vi.fn(),
    submit: vi.fn(async () => ({ status: 'committed', current: f.view })),
    context: {
      observation: { trip_revision: f.view.revision },
      state: f.row,
      admission: { direct: true, propose: true },
    },
    proposal: { id: 'proposal', command_sha256: 'a'.repeat(64) },
  };
  manager = {
    view: vi.fn(async () => structuredClone(f.view)),
    retained: vi.fn(async () => []),
    close: vi.fn(),
    openCreate: vi.fn(async () => form),
    openChange: vi.fn(async () => form),
    openReview: vi.fn(async () => form),
    recover: vi.fn(),
  };
  mocks.manager.mockReset().mockResolvedValue(manager);
  refresh = vi.fn<(trip: string) => Promise<void>>().mockResolvedValue(undefined);
});
afterEach(async () => {
  setAuthed(false);
  await resetOfflineTestDatabase();
  vi.restoreAllMocks();
});
const port = () => createStayWorkspacePort(repo, planner, refresh, { qualified: true, source: () => source });
const open = () => port().open(useTripStore.getState().trip?.id ?? 0);
it('builds named day, lodging and available-hotel choices from the same Trip revision', async () => {
  const s = await open(),
    data = await s.read();
  expect(data.problem).toBe('');
  expect(data.choices?.days).toEqual(f.choices.days);
  expect(data.choices?.locations[0].name).toBe('Manual lodging');
  expect(data.choices?.hotels[0].title).toBe('Existing manual hotel');
});
it('keeps recovery and the management snapshot available when a choice snapshot is stale', async () => {
  mocks.booking.mockImplementation(async () => ({ packet: { trip_revision: 1 }, fence: vi.fn() }));
  const data = await (await open()).read();
  expect(data.choices).toBeNull();
  expect(data.view).toEqual(f.view);
  expect(data.problem).toContain('Trip changed');
});
it('does not prepare a new original after the Trip changed while a creation form was open', async () => {
  form.context.observation = { trip_revision: 99 };
  await expect((await open()).create(f.view.revision, f.row.location.id, false)).rejects.toThrow(
    'while this form was open'
  );
  expect(form.close).toHaveBeenCalled();
  expect(form.submit).not.toHaveBeenCalled();
});
it('does not prepare an edit against a newer original stay snapshot', async () => {
  form.context.state = { ...f.row, fields: { ...f.row.fields, notes: 'Newer stay' } };
  await expect(
    (await open()).change(f.row, { location_id: f.row.location.id, booking: { kind: 'retain' } })
  ).rejects.toThrow('while this form was open');
  expect(form.submit).not.toHaveBeenCalled();
});
it('refuses a changed proposal digest before sending a review', async () => {
  await expect(
    (await open()).review('review_creation', { id: 'proposal', command_sha256: 'b'.repeat(64) })
  ).rejects.toThrow('proposal changed');
  expect(form.close).toHaveBeenCalled();
  expect(form.submit).not.toHaveBeenCalled();
});
it('refreshes the complete planner only after the exact form result and requires fresh choices before success', async () => {
  const events: string[] = [];
  form.submit.mockImplementation(async () => {
    events.push('submit');
    return { status: 'proposed' };
  });
  refresh.mockImplementation(async () => {
    events.push('refresh');
  });
  const s = await open(),
    editor = await s.create(f.view.revision, f.row.location.id, false),
    result = await editor.submit({ opaque: 'original' });
  expect(events).toEqual(['submit', 'refresh']);
  expect(result.status).toBe('proposed');
  expect(result.data.choices).not.toBeNull();
});
it.each(['reset', 'source', 'trip', 'actor'] as const)('retires open controls after %s changes', async (kind) => {
  const p = port(),
    s = await p.open(useTripStore.getState().trip?.id ?? 0);
  if (kind === 'reset') p.reset();
  if (kind === 'source') source = 'https://other.invalid';
  if (kind === 'trip') useTripStore.setState({ trip: { id: 77 } as never });
  if (kind === 'actor') actor = { ...actor, personId: crypto.randomUUID() };
  expect(s.current()).toBe(false);
  await expect(s.read()).rejects.toThrow();
  expect(form.submit).not.toHaveBeenCalled();
});
it('keeps the original form available when complete planner refresh fails after submission', async () => {
  refresh.mockRejectedValueOnce(new Error('Refresh interrupted'));
  const editor = await (await open()).create(f.view.revision, f.row.location.id, false);
  await expect(editor.submit({ opaque: 'original' })).rejects.toThrow('Refresh interrupted');
  expect(form.close).not.toHaveBeenCalled();
  await editor.submit({ opaque: 'original' });
  expect(form.submit.mock.calls.map(([body]) => body)).toEqual([{ opaque: 'original' }, { opaque: 'original' }]);
});

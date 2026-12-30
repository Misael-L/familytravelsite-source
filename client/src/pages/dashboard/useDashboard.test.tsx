import * as guestQualification from '../../integrations/family/guestCopyQualification';
import * as lifecycleQualification from '../../integrations/family/tripLifecycleQualification';
import { tripRepo } from '../../repo/tripRepo';
import { invalidateOfflineSession, reopenForUser } from '../../db/offlineDb';
import { setAuthed } from '../../sync/authGate';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { http, HttpResponse } from 'msw';
import { server } from '../../../tests/helpers/msw/server';
import { resetAllStores, seedStore } from '../../../tests/helpers/store';
import { buildUser, buildTrip } from '../../../tests/helpers/factories';
import { addListener } from '../../api/websocket';
import { TranslationProvider } from '../../i18n/TranslationContext';
import { useAuthStore } from '../../store/authStore';
import { tripsApi } from '../../api/client';
import * as familyRuntime from '../../integrations/family/runtime';
import * as fxQualification from '../../integrations/family/expenseFxQualification';
import { useDashboard } from './useDashboard';
import type { DashboardTrip, HeroBundle } from './dashboardModel';

// Retrying reloads the user, and loadUser registers the background sync
// triggers: a 30 s heartbeat and window listeners that nothing here
// unregisters, so they outlive the test and can fire, and log, while the
// file's worker shuts down. Nothing here is about sync.
vi.mock('../../sync/syncTriggers', () => ({ registerSyncTriggers: vi.fn(), unregisterSyncTriggers: vi.fn() }));

// FE-HOOK-DASH-001 onwards

const PARIS = buildTrip({ id: 101, title: 'Paris Adventure', start_date: '2026-07-01', end_date: '2026-07-10' });
const TOKYO = buildTrip({ id: 102, title: 'Tokyo Trip', start_date: '2027-09-01', end_date: '2027-09-15' });
const ROME = buildTrip({ id: 103, title: 'Old Rome', start_date: '2024-01-01', end_date: '2024-01-07', is_archived: 1 });

let toastCalls: Array<[string, string | undefined]>;

function tripsHandler(active: DashboardTrip[], archived: DashboardTrip[] = []) {
  server.use(
    http.get('/api/trips', ({ request }) => {
      const url = new URL(request.url);
      return HttpResponse.json({ trips: url.searchParams.get('archived') ? archived : active });
    }),
  );
}

function wrapper({ children }: { children: React.ReactNode }) {
  return (
    <MemoryRouter initialEntries={['/dashboard']}>
      <TranslationProvider>{children}</TranslationProvider>
    </MemoryRouter>
  );
}

function createWrapper(entry: string) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <MemoryRouter initialEntries={[entry]}>
        <TranslationProvider>{children}</TranslationProvider>
      </MemoryRouter>
    );
  };
}

async function mountLoaded(entry = '/dashboard', options?: Parameters<typeof useDashboard>[0]) {
  const view = renderHook(() => useDashboard(options), { wrapper: entry === '/dashboard' ? wrapper : createWrapper(entry) });
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  return view;
}

beforeEach(async () => {
  resetAllStores();
  const user = buildUser({ id: 1 });
  seedStore(useAuthStore, { isAuthenticated: true, user });
  await reopenForUser(user.id);
  await resetOfflineTestDatabase();
  setAuthed(true);
  server.use(http.get('/api/auth/me', () => HttpResponse.json({ user })));
  toastCalls = [];
  window.__addToast = ((message: string, type?: string) => {
    toastCalls.push([message, type]);
    return 1;
  }) as unknown as typeof window.__addToast;
  tripsHandler([PARIS, TOKYO], [ROME]);
  server.use(
    http.get('/api/auth/travel-stats', () => HttpResponse.json({ totalTrips: 2, countries: ['fr'] })),
    http.get('/api/reservations/upcoming', () =>
      HttpResponse.json({ reservations: [{ id: 5, trip_id: 101, title: 'Louvre', type: 'ticket' }] })),
  );
});

afterEach(() => {
  delete window.__addToast;
});

describe('useDashboard', () => {
  it('FE-HOOK-DASH-001: loads trips, stats and the upcoming reservations', async () => {
    const { result } = await mountLoaded();

    expect(result.current.spotlight?.title).toBe('Tokyo Trip');
    expect(result.current.loadError).toBe(false);
    await waitFor(() => expect(result.current.stats?.totalTrips).toBe(2));
    await waitFor(() => expect(result.current.upcoming).toHaveLength(1));
  });

  it('FE-HOOK-DASH-002: the planned filter drops finished trips, completed keeps only them', async () => {
    const { result } = await mountLoaded();

    // Tokyo is the spotlight and therefore not repeated in the grid.
    expect(result.current.gridTrips.map(t => t.title)).toEqual([]);

    act(() => result.current.setTripFilter('completed'));
    expect(result.current.gridTrips.map(t => t.title)).toEqual(['Paris Adventure']);

    act(() => result.current.setTripFilter('archive'));
    expect(result.current.gridTrips.map(t => t.title)).toEqual(['Old Rome']);
  });

  it('FE-HOOK-DASH-003: ?create=1 opens the form and clears the query', async () => {
    const { result } = await mountLoaded('/dashboard?create=1');

    await waitFor(() => expect(result.current.showForm).toBe(true));
  });

  it('FE-HOOK-DASH-004: a failing trip load raises the error banner and toasts', async () => {
    server.use(http.get('/api/trips', () => HttpResponse.json({ error: 'boom' }, { status: 500 })));
    const { result } = await mountLoaded();

    expect(result.current.loadError).toBe(true);
    expect(toastCalls).toContainEqual(['Failed to load trips', 'error']);
  });

  it('FE-HOOK-DASH-005: retrying after recovery clears the banner', async () => {
    server.use(http.get('/api/trips', () => HttpResponse.json({ error: 'boom' }, { status: 500 })));
    const { result } = await mountLoaded();
    expect(result.current.loadError).toBe(true);

    tripsHandler([PARIS, TOKYO], [ROME]);
    act(() => { result.current.retryLoad(); });

    await waitFor(() => expect(result.current.loadError).toBe(false));
    expect(result.current.spotlight?.title).toBe('Tokyo Trip');
  });

  it('FE-HOOK-DASH-006: an unhealthy auth check also counts as a load error', async () => {
    const { result } = await mountLoaded();

    act(() => { useAuthStore.setState({ authCheckFailed: true }); });

    expect(result.current.loadError).toBe(true);
  });

  it('FE-HOOK-DASH-007: creating a trip prepends it and returns the payload', async () => {
    const created = buildTrip({ id: 200, title: 'Iceland', start_date: '2027-12-01', end_date: '2027-12-05' });
    server.use(http.post('/api/trips', () => HttpResponse.json({ trip: created })));
    const { result } = await mountLoaded();

    let payload: unknown;
    await act(async () => { payload = await result.current.handleCreate({ title: 'Iceland' }); });

    expect(payload).toEqual({ trip: created });
    expect(toastCalls).toContainEqual(['Trip created successfully!', 'success']);
    act(() => result.current.setTripFilter('planned'));
    expect(result.current.gridTrips.some(t => t.title === 'Iceland')).toBe(true);
  });

  it('FE-HOOK-DASH-008: a rejected create surfaces the API message', async () => {
    server.use(http.post('/api/trips', () => HttpResponse.json({ error: 'Title taken' }, { status: 400 })));
    const { result } = await mountLoaded();

    await expect(result.current.handleCreate({ title: 'Iceland' })).rejects.toThrow('Title taken');
  });

  it('FE-HOOK-DASH-009: updating replaces the edited trip', async () => {
    server.use(http.put('/api/trips/:id', () =>
      HttpResponse.json({ trip: { ...PARIS, title: 'Paris Reloaded' } })));
    const { result } = await mountLoaded();

    act(() => { result.current.setEditingTrip(PARIS); });
    await act(async () => { await result.current.handleUpdate({ title: 'Paris Reloaded' }); });

    act(() => result.current.setTripFilter('completed'));
    expect(result.current.gridTrips.map(t => t.title)).toEqual(['Paris Reloaded']);
    expect(toastCalls).toContainEqual(['Trip updated!', 'success']);
  });

  it('FE-HOOK-DASH-010: updating without an edited trip is a no-op', async () => {
    const { result } = await mountLoaded();

    await act(async () => { await result.current.handleUpdate({ title: 'nope' }); });

    expect(toastCalls).toEqual([]);
  });

  it('FE-HOOK-DASH-011: a rejected update surfaces the API message', async () => {
    server.use(http.put('/api/trips/:id', () => HttpResponse.json({ error: 'Locked' }, { status: 409 })));
    const { result } = await mountLoaded();

    act(() => { result.current.setEditingTrip(PARIS); });
    await expect(result.current.handleUpdate({ title: 'x' })).rejects.toThrow('Locked');
  });

  it('FE-HOOK-DASH-012: deleting drops the trip from both lists', async () => {
    server.use(http.delete('/api/trips/:id', () => HttpResponse.json({ success: true })));
    const { result } = await mountLoaded();

    act(() => { result.current.setDeleteTrip(PARIS); });
    await act(async () => { await result.current.confirmDelete(); });

    act(() => result.current.setTripFilter('completed'));
    expect(result.current.gridTrips).toHaveLength(0);
    expect(result.current.deleteTrip).toBeNull();
    expect(toastCalls).toContainEqual(['Trip deleted', 'success']);
  });

  it('FE-HOOK-DASH-013: confirming a delete without a target does nothing', async () => {
    const { result } = await mountLoaded();

    await act(async () => { await result.current.confirmDelete(); });

    expect(toastCalls).toEqual([]);
  });

  it('FE-HOOK-DASH-014: a failing delete toasts and keeps the trip', async () => {
    server.use(http.delete('/api/trips/:id', () => HttpResponse.json({}, { status: 500 })));
    const { result } = await mountLoaded();

    act(() => { result.current.setDeleteTrip(PARIS); });
    await act(async () => { await result.current.confirmDelete(); });

    expect(toastCalls).toContainEqual(['Failed to delete trip', 'error']);
    act(() => result.current.setTripFilter('completed'));
    expect(result.current.gridTrips).toHaveLength(1);
  });

  it('FE-HOOK-DASH-015: archiving moves the trip into the archive list', async () => {
    server.use(http.put('/api/trips/:id', () => HttpResponse.json({ trip: { ...PARIS, is_archived: 1 } })));
    const { result } = await mountLoaded();

    await act(async () => { await result.current.handleArchive(101); });

    act(() => result.current.setTripFilter('archive'));
    expect(result.current.gridTrips.map(t => t.id)).toContain(101);
    expect(toastCalls).toContainEqual(['Trip archived', 'success']);
  });

  it('FE-HOOK-DASH-016: a failing archive only toasts', async () => {
    server.use(http.put('/api/trips/:id', () => HttpResponse.json({}, { status: 500 })));
    const { result } = await mountLoaded();

    await act(async () => { await result.current.handleArchive(101); });

    expect(toastCalls).toContainEqual(['Failed to archive trip', 'error']);
  });

  it('FE-HOOK-DASH-016b: an archive the server refuses says why (#2604)', async () => {
    server.use(http.put('/api/trips/:id', () => HttpResponse.json({ error: 'No permission to archive/unarchive this trip' }, { status: 403 })));
    const { result } = await mountLoaded();

    await act(async () => { await result.current.handleArchive(101); });
    await act(async () => { await result.current.handleUnarchive(103); });

    expect(toastCalls.filter(c => c[1] === 'error')).toEqual([
      ['No permission to archive/unarchive this trip', 'error'],
      ['No permission to archive/unarchive this trip', 'error'],
    ]);
  });

  it('FE-HOOK-DASH-016c: a delete or copy the server refuses says why (#2604)', async () => {
    server.use(
      http.delete('/api/trips/:id', () => HttpResponse.json({ error: 'No permission to delete this trip' }, { status: 403 })),
      http.post('/api/trips/:id/copy', () => HttpResponse.json({ error: 'No permission to create trips' }, { status: 403 })),
    );
    const { result } = await mountLoaded();

    act(() => { result.current.setDeleteTrip(PARIS); });
    await act(async () => { await result.current.confirmDelete(); });
    act(() => { result.current.setCopyTrip(PARIS); });
    await act(async () => { await result.current.confirmCopy(); });

    expect(toastCalls).toContainEqual(['No permission to delete this trip', 'error']);
    expect(toastCalls).toContainEqual(['No permission to create trips', 'error']);
  });

  it('FE-HOOK-DASH-017: restoring moves the trip back into the active list', async () => {
    server.use(http.put('/api/trips/:id', () => HttpResponse.json({ trip: { ...ROME, is_archived: 0 } })));
    const { result } = await mountLoaded();

    await act(async () => { await result.current.handleUnarchive(103); });

    act(() => result.current.setTripFilter('archive'));
    expect(result.current.gridTrips).toHaveLength(0);
    act(() => result.current.setTripFilter('completed'));
    expect(result.current.gridTrips.map(t => t.id)).toContain(103);
    expect(toastCalls).toContainEqual(['Trip restored', 'success']);
  });

  it('FE-HOOK-DASH-018: a failing restore only toasts', async () => {
    server.use(http.put('/api/trips/:id', () => HttpResponse.json({}, { status: 500 })));
    const { result } = await mountLoaded();

    await act(async () => { await result.current.handleUnarchive(103); });

    expect(toastCalls).toContainEqual(['Failed to restore trip', 'error']);
  });

  it('keeps a Family copy dialog open and retries the same request after a lost reply', async () => {
    const family = vi.spyOn(familyRuntime, 'isFamilyFrontendActive').mockReturnValue(true);
    try {
      const requests: unknown[] = [];
      server.use(http.post('/api/trips/:id/copy', async ({ request }) => {
        const body = await request.json() as { title: string; operation_id?: string };
        requests.push(body);
        if (requests.length === 1) return HttpResponse.error();
        return HttpResponse.json({ trip: { ...PARIS, id: 300, title: body.title } });
      }));
      const { result } = await mountLoaded();
      act(() => { result.current.setCopyTrip(PARIS); });
      await act(async () => { await result.current.confirmCopy(); });

      expect(result.current.copyTrip?.id).toBe(PARIS.id);
      expect(result.current.copyRetry).toBe(true);
      expect(requests).toEqual([expect.objectContaining({
        title: 'Paris Adventure (copy)', operation_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      })]);
      await act(async () => { await result.current.confirmCopy(); });
      expect(requests[1]).toEqual(requests[0]);
      expect(result.current.copyTrip).toBeNull();
    } finally {
      family.mockRestore();
    }
  });

  it('FE-HOOK-DASH-019: copying adds the duplicate and clears the dialog', async () => {
    server.use(http.post('/api/trips/:id/copy', async ({ request }) => {
      const body = await request.json() as { title: string };
      return HttpResponse.json({ trip: { ...PARIS, id: 300, title: body.title } });
    }));
    const { result } = await mountLoaded();

    act(() => { result.current.setCopyTrip(PARIS); });
    await act(async () => { await result.current.confirmCopy(); });

    act(() => result.current.setTripFilter('completed'));
    expect(result.current.gridTrips.map(t => t.title)).toContain('Paris Adventure (copy)');
    expect(result.current.copyTrip).toBeNull();
  });

  it('FE-HOOK-DASH-020: copying without a target does nothing', async () => {
    const { result } = await mountLoaded();

    await act(async () => { await result.current.confirmCopy(); });

    expect(toastCalls).toEqual([]);
  });

  it('FE-HOOK-DASH-021: a failing copy only toasts', async () => {
    server.use(http.post('/api/trips/:id/copy', () => HttpResponse.json({}, { status: 500 })));
    const { result } = await mountLoaded();

    act(() => { result.current.setCopyTrip(PARIS); });
    await act(async () => { await result.current.confirmCopy(); });

    expect(toastCalls).toContainEqual(['Failed to copy trip', 'error']);
  });

  it('FE-HOOK-DASH-022: the view mode toggle persists to localStorage', async () => {
    const { result } = await mountLoaded();
    expect(result.current.viewMode).toBe('grid');

    act(() => { result.current.toggleViewMode(); });

    expect(result.current.viewMode).toBe('list');
    expect(localStorage.getItem('trek_dashboard_view')).toBe('list');

    act(() => { result.current.toggleViewMode(); });
    expect(localStorage.getItem('trek_dashboard_view')).toBe('grid');
  });

  it('FE-HOOK-DASH-023: the hero bundle follows the spotlight trip', async () => {
    server.use(http.get('/api/trips/:id/bundle', () =>
      HttpResponse.json({ members: [{ id: 1, username: 'maurice' }], places: [] })));
    const { result } = await mountLoaded();

    await waitFor(() => expect(result.current.heroBundle?.members).toHaveLength(1));
  });

  it('FE-HOOK-DASH-024: a failing bundle leaves the hero without extras', async () => {
    server.use(http.get('/api/trips/:id/bundle', () => HttpResponse.json({ error: 'nope' }, { status: 500 })));
    const { result } = await mountLoaded();

    await waitFor(() => expect(result.current.heroBundle).toBeNull());
  });

  it('loads and refreshes the mobile dashboard without requesting a hero bundle', async () => {
    const bundle = vi.spyOn(tripsApi, 'bundle');
    try {
      const { result } = await mountLoaded('/dashboard', { loadHeroBundle: false });
      await waitFor(() => expect(result.current.stats?.totalTrips).toBe(2));
      await waitFor(() => expect(result.current.upcoming).toHaveLength(1));
      expect(result.current.spotlight?.id).toBe(TOKYO.id);
      expect(result.current.heroBundle).toBeNull();
      tripsHandler([PARIS], [ROME]);
      await act(async () => { await result.current.refreshQuietly(); });
      expect(result.current.spotlight?.id).toBe(PARIS.id);
      expect(bundle).not.toHaveBeenCalled();
    } finally { bundle.mockRestore(); }
  });

  it('clears disabled hero data and ignores a reply from before the option was disabled', async () => {
    let release!: (value: HeroBundle) => void;
    const held = new Promise<HeroBundle>(resolve => { release = resolve; });
    const stale = { members: [{ id: 1, username: 'Earlier reader' }], places: [] };
    const fresh = { members: [{ id: 2, username: 'Current reader' }], places: [] };
    const bundle = vi.spyOn(tripsApi, 'bundle').mockReturnValueOnce(held).mockResolvedValue(fresh);
    try {
      const view = renderHook(({ loadHeroBundle }) => useDashboard({ loadHeroBundle }), {
        wrapper, initialProps: { loadHeroBundle: true },
      });
      await waitFor(() => expect(bundle).toHaveBeenCalledTimes(1));
      view.rerender({ loadHeroBundle: false });
      await act(async () => { release(stale); await held; });
      expect(view.result.current.heroBundle).toBeNull();
      view.rerender({ loadHeroBundle: true });
      await waitFor(() => expect(view.result.current.heroBundle).toEqual(fresh));
      view.rerender({ loadHeroBundle: false });
      expect(view.result.current.heroBundle).toBeNull();
      expect(bundle).toHaveBeenCalledTimes(2);
    } finally { bundle.mockRestore(); }
  });

  it('keeps the new spotlight bundle when the previous trip replies later', async () => {
    let release!: (value: HeroBundle) => void;
    const held = new Promise<HeroBundle>(resolve => { release = resolve; });
    const fresh = { members: [{ id: 2, username: 'Paris reader' }], places: [] };
    const bundle = vi.spyOn(tripsApi, 'bundle').mockReturnValueOnce(held).mockResolvedValue(fresh);
    try {
      const { result } = await mountLoaded();
      await waitFor(() => expect(bundle).toHaveBeenCalledWith(TOKYO.id));
      tripsHandler([PARIS], [ROME]);
      await act(async () => { await result.current.refreshQuietly(); });
      await waitFor(() => expect(result.current.heroBundle).toEqual(fresh));
      expect(bundle).toHaveBeenLastCalledWith(PARIS.id);
      await act(async () => {
        release({ members: [{ id: 1, username: 'Tokyo reader' }], places: [] });
        await held;
      });
      expect(result.current.heroBundle).toEqual(fresh);
    } finally { bundle.mockRestore(); }
  });

  it.each(['account', 'session'] as const)('does not publish a hero reply after %s retirement', async retirement => {
    let release!: (value: HeroBundle) => void;
    const held = new Promise<HeroBundle>(resolve => { release = resolve; });
    const bundle = vi.spyOn(tripsApi, 'bundle').mockReturnValue(held);
    try {
      const { result } = await mountLoaded();
      await waitFor(() => expect(bundle).toHaveBeenCalledTimes(1));
      act(() => {
        if (retirement === 'account') useAuthStore.setState({ user: buildUser({ id: 2 }) });
        else invalidateOfflineSession();
      });
      await act(async () => {
        release({ members: [{ id: 1, username: 'Retired reader' }], places: [] });
        await held;
      });
      expect(result.current.heroBundle).toBeNull();
    } finally { bundle.mockRestore(); }
  });

  it('FE-HOOK-DASH-025: an account without trips has no spotlight at all', async () => {
    tripsHandler([]);
    const { result } = await mountLoaded();

    expect(result.current.spotlight).toBeNull();
    expect(result.current.heroBundle).toBeNull();
  });

  it('FE-HOOK-DASH-026: a new cover reaches the active and the archived list', async () => {
    const { result } = await mountLoaded();

    act(() => result.current.applyCoverUpdate(101, '/uploads/covers/new-paris.jpg'));
    act(() => result.current.applyCoverUpdate(103, '/uploads/covers/new-rome.jpg'));

    act(() => result.current.setTripFilter('completed'));
    expect(result.current.gridTrips[0].cover_image).toBe('/uploads/covers/new-paris.jpg');

    act(() => result.current.setTripFilter('archive'));
    expect(result.current.gridTrips[0].cover_image).toBe('/uploads/covers/new-rome.jpg');
  });
  it('FE-HOOK-DASH-027: creating, copying or redating a trip refreshes the stats and upcoming bookings (#2604)', async () => {
    let statsCalls = 0;
    let upcomingCalls = 0;
    server.use(
      http.get('/api/auth/travel-stats', () => { statsCalls += 1; return HttpResponse.json({ totalTrips: 1 + statsCalls, totalDays: 10 * statsCalls }); }),
      http.get('/api/reservations/upcoming', () => {
        upcomingCalls += 1;
        return HttpResponse.json({ reservations: [{ id: 5, trip_id: 101, title: 'Louvre', type: 'ticket', reservation_time: upcomingCalls > 1 ? '2026-07-03T10:00' : '2026-07-01T10:00' }] });
      }),
      http.post('/api/trips', () => HttpResponse.json({ trip: buildTrip({ id: 200, title: 'Iceland' }) })),
      http.post('/api/trips/:id/copy', () => HttpResponse.json({ trip: { ...PARIS, id: 300, title: 'Paris (copy)' } })),
      http.put('/api/trips/:id', () => HttpResponse.json({ trip: { ...PARIS, start_date: '2026-07-03', end_date: '2026-07-12' } })),
    );
    const { result } = await mountLoaded();
    await waitFor(() => expect(result.current.stats?.totalTrips).toBe(2));

    await act(async () => { await result.current.handleCreate({ title: 'Iceland' }); });
    await waitFor(() => expect(result.current.stats?.totalTrips).toBe(3));

    act(() => { result.current.setCopyTrip(PARIS); });
    await act(async () => { await result.current.confirmCopy(); });
    await waitFor(() => expect(result.current.stats?.totalTrips).toBe(4));

    act(() => { result.current.setEditingTrip(PARIS); });
    await act(async () => { await result.current.handleUpdate({ title: 'Paris Adventure', start_date: '2026-07-03', end_date: '2026-07-12' }); });
    await waitFor(() => expect(result.current.stats?.totalTrips).toBe(5));
    expect(result.current.upcoming[0].reservation_time).toBe('2026-07-03T10:00');
    expect(upcomingCalls).toBe(4);
  });

  it('FE-HOOK-DASH-028: deleting, archiving and restoring a trip refresh the stats too (#2604)', async () => {
    let statsCalls = 0;
    server.use(
      http.get('/api/auth/travel-stats', () => { statsCalls += 1; return HttpResponse.json({ totalTrips: statsCalls }); }),
      http.delete('/api/trips/:id', () => HttpResponse.json({ success: true })),
      http.put('/api/trips/:id', () => HttpResponse.json({ trip: { ...PARIS, is_archived: 1 } })),
    );
    const { result } = await mountLoaded();
    await waitFor(() => expect(statsCalls).toBe(1));

    act(() => { result.current.setDeleteTrip(TOKYO); });
    await act(async () => { await result.current.confirmDelete(); });
    await waitFor(() => expect(statsCalls).toBe(2));

    await act(async () => { await result.current.handleArchive(101); });
    await waitFor(() => expect(statsCalls).toBe(3));

    await act(async () => { await result.current.handleUnarchive(101); });
    await waitFor(() => expect(statsCalls).toBe(4));
  });

  it('FE-HOOK-DASH-029: a failed mutation does not refetch the side data', async () => {
    let statsCalls = 0;
    server.use(
      http.get('/api/auth/travel-stats', () => { statsCalls += 1; return HttpResponse.json({ totalTrips: statsCalls }); }),
      http.post('/api/trips/:id/copy', () => HttpResponse.json({}, { status: 500 })),
    );
    const { result } = await mountLoaded();
    await waitFor(() => expect(statsCalls).toBe(1));

    act(() => { result.current.setCopyTrip(PARIS); });
    await act(async () => { await result.current.confirmCopy(); });

    expect(statsCalls).toBe(1);
  });
});

describe('useDashboard: trips changed elsewhere', () => {
  it.each(['success', 'failure'] as const)(
    'keeps the post-proposal list when an older initial load finishes with %s', async outcome => {
      type List = Awaited<ReturnType<typeof tripRepo.list>>;
      let finish!: (value: List) => void;
      let fail!: (error: Error) => void;
      const old = new Promise<List>((resolve, reject) => { finish = resolve; fail = reject; });
      const proposal = buildTrip({ id: 104, title: 'Confirmed Family proposal', start_date: null, end_date: null });
      const list = vi.spyOn(tripRepo, 'list').mockReturnValueOnce(old)
        .mockResolvedValue({ trips: [PARIS, TOKYO, proposal], archivedTrips: [ROME] });
      const view = renderHook(() => useDashboard(), { wrapper });
      try {
        await waitFor(() => expect(list).toHaveBeenCalledOnce());
        await act(async () => { globalThis.dispatchEvent(new CustomEvent('family:trips-changed')); });
        await waitFor(() => expect(view.result.current.gridTrips.some(trip => trip.id === proposal.id)).toBe(true));
        await act(async () => {
          if (outcome === 'success') finish({ trips: [PARIS, TOKYO], archivedTrips: [ROME] });
          else fail(new Error('Pre-proposal Family list retired'));
        });
        expect(view.result.current.gridTrips.some(trip => trip.id === proposal.id)).toBe(true);
        expect(view.result.current.loadError).toBe(false);
        expect(view.result.current.isLoading).toBe(false);
        expect(toastCalls).not.toContainEqual(['Failed to load trips', 'error']);
      } finally {
        view.unmount();
        list.mockRestore();
      }
    }
  );

  it('shows a submitted Family proposal without reloading the dashboard', async () => {
    const view = await mountLoaded();
    const proposal = buildTrip({ id: 104, title: 'Mexico City Weekend', start_date: '2028-08-01', end_date: '2028-08-05' });
    server.use(http.get('/api/trips', ({ request }) => HttpResponse.json({
      trips: new URL(request.url).searchParams.has('archived') ? [ROME] : [PARIS, TOKYO, proposal],
    })));
    act(() => window.dispatchEvent(new CustomEvent('family:trips-changed')));
    await waitFor(() => expect(
      [view.result.current.spotlight, ...view.result.current.gridTrips].some((trip) => trip?.id === proposal.id)
    ).toBe(true));
    expect(view.result.current.isLoading).toBe(false);
  });

  it('FE-BCAST-018: trips:changed reads the list again quietly, once per burst', async () => {
    vi.mocked(addListener).mockClear();
    const view = await mountLoaded();
    const COPY = buildTrip({ id: 104, title: 'Paris Adventure (copy)', start_date: '2028-08-01', end_date: '2028-08-05' });
    let listCalls = 0;
    server.use(
      http.get('/api/trips', ({ request }) => {
        const url = new URL(request.url);
        if (!url.searchParams.get('archived')) listCalls++;
        return HttpResponse.json({ trips: url.searchParams.get('archived') ? [ROME] : [PARIS, TOKYO, COPY] });
      }),
    );
    act(() => {
      for (const [listener] of vi.mocked(addListener).mock.calls) {
        listener({ type: 'trips:changed' });
        listener({ type: 'trips:changed' });
      }
    });
    const shown = () => [view.result.current.spotlight, ...view.result.current.gridTrips].map((t) => t?.id);
    expect(shown()).not.toContain(104);
    await waitFor(() => expect(shown()).toContain(104));
    expect(listCalls).toBe(1);
    expect(view.result.current.isLoading).toBe(false);
    expect(toastCalls).toEqual([]);
  });
});

describe('useDashboard: recovery ownership', () => {
  it('waits for the original account refresh before starting the trip read', async () => {
    const view = await mountLoaded();
    const owner = useAuthStore.getState().user;
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    let authStarted = false, reads = 0;
    server.use(
      http.get('/api/auth/me', async () => {
        authStarted = true;
        await held;
        return HttpResponse.json({ user: owner });
      }),
      http.get('/api/trips', ({ request }) => {
        const archived = new URL(request.url).searchParams.has('archived');
        if (!archived) reads++;
        return HttpResponse.json({ trips: archived ? [ROME] : [PARIS, TOKYO] });
      }),
    );
    let retry!: Promise<void>;
    act(() => { retry = view.result.current.retryLoad(); });
    await waitFor(() => expect(authStarted).toBe(true));
    expect(reads).toBe(0);
    await act(async () => { release(); await retry; });
    expect(reads).toBe(1);
    expect(view.result.current.loadError).toBe(false);
  });

  it.each(['unmount', 'account', 'session'] as const)('does not start a recovered read after %s retirement', async retirement => {
    const view = await mountLoaded();
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    const loadUser = vi.fn(() => held);
    act(() => { useAuthStore.setState({ loadUser }); });
    const list = vi.spyOn(tripRepo, 'list');
    try {
      let retry!: Promise<void>;
      act(() => { retry = view.result.current.retryLoad(); });
      expect(loadUser).toHaveBeenCalledWith({ silent: true });
      if (retirement === 'unmount') view.unmount();
      else if (retirement === 'account') act(() => { useAuthStore.setState({ user: buildUser({ id: 2 }) }); });
      else act(() => { invalidateOfflineSession(); });
      await act(async () => { release(); await retry; });
      expect(list).not.toHaveBeenCalled();
    } finally { list.mockRestore(); }
  });

  it('only starts the newest retry when auth replies arrive out of order', async () => {
    const view = await mountLoaded();
    let first!: () => void, second!: () => void;
    const one = new Promise<void>(resolve => { first = resolve; });
    const two = new Promise<void>(resolve => { second = resolve; });
    const loadUser = vi.fn().mockReturnValueOnce(one).mockReturnValueOnce(two);
    act(() => { useAuthStore.setState({ loadUser }); });
    const list = vi.spyOn(tripRepo, 'list');
    try {
      let earlier!: Promise<void>, later!: Promise<void>;
      act(() => { earlier = view.result.current.retryLoad(); later = view.result.current.retryLoad(); });
      await act(async () => { second(); await later; });
      expect(list).toHaveBeenCalledTimes(1);
      await act(async () => { first(); await earlier; });
      expect(list).toHaveBeenCalledTimes(1);
    } finally { list.mockRestore(); }
  });
});

it('the qualified retained dialog owns copying and never falls back to the predecessor writer',async()=>{
 const family=vi.spyOn(familyRuntime,'isFamilyFrontendActive').mockReturnValue(true),qualified=vi.spyOn(fxQualification,'expenseFxRecoveryQualificationEnabled').mockReturnValue(true),copy=vi.spyOn(tripsApi,'copy');
 try{tripsHandler([PARIS]);const{result}=await mountLoaded();act(()=>result.current.setCopyTrip(PARIS));expect(result.current.retainedCopy).toBe(true);await act(async()=>{await result.current.confirmCopy();});expect(copy).not.toHaveBeenCalled();expect(result.current.copyTrip?.id).toBe(PARIS.id);}
 finally{copy.mockRestore();qualified.mockRestore();family.mockRestore();}
});

it('qualified lifecycle actions open the retained control without invoking predecessor writers',async()=>{
 const mode=vi.spyOn(familyRuntime,'isFamilyFrontendActive').mockReturnValue(true),qualified=vi.spyOn(lifecycleQualification,'tripLifecycleControlsSelected').mockReturnValue(true),update=vi.spyOn(tripRepo,'update'),remove=vi.spyOn(tripsApi,'delete');
 try{tripsHandler([PARIS],[ROME]);const{result}=await mountLoaded();await act(async()=>{await result.current.handleArchive(PARIS.id);});expect(result.current.lifecycleTrip).toEqual({trip:PARIS,action:'archive'});await act(async()=>{await result.current.handleUnarchive(ROME.id);});expect(result.current.lifecycleTrip).toEqual({trip:ROME,action:'unarchive'});act(()=>result.current.setDeleteTrip(PARIS));await act(async()=>{await result.current.confirmDelete();});expect(result.current.lifecycleTrip).toEqual({trip:PARIS,action:'trash'});expect(result.current.deleteTrip).toBeNull();expect(update).not.toHaveBeenCalled();expect(remove).not.toHaveBeenCalled();}
 finally{mode.mockRestore();qualified.mockRestore();update.mockRestore();remove.mockRestore();}
});

it('selected V3 stays in the retained route when older qualification is closed; neither dashboard can use the predecessor writer', async () => {
 const family=vi.spyOn(familyRuntime,'isFamilyFrontendActive').mockReturnValue(true),
   selected=vi.spyOn(guestQualification,'guestCopySelected').mockReturnValue(true),
   fx=vi.spyOn(fxQualification,'expenseFxRecoveryQualificationEnabled').mockReturnValue(false),
   copy=vi.spyOn(tripsApi,'copy');
 try {
  tripsHandler([PARIS]);const{result}=await mountLoaded();
  act(()=>result.current.setCopyTrip(PARIS));expect(result.current.retainedCopy).toBe(true);
  await act(async()=>{await result.current.confirmCopy();});
  expect(copy).not.toHaveBeenCalled();expect(result.current.copyTrip?.id).toBe(PARIS.id);
 } finally {copy.mockRestore();fx.mockRestore();selected.mockRestore();family.mockRestore();}
});

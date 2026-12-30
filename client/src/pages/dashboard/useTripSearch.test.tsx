import { act, cleanup, renderHook } from '@testing-library/react';
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetOfflineTestDatabase } from '../../../tests/helpers/offlineDb';
import { tripsApi } from '../../api/client';
import { invalidateOfflineSession } from '../../db/offlineDb';
import { notifyFamilyActorChange } from '../../integrations/family/actorEvents';
import { setAuthed } from '../../sync/authGate';
import { setForcedOffline } from '../../sync/networkMode';
import type { DashboardTrip } from './dashboardModel';
import { useTripSearch } from './useTripSearch';
vi.mock('../../api/client', () => ({ tripsApi: { search: vi.fn() } }));
const active = [{ id: 1, title: 'Japan', start_date: null, end_date: null }] as DashboardTrip[];
const archived = [{ id: 2, title: 'Old trip', start_date: null, end_date: null }] as DashboardTrip[];
const hit = (id = 2) => ({ matches: [{ trip_id: id, places: ['Café'] }] });
const tick = async () => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(251);
  });
};
beforeEach(async () => {
  await resetOfflineTestDatabase();
  setAuthed(true);
  setForcedOffline(false);
  vi.useFakeTimers();
  vi.mocked(tripsApi.search).mockReset().mockResolvedValue(hit());
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setForcedOffline(false);
});
it('finds archived place hits and clears them immediately for a new query before debounce', async () => {
  const { result } = renderHook(() => useTripSearch(active, archived));
  act(() => result.current.setQuery('Café'));
  await tick();
  expect(result.current.results.map((t) => t.id)).toEqual([2]);
  act(() => result.current.setQuery('New query'));
  expect(result.current.results).toEqual([]);
  expect(result.current.placeHits.size).toBe(0);
});
it('cancels an earlier request and rejects an out-of-order response', async () => {
  let first!: (v: ReturnType<typeof hit>) => void;
  vi.mocked(tripsApi.search).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        first = resolve;
      })
  );
  const { result } = renderHook(() => useTripSearch(active, archived));
  act(() => result.current.setQuery('first'));
  await tick();
  const signal = vi.mocked(tripsApi.search).mock.calls[0][1];
  if (!signal) throw Error('Search cancellation signal required');
  act(() => result.current.setQuery('second'));
  expect(signal.aborted).toBe(true);
  await tick();
  await act(async () => first(hit(1)));
  expect(result.current.results.map((t) => t.id)).toEqual([2]);
});
it.each(['private-session', 'actor', 'offline'])('retires already accepted hits on %s invalidation', async (kind) => {
  const { result } = renderHook(() => useTripSearch(active, archived));
  act(() => result.current.setQuery('Café'));
  await tick();
  expect(result.current.placeHits.size).toBe(1);
  act(() => {
    if (kind === 'private-session') invalidateOfflineSession();
    if (kind === 'actor') notifyFamilyActorChange();
    if (kind === 'offline') setForcedOffline(true);
  });
  expect(result.current.placeHits.size).toBe(0);
});
it('refreshes a missing matching Trip once, then searches the refreshed complete list', async () => {
  vi.mocked(tripsApi.search).mockResolvedValue(hit(3));
  const refresh = vi.fn(async () => {});
  const { result, rerender } = renderHook(({ list }) => useTripSearch(list, archived, 'en', refresh), {
    initialProps: { list: active },
  });
  act(() => result.current.setQuery('Café'));
  await tick();
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(result.current.placeHits.size).toBe(0);
  rerender({ list: [...active] });
  await tick();
  expect(refresh).toHaveBeenCalledTimes(1);
  rerender({ list: [...active, { ...active[0], id: 3 }] });
  await tick();
  expect(result.current.results.map((t) => t.id)).toEqual([3]);
});
it('keeps own-text results after refusal and reports unavailable rather than successful empty search', async () => {
  vi.mocked(tripsApi.search).mockRejectedValue(Error('Current access refused'));
  const { result } = renderHook(() => useTripSearch(active, archived));
  act(() => result.current.setQuery('Japan'));
  await tick();
  expect(result.current.results.map((t) => t.id)).toEqual([1]);
  expect(result.current.placeSearchStatus).toBe('unavailable');
});
it('does not request remote data for offline, short or oversized queries', async () => {
  const { result } = renderHook(() => useTripSearch(active, archived));
  for (const q of ['x', 'x'.repeat(201)]) {
    act(() => result.current.setQuery(q));
    await tick();
  }
  act(() => {
    setForcedOffline(true);
    result.current.setQuery('Café');
  });
  await tick();
  expect(tripsApi.search).not.toHaveBeenCalled();
});

import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { buildTrip } from '../../../tests/helpers/factories';
import { familyImportFixture, importOwner } from '../../../tests/helpers/familyImport';
import { apiClient } from '../../api/client';
import { offlineDb } from '../../db/offlineDb';
import { sortTrips } from '../../pages/dashboard/dashboardModel';
import { tripRepo } from '../../repo/tripRepo';
import { _resetNetworkMode, setForcedOffline } from '../../sync/networkMode';
import { heroTrip } from '../../utils/heroTrip';
import { localIsoDate } from '../../utils/localDate';
import { createFamilyApplicationHandler } from './applicationHandler';
import { createFamilyAxiosAdapter } from './transport';
import { FamilyApiError } from './errors';
const originalAdapter = apiClient.defaults.adapter;
const uuid = (n: number) => `bc327000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let f: Awaited<ReturnType<typeof familyImportFixture>>;
let rows: Awaited<ReturnType<typeof f.repo.listTrips>>['trips'];
let list: MockInstance<typeof f.repo.listTrips>;
let handle: ReturnType<typeof createFamilyApplicationHandler>;
function row(n: number, start_date: string | null, end_date: string | null, archived = false) {
  return f.repo
    .knownViews()!
    .trip({
      id: uuid(n),
      family_id: importOwner.family_id,
      title: `Trip ${n}`,
      description: null,
      start_date,
      end_date,
      cover_image: null,
      is_archived: archived ? 1 : 0,
      currency: 'USD',
      reminder_days: 3,
      status: 'planning',
    });
}
const request = (signal?: AbortSignal) =>
  handle({ method: 'GET', pathname: '/trips/active', query: new URLSearchParams(), body: undefined, signal });
async function savedRead() {
  await offlineDb.trips.bulkPut(rows.map((t) => ({ ...buildTrip({ id: t.id }), ...t })));
  setForcedOffline(true);
  try {
    return await tripRepo.active();
  } finally {
    setForcedOffline(false);
  }
}
beforeEach(async () => {
  _resetNetworkMode();
  Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 7, 25, 12));
  f = await familyImportFixture();
  await f.repo.session();
  await f.repo.views();
  rows = [];
  list = vi.spyOn(f.repo, 'listTrips').mockImplementation(async () => ({ trips: rows }));
  handle = createFamilyApplicationHandler(f.repo);
  apiClient.defaults.adapter = createFamilyAxiosAdapter(handle);
});
afterEach(async () => {
  apiClient.defaults.adapter = originalAdapter;
  await f?.close();
  vi.restoreAllMocks();
  vi.useRealTimers();
  _resetNetworkMode();
});
describe('Family active route, dashboard ordering and source-scoped Dexie fallback', () => {
  it.each([
    {
      name: 'overlapping running trips',
      dates: [
        ['2026-08-20', '2026-08-28'],
        ['2026-08-10', '2026-08-30'],
      ],
      expected: 2,
    },
    {
      name: 'upcoming trips',
      dates: [
        ['2026-09-20', '2026-09-21'],
        ['2026-08-27', '2026-08-28'],
      ],
      expected: 2,
    },
    {
      name: 'past plus undated',
      dates: [
        ['2026-08-01', '2026-08-02'],
        ['2026-08-20', '2026-08-21'],
        [null, null],
      ],
      expected: 2,
    },
    {
      name: 'equal dates',
      dates: [
        ['2026-08-25', '2026-08-28'],
        ['2026-08-25', '2026-08-28'],
      ],
      expected: 1,
    },
    {
      name: 'undated proposals',
      dates: [
        [null, null],
        [null, null],
      ],
      expected: 1,
    },
  ])('$name choose the same Trip despite reversed query/cache order', async ({ dates, expected }) => {
    rows = dates.map(([a, b], i) => row(i + 1, a, b)).reverse();
    const original = structuredClone(rows),
      active = await tripRepo.active();
    const sorted = sortTrips(rows as never[]);
    expect(active.trip?.id).toBe(f.repo.knownViews()!.ids.register('trip', uuid(expected)));
    expect(active.trip?.id).toBe(sorted[0]?.id);
    expect((await savedRead()).trip?.id).toBe(active.trip?.id);
    expect(rows).toEqual(original);
    expect(list).toHaveBeenCalledWith(false);
    const featured = heroTrip(sorted, localIsoDate());
    if (featured) expect(active.trip?.id).toBe(featured.id);
  });
  it.each([0, 23])('uses the local date at %i:30, including UTC rollover offsets', async (hour) => {
    vi.setSystemTime(new Date(2026, 7, 25, hour, 30));
    expect(localIsoDate()).toBe('2026-08-25');
    if (
      (process.env.TZ === 'Pacific/Kiritimati' && hour === 0) ||
      (process.env.TZ === 'America/Los_Angeles' && hour === 23)
    )
      expect(new Date().toISOString().slice(0, 10)).not.toBe(localIsoDate());
    rows = [row(1, '2026-08-24', '2026-08-24'), row(2, '2026-08-25', '2026-08-25'), row(3, '2026-08-26', '2026-08-26')];
    const current = await tripRepo.active();
    expect(current.trip?.id).toBe(rows[1].id);
    expect(current.trip?.id).toBe(sortTrips(rows as never[])[0].id);
    expect((await savedRead()).trip?.id).toBe(rows[1].id);
  });
  it('skips an archived running trip and returns null for an empty active list', async () => {
    rows = [row(1, '2026-08-25', '2026-08-25', true)];
    expect((await tripRepo.active()).trip).toBeNull();
    expect((await savedRead()).trip).toBeNull();
    rows = [];
    expect((await tripRepo.active()).trip).toBeNull();
  });
  it('chooses against local today after a read crosses midnight', async () => {
    vi.setSystemTime(new Date(2026, 7, 24, 23, 59));
    rows = [row(1, '2026-08-24', '2026-08-24'), row(2, '2026-08-25', '2026-08-25')];
    list.mockImplementationOnce(async () => {
      vi.setSystemTime(new Date(2026, 7, 25, 0, 1));
      return { trips: rows };
    });
    expect((await tripRepo.active()).trip?.id).toBe(rows[1].id);
  });
  it.each(['before', 'during'])('an aborted request %s the read returns no selection', async (when) => {
    const controller = new AbortController();
    if (when === 'before') controller.abort();
    else
      list.mockImplementationOnce(async () => {
        controller.abort();
        return { trips: [row(1, null, null)] };
      });
    await expect(request(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(list).toHaveBeenCalledTimes(when === 'before' ? 0 : 1);
  });
  it('refuses a late result from a replaced Family/source instead of using its cache', async () => {
    rows = [row(1, null, null)];
    list.mockImplementationOnce(async () => {
      await f.switchTo({ ...importOwner, family_id: uuid(999) });
      return { trips: rows };
    });
    await expect(tripRepo.active()).rejects.toMatchObject({ name: 'ReadSessionChanged' });
  });
  it('a current access refusal never falls back to a cached selection', async () => {
    const cached = row(1, null, null);
    await offlineDb.trips.put({ ...buildTrip({ id: cached.id }), ...cached });
    list.mockRejectedValueOnce(new FamilyApiError(403, 'trip_scope_unavailable', 'Current access refused'));
    await expect(tripRepo.active()).rejects.toMatchObject({ response: { status: 403 } });
  });
  it('saved selection leaves original pending work and trip dates untouched', async () => {
    rows = [row(1, null, null), row(2, '2026-08-24', '2026-08-25')];
    const original = {
      id: 'ranking-original',
      tripId: rows[1].id,
      method: 'POST',
      url: `/trips/${rows[1].id}/family/tasks/commands`,
      body: { original: 'Retained unchanged' },
      retentionPolicy: 'family-original-v1',
      status: 'pending',
      attempts: 0,
      createdAt: 1,
      lastError: null,
      schemaVersion: 1,
    } as const;
    await offlineDb.mutationQueue.put(original);
    const snapshot = await offlineDb.mutationQueue.toArray();
    expect((await savedRead()).trip?.id).toBe(rows[1].id);
    expect(await offlineDb.mutationQueue.toArray()).toEqual(snapshot);
    expect((await offlineDb.trips.get(rows[0].id))?.start_date).toBeNull();
    expect(list).not.toHaveBeenCalled();
  });
});

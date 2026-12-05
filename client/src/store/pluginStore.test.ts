import { pluginsApi } from '../api/client';
import { invalidateOfflineSession } from '../db/offlineDb';
// FE-STORE-PLUGIN-001 to 009
import { http, HttpResponse } from 'msw';
import { server } from '../../tests/helpers/msw/server';
import { clearAllPluginSessions, readPoiCategories, usePluginStore } from './pluginStore';

const initial = usePluginStore.getState();

beforeEach(() => {
  usePluginStore.setState(initial, true);
  sessionStorage.clear();
});

describe('pluginStore', () => {
  it('FE-STORE-PLUGIN-001: loads active plugins and splits pages/widgets', async () => {
    server.use(
      http.get('/api/plugins', () =>
        HttpResponse.json({
          plugins: [
            { id: 'flights', name: 'Flights', type: 'widget', icon: 'Plane' },
            { id: 'report', name: 'Report', type: 'page', icon: 'FileText' },
            { id: 'diary', name: 'Diary', type: 'trip-page', icon: 'Book' },
          ],
        })
      )
    );

    await usePluginStore.getState().loadPlugins();

    const s = usePluginStore.getState();
    expect(s.loaded).toBe(true);
    expect(s.plugins).toHaveLength(3);
    expect(s.pages().map((p) => p.id)).toEqual(['report']);
    expect(s.widgets().map((p) => p.id)).toEqual(['flights']);
    expect(s.tripPages().map((p) => p.id)).toEqual(['diary']);
    expect(s.getById('flights')?.name).toBe('Flights');
    expect(s.getById('nope')).toBeUndefined();
  });

  it('FE-STORE-PLUGIN-002: a failed fetch still marks the store loaded (no crash)', async () => {
    sessionStorage.setItem('trek:plugin-session:7:active:plugin:filters', '["flight"]');
    server.use(http.get('/api/plugins', () => HttpResponse.error()));
    await usePluginStore.getState().loadPlugins();
    expect(usePluginStore.getState().loaded).toBe(true);
    expect(usePluginStore.getState().plugins).toEqual([]);
    expect(sessionStorage.getItem('trek:plugin-session:7:active:plugin:filters')).toBe('["flight"]');
  });

  it('FE-STORE-PLUGIN-003: tolerates a missing plugins array', async () => {
    server.use(http.get('/api/plugins', () => HttpResponse.json({})));
    await usePluginStore.getState().loadPlugins();
    expect(usePluginStore.getState().plugins).toEqual([]);
  });

  it('FE-STORE-PLUGIN-004: clears session state for disabled plugins after a successful refresh', async () => {
    sessionStorage.setItem('trek:plugin-session:7:active:plugin:filters', '["flight"]');
    sessionStorage.setItem('trek:plugin-session:7:disabled:plugin:filters', '["hotel"]');
    sessionStorage.setItem('trek:plugin-session:7:disabled:trip:42:view', '"table"');
    sessionStorage.setItem('trek_session', 'app-session');

    server.use(
      http.get('/api/plugins', () =>
        HttpResponse.json({
          plugins: [{ id: 'active', name: 'Active', type: 'widget', icon: null }],
        })
      )
    );

    await usePluginStore.getState().loadPlugins();

    expect(sessionStorage.getItem('trek:plugin-session:7:active:plugin:filters')).toBe('["flight"]');
    expect(sessionStorage.getItem('trek:plugin-session:7:disabled:plugin:filters')).toBeNull();
    expect(sessionStorage.getItem('trek:plugin-session:7:disabled:trip:42:view')).toBeNull();
    expect(sessionStorage.getItem('trek_session')).toBe('app-session');
  });

  it('FE-STORE-PLUGIN-005: clearAllPluginSessions drops every user and scope, but nothing else', () => {
    sessionStorage.setItem('trek:plugin-session:7:active:plugin:filters', '["flight"]');
    sessionStorage.setItem('trek:plugin-session:9:active:trip:42:view', '"table"');
    sessionStorage.setItem('trek_session', 'app-session');

    clearAllPluginSessions();

    expect(sessionStorage.getItem('trek:plugin-session:7:active:plugin:filters')).toBeNull();
    expect(sessionStorage.getItem('trek:plugin-session:9:active:trip:42:view')).toBeNull();
    expect(sessionStorage.getItem('trek_session')).toBe('app-session');
  });

  it('FE-STORE-PLUGIN-006: a sessionStorage failure during the purge still keeps the loaded plugins', async () => {
    const key = vi.spyOn(Storage.prototype, 'key').mockImplementation(() => {
      throw new Error('storage disabled');
    });
    server.use(
      http.get('/api/plugins', () =>
        HttpResponse.json({ plugins: [{ id: 'active', name: 'Active', type: 'widget', icon: null }] })
      )
    );

    await usePluginStore.getState().loadPlugins();

    expect(usePluginStore.getState().plugins.map((p) => p.id)).toEqual(['active']);
    expect(usePluginStore.getState().loaded).toBe(true);
    key.mockRestore();
  });

  // Plugin POI categories (#1781) end up in the explore pill and their colour in
  // marker markup, so the store re-reads them against the shared schema.
  const trailheads = {
    id: 'trailheads',
    label: 'Trailheads',
    labels: { de: 'Wanderparkplätze' },
    icon: 'Signpost',
    color: '#2f855a',
  };

  it('FE-STORE-PLUGIN-007: carries the POI categories the feed sends and leaves the key off without them', async () => {
    server.use(
      http.get('/api/plugins', () =>
        HttpResponse.json({
          plugins: [
            { id: 'trail-finder', name: 'Trail finder', type: 'integration', icon: null, poiCategories: [trailheads] },
            { id: 'flights', name: 'Flights', type: 'widget', icon: 'Plane' },
          ],
        })
      )
    );

    await usePluginStore.getState().loadPlugins();

    const [trail, flights] = usePluginStore.getState().plugins;
    expect(trail.poiCategories).toEqual([trailheads]);
    expect(flights).not.toHaveProperty('poiCategories');
  });

  it('FE-STORE-PLUGIN-008: drops a malformed category instead of rendering it, and the key when none survive', async () => {
    server.use(
      http.get('/api/plugins', () =>
        HttpResponse.json({
          plugins: [
            {
              id: 'trail-finder',
              name: 'Trail finder',
              type: 'integration',
              icon: null,
              poiCategories: [
                { ...trailheads, id: 'bad-colour', color: 'red;background:url(https://x)' },
                { ...trailheads, id: 'bad-icon', icon: 'Skull' },
                trailheads,
                { ...trailheads, label: 'Duplicate id' },
                null,
              ],
            },
            { id: 'broken', name: 'Broken', type: 'integration', icon: null, poiCategories: [{ id: 'x' }] },
          ],
        })
      )
    );

    await usePluginStore.getState().loadPlugins();

    const [trail, broken] = usePluginStore.getState().plugins;
    expect(trail.poiCategories).toEqual([trailheads]);
    expect(broken).not.toHaveProperty('poiCategories');
  });

  it('FE-STORE-PLUGIN-009: readPoiCategories keeps the cap and refuses what cannot become a pill key', () => {
    const many = ['a1', 'a2', 'a3', 'a4', 'a5'].map((id) => ({ ...trailheads, id }));
    expect(readPoiCategories('trail-finder', many).map((c) => c.id)).toEqual(['a1', 'a2', 'a3', 'a4']);
    expect(readPoiCategories('trail-finder', 'not a list')).toEqual([]);
    // Nothing parses back out of `plugin:TF/trailheads`, so its chip could never be searched.
    expect(readPoiCategories('TF', [trailheads])).toEqual([]);
    expect(readPoiCategories(undefined as unknown as string, [trailheads])).toEqual([]);
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, no) => {
    resolve = ok;
    reject = no;
  });
  return { promise, resolve, reject };
}
const plugin = (id: string) => ({ id, name: id, type: 'widget' as const, icon: null });
it('sign-out clearing retires a delayed plugin feed before it can repopulate or purge a new session', async () => {
  const pending = deferred<{ plugins: ReturnType<typeof plugin>[] }>();
  vi.spyOn(pluginsApi, 'active').mockReturnValueOnce(pending.promise);
  const load = usePluginStore.getState().loadPlugins();
  clearAllPluginSessions();
  sessionStorage.setItem('trek:plugin-session:9:new:plugin:filters', 'keep');
  pending.resolve({ plugins: [plugin('old')] });
  await load;
  expect(usePluginStore.getState().plugins).toEqual([]);
  expect(usePluginStore.getState().loaded).toBe(false);
  expect(sessionStorage.getItem('trek:plugin-session:9:new:plugin:filters')).toBe('keep');
});
it('a private-session retirement clears an already loaded plugin and refuses a late replacement', async () => {
  usePluginStore.setState({ plugins: [plugin('old')], loaded: true });
  const pending = deferred<{ plugins: ReturnType<typeof plugin>[] }>();
  vi.spyOn(pluginsApi, 'active').mockReturnValueOnce(pending.promise);
  const load = usePluginStore.getState().loadPlugins();
  invalidateOfflineSession();
  expect(usePluginStore.getState().plugins).toEqual([]);
  pending.resolve({ plugins: [plugin('late')] });
  await load;
  expect(usePluginStore.getState().plugins).toEqual([]);
  expect(usePluginStore.getState().loaded).toBe(false);
});
it('a newer empty Family feed wins over an older delayed plugin response', async () => {
  const pending = deferred<{ plugins: ReturnType<typeof plugin>[] }>();
  vi.spyOn(pluginsApi, 'active').mockReturnValueOnce(pending.promise).mockResolvedValueOnce({ plugins: [] });
  const old = usePluginStore.getState().loadPlugins();
  await usePluginStore.getState().loadPlugins();
  sessionStorage.setItem('trek:plugin-session:9:new:plugin:filters', 'keep');
  pending.resolve({ plugins: [plugin('old')] });
  await old;
  expect(usePluginStore.getState().plugins).toEqual([]);
  expect(usePluginStore.getState().loaded).toBe(true);
  expect(sessionStorage.getItem('trek:plugin-session:9:new:plugin:filters')).toBe('keep');
});
it('a late failed request cannot mark a reset plugin feed loaded', async () => {
  const pending = deferred<{ plugins: ReturnType<typeof plugin>[] }>();
  vi.spyOn(pluginsApi, 'active').mockReturnValueOnce(pending.promise);
  const load = usePluginStore.getState().loadPlugins();
  clearAllPluginSessions();
  pending.reject(new Error('Old request failed'));
  await load;
  expect(usePluginStore.getState().loaded).toBe(false);
});

afterEach(() => vi.restoreAllMocks());

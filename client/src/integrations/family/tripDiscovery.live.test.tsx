import { listFamilyTrips } from '@family/backend/supabase/trips';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import 'fake-indexeddb/auto';
import { readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { familyImportFixture } from '../../../tests/helpers/familyImport';
import { apiClient, tripsApi } from '../../api/client';
import { invalidateOfflineSession } from '../../db/offlineDb';
import { useTripSearch } from '../../pages/dashboard/useTripSearch';
import { setForcedOffline } from '../../sync/networkMode';
import { createFamilyApplicationHandler } from './applicationHandler';
import { createFamilyAxiosAdapter } from './transport';
const provider = vi.hoisted(() => ({ source: '', client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => provider.client }));
vi.mock('@family/backend/supabase/env', () => ({ getSupabaseUrl: () => provider.source }));
const path = process.env.FAMILY_TRIP_DISCOVERY328_CONFIG;
it.skipIf(!path)(
  'real SDK/Auth/MFA/REST pages and actual dashboard search retain all 1001 Trips and fence changes',
  async () => {
    if (!path?.startsWith('/private/tmp/family-trip-discovery328-')) throw Error('Owned local configuration required');
    const c = JSON.parse(readFileSync(path, 'utf8'));
    expect(c.api).toBe('http://127.0.0.1:58071');
    const checks: string[] = [],
      calls: { path: string; offset: string | null; prefer: string | null }[] = [];
    const check = (name: string, value: unknown) => {
      expect(value).toBe(true);
      checks.push(name);
    };
    let afterSearch: (() => Promise<void>) | undefined;
    const remote: typeof fetch = async (input, opts: RequestInit = {}) => {
      const u = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
      expect(u.origin).toBe(c.api);
      expect(/^\/(rest|auth)\/v1\//.test(u.pathname)).toBe(true);
      const headers = new Headers(opts.headers),
        body = typeof opts.body === 'string' ? opts.body : undefined;
      const response = await new Promise<{ code: number; body: Buffer; headers: Record<string, string> }>(
        (resolve, reject) => {
          const q = request(
            u,
            {
              method: opts.method ?? 'GET',
              headers: {
                ...Object.fromEntries(headers.entries()),
                ...(body ? { 'content-length': String(Buffer.byteLength(body)) } : {}),
              },
            },
            (r) => {
              const parts: Buffer[] = [];
              r.on('data', (b) => parts.push(b));
              r.on('end', () =>
                resolve({
                  code: r.statusCode ?? 500,
                  body: Buffer.concat(parts),
                  headers: Object.fromEntries(
                    Object.entries(r.headers).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v]] : []))
                  ),
                })
              );
            }
          );
          q.on('error', reject);
          const cancel = () => q.destroy(new DOMException('Aborted', 'AbortError'));
          if (opts.signal?.aborted) {
            cancel();
            return;
          }
          opts.signal?.addEventListener('abort', cancel, { once: true });
          q.on('close', () => opts.signal?.removeEventListener('abort', cancel));
          q.on('error', reject);
          q.setTimeout(30000, () => q.destroy(Error('Owned HTTP deadline')));
          if (body) q.write(body);
          q.end();
        }
      );
      calls.push({ path: u.pathname, offset: u.searchParams.get('offset'), prefer: headers.get('prefer') });
      if (u.pathname.endsWith('/search_family_trip_places_v1') && response.code === 200 && afterSearch) {
        const complete = afterSearch;
        afterSearch = undefined;
        await complete();
      }
      return new Response(response.body.length ? new Uint8Array(response.body).buffer : null, {
        status: response.code,
        headers: response.headers,
      });
    };
    provider.source = c.api;
    provider.client = createClient(c.api, c.anon, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: remote },
    });
    expect((await provider.client.auth.setSession(c.owner_session)).error).toBeNull();
    vi.stubEnv('VITE_FAMILY_TRIP_SEARCH_QUALIFICATION', 'local-read-v1');
    const fixture = await familyImportFixture({
      format: 'family.native-owner.v1',
      source: c.api,
      native_user: 328801,
      user_id: c.user,
      person_id: c.person,
      family_id: c.family,
    });
    const adapter = apiClient.defaults.adapter;
    try {
      const all = await listFamilyTrips(c.family);
      check('real_counted_pages_return_all_1001_roots', all.trips.length + all.archivedTrips.length === 1001);
      check(
        'active_and_archived_partitions_are_disjoint',
        all.archivedTrips.length === 1 && new Set([...all.trips, ...all.archivedTrips].map((t) => t.id)).size === 1001
      );
      check(
        'counted_stable_pages_exceed_PostgREST1000',
        calls.filter((x) => x.path === '/rest/v1/trips' && x.prefer?.includes('count=exact')).length === 11
      );
      const repo = fixture.repo;
      const active = (await repo.listTrips(false)).trips,
        archived = (await repo.listTrips(true)).trips;
      apiClient.defaults.adapter = createFamilyAxiosAdapter(createFamilyApplicationHandler(repo));
      const response = await tripsApi.search('Bulk complete');
      check('actual_Application_route_returns_all_matching_Trips', response.matches.length === 1001);
      const ids = new Set([...active, ...archived].map((t) => t.id));
      check(
        'every_search_Trip_is_present_in_complete_dashboard_list',
        response.matches.every((m) => ids.has(m.trip_id))
      );
      const screen = renderHook(() => useTripSearch(active, archived, 'en'));
      act(() => screen.result.current.setQuery('Bulk complete'));
      await waitFor(() => expect(screen.result.current.placeSearchStatus).toBe('ready'), { timeout: 30000 });
      check(
        'actual_dashboard_hook_shows_all_1001_including_archive',
        screen.result.current.results.length === 1001 && screen.result.current.results.some((t) => t.is_archived)
      );
      act(() => screen.result.current.setQuery('Retained city'));
      check('query_change_immediately_retires_accepted_matches', screen.result.current.placeHits.size === 0);
      await waitFor(() => expect(screen.result.current.placeSearchStatus).toBe('ready'), { timeout: 30000 });
      check(
        'retained_archived_city_matches_actual_archived_Trip',
        screen.result.current.results.length === 1 && screen.result.current.results[0].is_archived === 1
      );
      act(() => setForcedOffline(true));
      check('offline_event_retires_current_place_matches', screen.result.current.placeHits.size === 0);
      act(() => setForcedOffline(false));
      await waitFor(() => expect(screen.result.current.placeSearchStatus).toBe('ready'), { timeout: 30000 });
      act(() => invalidateOfflineSession());
      check('private_session_end_retires_current_place_matches', screen.result.current.placeHits.size === 0);
      screen.unmount();
      for (const kind of ['source', 'client', 'actor', 'abort'] as const) {
        const original = provider.client,
          source = provider.source,
          controller = new AbortController();
        afterSearch = async () => {
          if (kind === 'source') provider.source = 'http://127.0.0.1:58072';
          if (kind === 'client')
            provider.client = createClient(c.api, c.anon, {
              auth: { persistSession: false },
              global: { fetch: remote },
            });
          if (kind === 'actor') repo.clear();
          if (kind === 'abort') controller.abort();
        };
        await expect(tripsApi.search('Bulk complete', controller.signal)).rejects.toThrow();
        provider.client = original;
        provider.source = source;
        check('real_response_discarded_after_' + kind, true);
      }
      vi.stubEnv('VITE_FAMILY_TRIP_SEARCH_QUALIFICATION', '');
      const previous = calls.length;
      await expect(tripsApi.search('Bulk complete')).rejects.toThrow();
      check('unqualified_profile_refuses_before_private_RPC', calls.length === previous);
      writeFileSync(
        c.proof,
        JSON.stringify(
          {
            format: 'family.trip-discovery328-sdk.v1',
            complete: true,
            checks,
            http_calls: calls.length,
            trip_list_count: 1001,
            hosted_calls: false,
            exact_compiled_website_qualified: false,
          },
          null,
          2
        )
      );
    } finally {
      cleanup();
      apiClient.defaults.adapter = adapter;
      setForcedOffline(false);
      await fixture.close();
      vi.unstubAllEnvs();
    }
  },
  120000
);

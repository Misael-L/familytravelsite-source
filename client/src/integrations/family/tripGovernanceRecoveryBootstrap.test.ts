import { getMyEffectiveFeatures } from '@family/backend/supabase/familyFeatures';
import { getMyEffectiveMapSettings } from '@family/backend/supabase/familyMaps';
import { countMyUnreadNotifications } from '@family/backend/supabase/familyNotifications';
import { getMyEffectivePreferences } from '@family/backend/supabase/familyPreferences';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import policy from '../../../corePrimaryProfiles.json';
import { coreHttpsPlannerPackingFetch } from './coreHttpsPlannerPackingBoundary';
import { tripLinkExportFetch } from './tripLinkExportSdkBoundary';
const s = vi.hoisted(() => ({ client: null as SupabaseClient | null }));
vi.mock('@family/backend/supabase/client', () => ({ getSupabaseBrowserClient: () => s.client }));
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
const source = ['https://costs-profile-fixture', '.supabase', '.co'].join('');
const family = 'fb345000-0000-4000-8000-000000000001',
  next = vi.fn<typeof fetch>();
const routes = [
  ['get_my_effective_features', getMyEffectiveFeatures],
  ['get_my_effective_map_settings', getMyEffectiveMapSettings],
  ['get_my_effective_preferences', getMyEffectivePreferences],
  ['count_my_unread_notifications', countMyUnreadNotifications],
] as const;
beforeEach(() => {
  for (const [k, v] of Object.entries({
    VITE_DATA_PLANE: 'supabase',
    VITE_SUPABASE_URL: source,
    [policy.field]: policy.tripGovernanceFallback,
  }))
    vi.stubEnv(k, v);
  vi.stubGlobal('location', { origin: 'https://costs-production.example.invalid' });
  next.mockReset().mockResolvedValue(
    new Response(JSON.stringify({ family_id: family, count: 4, features: {}, effective: {} }), {
      headers: { 'content-type': 'application/json' },
    })
  );
  s.client = createClient(source, 'sb_publishable_fixture_supported_recovery', {
    global: { fetch: tripLinkExportFetch(coreHttpsPlannerPackingFetch(next)) },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it.each(routes)('allows the actual bootstrap loader %s with its required Family argument', async (name, loader) => {
  await loader(family);
  expect(next).toHaveBeenCalledOnce();
  const [url, init] = next.mock.calls[0];
  expect(String(url)).toBe(source + '/rest/v1/rpc/' + name);
  expect(JSON.parse(String(init?.body))).toEqual({ p_family_id: family });
});
it.each(routes)('refuses an empty or widened Family scope for %s', async (name) => {
  if (!s.client) throw Error('Installed SDK required');
  for (const raw of [{}, { p_family_id: family, p_user_id: family }, { p_family_id: 'foreign' }]) {
    expect((await s.client.rpc(name, raw)).error).not.toBeNull();
  }
  expect(next).not.toHaveBeenCalled();
});

import { beforeEach, expect, it, vi } from 'vitest';
import { createTransportNativeCatalog } from './transportNativeCatalog';
const sdk = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./legacy/data/supabase/client', () => ({ getSupabaseBrowserClient: () => sdk }));
const trip = '80000000-0000-4000-8000-000000000001';
const id = '80000000-0000-4000-8000-000000000002';
const hit = { id, kind: 'airport' as const, name: 'Chosen airport', code: 'SYN' };
const choice = () => ({
  format: 'family.transport-catalog-choice.v1',
  trip_id: trip,
  ...hit,
  latitude: 1,
  longitude: 2,
  source: { kind: 'airport', id, observed_sha256: 'a'.repeat(64) },
});
let active: boolean;
const fence = async () => {
  if (!active) throw new Error('Session ended');
};
beforeEach(() => {
  active = true;
  sdk.rpc.mockReset();
  sdk.rpc.mockResolvedValue({
    data: { format: 'family.transport-catalog-search.v1', trip_id: trip, kind: 'airport', hits: [hit] },
    error: null,
  });
});
it('sends literal punctuation through the fixed Trip-scoped search RPC rather than raw table/filter access', async () => {
  const result = await createTransportNativeCatalog(trip, fence).search('airport', ' Q%,_\\(x) ');
  expect(result).toEqual([hit]);
  expect(sdk.rpc).toHaveBeenCalledExactlyOnceWith('search_family_transport_catalog_v1', {
    p_trip_id: trip,
    p_kind: 'airport',
    p_query: 'Q%,_\\(x)',
  });
});
it('bounds short and long searches before querying', async () => {
  const catalog = createTransportNativeCatalog(trip, fence);
  expect(await catalog.search('place', 'A')).toEqual([]);
  await expect(catalog.search('airline', 'x'.repeat(121))).rejects.toThrow('120');
  expect(sdk.rpc).not.toHaveBeenCalled();
});
it.each(['other-trip', 'other-kind', 'mixed-hit', 'duplicate', 'too-many'])(
  'refuses %s search responses',
  async (which) => {
    const response = { format: 'family.transport-catalog-search.v1', trip_id: trip, kind: 'airport', hits: [hit] };
    if (which === 'other-trip') response.trip_id = id;
    if (which === 'other-kind') response.kind = 'place';
    if (which === 'mixed-hit') response.hits = [{ ...hit, kind: 'place' as 'airport' }];
    if (which === 'duplicate') response.hits = [hit, hit];
    if (which === 'too-many') response.hits = Array.from({ length: 13 }, () => hit);
    sdk.rpc.mockResolvedValue({ data: response, error: null });
    await expect(createTransportNativeCatalog(trip, fence).search('airport', 'Chosen')).rejects.toThrow();
  }
);
it('uses one atomic server response for the exact display facts and observation; never derives the digest locally', async () => {
  sdk.rpc.mockResolvedValue({ data: choice(), error: null });
  const result = await createTransportNativeCatalog(trip, fence).choose({ ...hit, name: 'Old search name' });
  expect(result.endpoints[0]).toEqual({
    name: 'Chosen airport',
    code: 'SYN',
    latitude: 1,
    longitude: 2,
    source: choice().source,
  });
  expect(sdk.rpc).toHaveBeenCalledExactlyOnceWith('get_family_transport_catalog_choice_v1', {
    p_trip_id: trip,
    p_kind: 'airport',
    p_id: id,
  });
});
it('maps explicit airline and place choices to the appropriate controlled select options', async () => {
  const c = createTransportNativeCatalog(trip, fence);
  sdk.rpc.mockResolvedValue({
    data: {
      ...choice(),
      kind: 'airline',
      code: 'SY',
      latitude: null,
      longitude: null,
      source: { ...choice().source, kind: 'airline' },
    },
    error: null,
  });
  expect((await c.choose({ ...hit, kind: 'airline' })).carriers[0].source.kind).toBe('airline');
  sdk.rpc.mockResolvedValue({
    data: { ...choice(), kind: 'place', code: null, source: { ...choice().source, kind: 'place' } },
    error: null,
  });
  expect((await c.choose({ ...hit, kind: 'place' })).endpoints[0].source.kind).toBe('place');
});
it.each(['other-trip', 'other-id', 'other-kind', 'manual-source', 'other-source', 'bad-digest', 'extra-facts'])(
  'refuses %s choices without constructing a form option',
  async (which) => {
    const response: Record<string, unknown> = choice();
    if (which === 'other-trip') response.trip_id = id;
    if (which === 'other-id') response.id = trip;
    if (which === 'other-kind') response.kind = 'place';
    if (which === 'manual-source') response.source = { kind: 'manual' };
    if (which === 'other-source') response.source = { ...choice().source, id: trip };
    if (which === 'bad-digest') response.source = { ...choice().source, observed_sha256: 'client guessed' };
    if (which === 'extra-facts') response.private_notes = 'not an allowed field';
    sdk.rpc.mockResolvedValue({ data: response, error: null });
    await expect(createTransportNativeCatalog(trip, fence).choose(hit)).rejects.toThrow();
  }
);
it('refuses backend denial including unavailable or archived entries', async () => {
  sdk.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'Private database detail' } });
  await expect(createTransportNativeCatalog(trip, fence).choose(hit)).rejects.toThrow('catalog access was refused');
});
it('does not publish a late search after the opening session ends', async () => {
  sdk.rpc.mockImplementation(async () => {
    active = false;
    return { data: null, error: null };
  });
  await expect(createTransportNativeCatalog(trip, fence).search('airport', 'Chosen')).rejects.toThrow('Session ended');
});

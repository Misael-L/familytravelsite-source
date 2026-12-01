import { z } from 'zod';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
import { locationId } from './planLocationContract';
import { transportCarrierSource, transportEndpointSource } from './transportDocumentContract';
import type { TransportFormCatalog } from './transportFormCatalog';

const kind = z.enum(['airport', 'place', 'airline']);
export type TransportCatalogKind = z.infer<typeof kind>;
const hit = z.object({ id: locationId, kind, name: z.string(), code: z.string().nullable() }).strict();
export type TransportCatalogHit = z.infer<typeof hit>;
const searchResult = z
  .object({
    format: z.literal('family.transport-catalog-search.v1'),
    trip_id: locationId,
    kind,
    hits: z.array(hit).max(12),
  })
  .strict();
const choiceResult = z
  .object({
    format: z.literal('family.transport-catalog-choice.v1'),
    trip_id: locationId,
    kind,
    id: locationId,
    name: z.string(),
    code: z.string().nullable(),
    latitude: z.number().finite().nullable(),
    longitude: z.number().finite().nullable(),
    source: z.union([transportEndpointSource, transportCarrierSource]),
  })
  .strict();
/** The Trip-scoped RPC returns display facts and the server observation atomically; raw catalog tables stay private. */
export function createTransportNativeCatalog(trip: string, fence: () => Promise<void>) {
  const rpc = async (name: string, args: Record<string, unknown>) => {
    await fence();
    const result = await getSupabaseBrowserClient().rpc(name, { p_trip_id: trip, ...args });
    await fence();
    if (result.error) throw new Error('Transport catalog access was refused. Reopen the form and try again.');
    return result.data;
  };
  return {
    search: async (catalogKind: TransportCatalogKind, query: string): Promise<TransportCatalogHit[]> => {
      await fence();
      const text = query.trim();
      if (text.length < 2) return [];
      if (text.length > 120) throw new Error('Use no more than 120 characters to search the catalog.');
      const result = searchResult.parse(
        await rpc('search_family_transport_catalog_v1', { p_kind: kind.parse(catalogKind), p_query: text })
      );
      if (
        result.trip_id !== trip ||
        result.kind !== catalogKind ||
        result.hits.some((h) => h.kind !== catalogKind) ||
        new Set(result.hits.map((h) => h.id)).size !== result.hits.length
      )
        throw new Error('The catalog results belong to another scope.');
      return result.hits;
    },
    choose: async (selected: TransportCatalogHit): Promise<TransportFormCatalog> => {
      const result = choiceResult.parse(
        await rpc('get_family_transport_catalog_choice_v1', {
          p_kind: kind.parse(selected.kind),
          p_id: locationId.parse(selected.id),
        })
      );
      const source = result.source;
      if (
        result.trip_id !== trip ||
        result.kind !== selected.kind ||
        result.id !== selected.id ||
        source.kind === 'manual' ||
        source.kind !== selected.kind ||
        source.id !== selected.id
      )
        throw new Error('The catalog choice belongs to another scope or entry.');
      if (selected.kind === 'airline')
        return { endpoints: [], carriers: [{ name: result.name, source: transportCarrierSource.parse(source) }] };
      return {
        carriers: [],
        endpoints: [
          {
            name: result.name,
            code: result.code,
            latitude: result.latitude,
            longitude: result.longitude,
            source: transportEndpointSource.parse(source),
          },
        ],
      };
    },
  };
}

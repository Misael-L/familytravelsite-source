import { FamilyApiError } from './errors';
import type { PlannerBookingRow } from './plannerBookingContract';
import { transportRouteCommand, type TransportRouteCommand } from './transportRouteContract';
type Route = TransportRouteCommand['route'];
function refused(): never {
  throw new FamilyApiError(
    409,
    'transport_route_companions',
    'This transport needs its complete clock, catalog or companion editor. Nothing was saved.'
  );
}
/** Start with the complete canonical snapshot, including stops without map geometry. */
export function transportRouteDraft(row: PlannerBookingRow): Route {
  const r = row.record;
  if (
    !['flight', 'train', 'bus', 'car', 'taxi', 'bicycle', 'cruise', 'ferry', 'transit', 'transport_other'].includes(
      r.type
    ) ||
    r.starts_at !== null ||
    r.ends_at !== null ||
    r.time_zone != null ||
    r.place_id !== null ||
    r.hotel_id !== null ||
    r.schedule_item_id !== null ||
    Object.keys(r.metadata).length ||
    row.endpoints.some((e) =>
      [e.airport_id, e.place_id, e.time_zone, e.local_date, e.local_time].some((v) => v != null)
    ) ||
    row.legs.some((l) => l.airline_id != null || l.confirmation_code != null)
  )
    refused();
  const endpoints = [...row.endpoints].sort((a, b) => a.sequence - b.sequence);
  const legs = [...row.legs].sort((a, b) => a.sequence - b.sequence);
  if (endpoints.some((e) => e.reservation_id !== r.id) || legs.some((l) => l.reservation_id !== r.id)) refused();
  return transportRouteCommand.shape.route.parse({
    endpoints: endpoints.map(({ id, sequence, role, name, code, latitude, longitude }) => ({
      id,
      sequence,
      role,
      name,
      code,
      latitude,
      longitude,
    })),
    legs: legs.map(
      ({ id, sequence, from_endpoint_id, to_endpoint_id, carrier_name, service_number, platform, seat }) => ({
        id,
        sequence,
        from_endpoint_id,
        to_endpoint_id,
        carrier_name,
        service_number,
        platform,
        seat,
      })
    ),
  });
}
/** Identity follows the stop and its outgoing leg; array positions never supply an old UUID. */
function withStops(route: Route, stops: Route['endpoints'], uuid: () => string): Route {
  if (stops.length < 2 || stops.length > 64 || new Set(stops.map((e) => e.id.toLowerCase())).size !== stops.length)
    refused();
  const outgoing = new Map(route.legs.map((l) => [l.from_endpoint_id.toLowerCase(), l]));
  const endpoints = stops.map((e, i) => ({
    ...e,
    sequence: i,
    role: (i === 0 ? 'from' : i === stops.length - 1 ? 'to' : 'stop') as 'from' | 'to' | 'stop',
  }));
  const legs = endpoints.slice(0, -1).map((e, i) => {
    const old = outgoing.get(e.id.toLowerCase());
    return {
      ...(old ?? { id: uuid(), carrier_name: null, service_number: null, platform: null, seat: null }),
      sequence: i,
      from_endpoint_id: e.id,
      to_endpoint_id: endpoints[i + 1].id,
    };
  });
  return structuredClone({ endpoints, legs });
}
export function moveTransportStop(
  route: Route,
  id: string,
  index: number,
  uuid: () => string = () => crypto.randomUUID()
): Route {
  const stops = structuredClone(route.endpoints),
    before = stops.findIndex((e) => e.id === id);
  if (before < 0 || !Number.isInteger(index) || index < 0 || index >= stops.length) refused();
  const [stop] = stops.splice(before, 1);
  stops.splice(index, 0, stop);
  return withStops(route, stops, uuid);
}
export function addTransportStop(
  route: Route,
  index: number,
  name: string,
  uuid: () => string = () => crypto.randomUUID()
): Route {
  if (!Number.isInteger(index) || index < 0 || index > route.endpoints.length) refused();
  const stops = structuredClone(route.endpoints);
  stops.splice(index, 0, {
    id: uuid(),
    role: 'stop',
    sequence: index,
    name,
    code: null,
    latitude: null,
    longitude: null,
  });
  return withStops(route, stops, uuid);
}
export function removeTransportStop(route: Route, id: string, uuid: () => string = () => crypto.randomUUID()): Route {
  if (!route.endpoints.some((e) => e.id === id)) refused();
  return withStops(
    route,
    route.endpoints.filter((e) => e.id !== id),
    uuid
  );
}

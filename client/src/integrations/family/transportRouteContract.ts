import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
import { locationId } from './planLocationContract';

const bytes = (bound: number) =>
  z
    .string()
    .max(bound)
    .refine((s) => new TextEncoder().encode(s).length <= bound);
const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const scope = bookingCreationScope.strict();
const observation = z
  .object({
    trip_revision: z.number().int().positive().safe(),
    state_sha256: z
      .string()
      .length(64)
      .regex(/^[a-f0-9]{64}$/),
  })
  .strict();
const endpoint = z
  .object({
    id: locationId,
    sequence: z.number().int().nonnegative().safe(),
    role: z.enum(['from', 'stop', 'to']),
    name: bytes(4096).refine((s) => !!s.trim()),
    code: bytes(128).nullable(),
    latitude: z.number().finite().min(-90).max(90).nullable(),
    longitude: z.number().finite().min(-180).max(180).nullable(),
  })
  .strict()
  .refine((e) => (e.latitude === null) === (e.longitude === null), 'Coordinates must be paired.');
const leg = z
  .object({
    id: locationId,
    sequence: z.number().int().nonnegative().safe(),
    from_endpoint_id: locationId,
    to_endpoint_id: locationId,
    carrier_name: bytes(4096).nullable(),
    service_number: bytes(4096).nullable(),
    platform: bytes(4096).nullable(),
    seat: bytes(4096).nullable(),
  })
  .strict();
const route = z
  .object({
    endpoints: z.array(endpoint).min(2).max(64),
    legs: z.array(leg).min(1).max(63),
  })
  .strict()
  .refine((r) => {
    if (r.legs.length !== r.endpoints.length - 1) return false;
    return (
      r.endpoints.every(
        (e, i) => e.sequence === i && e.role === (i === 0 ? 'from' : i === r.endpoints.length - 1 ? 'to' : 'stop')
      ) &&
      r.legs.every(
        (l, i) =>
          l.sequence === i &&
          sameId(l.from_endpoint_id, r.endpoints[i].id) &&
          sameId(l.to_endpoint_id, r.endpoints[i + 1].id)
      )
    );
  }, 'Use consecutive endpoints and legs forming one ordered route.');

/** The first scoped route write carries no clocks, catalog links or booking companions. */
export const transportRouteCommand = z
  .object({
    format: z.literal('family.transport-route.v1'),
    operation_id: locationId,
    reservation_id: locationId,
    scope,
    observation,
    route,
  })
  .strict()
  .refine((c) => {
    const ids = [
      c.operation_id,
      c.reservation_id,
      ...c.route.endpoints.map((e) => e.id),
      ...c.route.legs.map((l) => l.id),
    ];
    return new Set(ids.map((id) => id.toLowerCase())).size === ids.length;
  }, 'Use distinct operation, reservation, endpoint and leg identities.')
  .refine(
    (c) => new TextEncoder().encode(JSON.stringify(c)).length <= 262144,
    'The route command exceeds 262144 UTF-8 JSON bytes.'
  );

export const transportRouteContext = z
  .object({
    format: z.literal('family.transport-route-context.v1'),
    reservation_id: locationId,
    scope,
    observation,
    admission: z.object({ save: z.boolean() }).strict(),
    native_controls: z.literal(false),
  })
  .strict();

export const transportRouteReceipt = z
  .object({
    format: z.literal('family.transport-route-receipt.v1'),
    state: z.literal('published'),
    operation_id: locationId,
    trip_id: locationId,
    reservation_id: locationId,
    changed: z.boolean(),
    read_current_required: z.literal(true),
  })
  .strict();

export const transportRouteOutcome = z
  .object({
    format: z.literal('family.transport-route-outcome.v1'),
    operation_id: locationId,
    reservation_id: locationId,
    trip_id: locationId,
    current_scope: scope,
    status: z.enum(['unknown', 'committed', 'cancelled']),
    acknowledgement: transportRouteReceipt.nullable(),
  })
  .strict()
  .refine((o) => {
    if (!sameId(o.current_scope.trip_id, o.trip_id)) return false;
    const receipt = o.acknowledgement;
    return o.status === 'committed'
      ? receipt !== null &&
          sameId(receipt.trip_id, o.trip_id) &&
          sameId(receipt.reservation_id, o.reservation_id) &&
          sameId(receipt.operation_id, o.operation_id)
      : receipt === null;
  }, 'Outcome, original route identities and trip scope must agree.');

export type TransportRouteCommand = z.infer<typeof transportRouteCommand>;
export type TransportRouteContext = z.infer<typeof transportRouteContext>;
export type TransportRouteReceipt = z.infer<typeof transportRouteReceipt>;
export type TransportRouteOutcome = z.infer<typeof transportRouteOutcome>;

/** The source is retained client ownership, never a database authorization claim. */
export const transportRouteIntent = z
  .object({
    format: z.literal('family.transport-route-intent.v1'),
    source_url: z
      .string()
      .url()
      .max(2048)
      .refine((v) => ['https:', 'http:'].includes(new URL(v).protocol)),
    command: transportRouteCommand,
  })
  .strict();
export type TransportRouteIntent = z.infer<typeof transportRouteIntent>;

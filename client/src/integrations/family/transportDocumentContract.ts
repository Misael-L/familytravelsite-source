import { z } from 'zod';
import { locationId } from './planLocationContract';
import { transportRouteCommand } from './transportRouteContract';
import { transportSchedule } from './transportScheduleContract';

export const manualTransportTypes = [
  'flight',
  'train',
  'bus',
  'car',
  'taxi',
  'bicycle',
  'cruise',
  'ferry',
  'cable_car',
  'transport_other',
] as const;
const bytes = (bound: number) =>
  z
    .string()
    .max(bound)
    .refine((s) => new TextEncoder().encode(s).length <= bound);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const reference = <K extends string>(kind: K) =>
  z.object({ kind: z.literal(kind), id: locationId, observed_sha256: digest }).strict();
const manual = z.object({ kind: z.literal('manual') }).strict();
export const transportEndpointSource = z.discriminatedUnion('kind', [manual, reference('airport'), reference('place')]);
export const transportCarrierSource = z.discriminatedUnion('kind', [manual, reference('airline')]);
const base = transportRouteCommand.shape.route;
const endpoint = base.shape.endpoints.element.safeExtend({ source: transportEndpointSource });
const leg = base.shape.legs.element.safeExtend({
  carrier: transportCarrierSource,
  confirmation_code: bytes(4096).nullable(),
});
const route = base.safeExtend({ endpoints: z.array(endpoint).min(2).max(64), legs: z.array(leg).min(1).max(63) });

/** Header clocks belong to the leg schedule; unsupported companions are never stripped. */
export const transportDocument = z
  .object({
    format: z.literal('family.transport-document.v1'),
    reservation_id: locationId,
    header: z
      .object({
        type: z.enum(manualTransportTypes),
        status: z.enum(['pending', 'confirmed']),
        title: bytes(4096).refine((s) => !!s.trim()),
        notes: bytes(65536).nullable(),
        confirmation_code: bytes(4096).nullable(),
        url: bytes(8192)
          .regex(/^https?:\/\/[^\s/?#@]+(?::[0-9]+)?(?:[/?#][^\s]*)?$/i)
          .nullable(),
      })
      .strict(),
    route,
    schedule: transportSchedule,
  })
  .strict()
  .superRefine((d, ctx) => {
    const ids = [d.reservation_id, ...d.route.endpoints.map((e) => e.id), ...d.route.legs.map((l) => l.id)].map((id) =>
      id.toLowerCase()
    );
    if (new Set(ids).size !== ids.length)
      ctx.addIssue({ code: 'custom', message: 'Transport child identities must be distinct.' });
    if (
      d.schedule.legs.length !== d.route.legs.length ||
      d.schedule.legs.some((l, i) => l.leg_id.toLowerCase() !== d.route.legs[i].id.toLowerCase())
    )
      ctx.addIssue({ code: 'custom', message: 'Timing must follow every logical route leg.' });
    if (d.header.type !== 'flight' && d.route.legs.some((l) => l.carrier.kind === 'airline'))
      ctx.addIssue({ code: 'custom', message: 'Airline identity requires a flight.' });
    if (d.route.legs.some((l) => l.carrier.kind === 'airline' && !l.carrier_name?.trim()))
      ctx.addIssue({ code: 'custom', message: 'A catalog carrier needs its chosen display name.' });
    if (new TextEncoder().encode(JSON.stringify(d)).length > 524288)
      ctx.addIssue({ code: 'custom', message: 'Transport document exceeds its bound.' });
  });
export type TransportDocument = z.infer<typeof transportDocument>;
export const transportDocumentState = z
  .object({
    format: z.literal('family.transport-document-state.v1'),
    trip_id: locationId,
    trip_revision: z.number().int().positive().safe(),
    schedule_revision: z.number().int().positive().safe(),
    document: transportDocument,
  })
  .strict();

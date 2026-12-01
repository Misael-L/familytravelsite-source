import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
import { locationId } from './planLocationContract';
import {
  transportConversionObservation,
  transportConversionState,
  transportLegacySnapshot,
  transportOriginalTextMatches,
} from './transportConversionContract';
import { transportDocument } from './transportDocumentContract';
const scope = bookingCreationScope.strict();
const note = z.string().refine((s) => !!s.trim() && new TextEncoder().encode(s).length <= 4096);
export const transportConversionCommand = z
  .object({
    format: z.literal('family.transport-conversion-command.v1'),
    operation_id: locationId,
    scope,
    observation: transportConversionObservation,
    document: transportDocument,
    resolution_note: note,
  })
  .strict()
  .superRefine((c, ctx) => {
    const ids = [
      c.document.reservation_id,
      ...c.document.route.endpoints.map((e) => e.id),
      ...c.document.route.legs.map((l) => l.id),
    ];
    if (
      ids.some((id) => id.toLowerCase() === c.operation_id.toLowerCase()) ||
      new TextEncoder().encode(JSON.stringify(c)).length > 540672
    )
      ctx.addIssue({ code: 'custom', message: 'A bounded conversion must have its own original-operation identity.' });
  });
export const transportConversionContext = z
  .object({
    format: z.literal('family.transport-conversion-context.v1'),
    reservation_id: locationId,
    scope,
    observation: transportConversionObservation,
    original: transportLegacySnapshot,
    original_json: z.string().refine((s) => new TextEncoder().encode(s).length <= 4194304),
    admission: z.object({ convert: z.boolean() }).strict(),
    native_controls: z.literal(false),
  })
  .strict()
  .superRefine((c, ctx) => {
    if (
      c.original.trip_id !== c.scope.trip_id ||
      c.original.reservation.id !== c.reservation_id ||
      !transportOriginalTextMatches(c.original_json, c.original)
    )
      ctx.addIssue({ code: 'custom', message: 'Conversion context must retain the complete original from this Trip.' });
  });
export const transportConversionReceipt = z
  .object({
    format: z.literal('family.transport-conversion-receipt.v1'),
    state: z.literal('published'),
    operation_id: locationId,
    trip_id: locationId,
    reservation_id: locationId,
    changed: z.literal(true),
    read_current_required: z.literal(true),
  })
  .strict();
export const transportConversionOutcome = z
  .object({
    format: z.literal('family.transport-conversion-outcome.v1'),
    trip_id: locationId,
    reservation_id: locationId,
    operation_id: locationId,
    current_scope: scope,
    status: z.enum(['unknown', 'committed', 'cancelled']),
    acknowledgement: transportConversionReceipt.nullable(),
  })
  .strict()
  .refine(
    (o) =>
      o.trip_id === o.current_scope.trip_id &&
      (o.status === 'committed'
        ? o.acknowledgement !== null &&
          o.acknowledgement.trip_id === o.trip_id &&
          o.acknowledgement.reservation_id === o.reservation_id &&
          o.acknowledgement.operation_id === o.operation_id
        : o.acknowledgement === null),
    'A terminal outcome must resolve this exact conversion original.'
  );
export async function verifyTransportOriginalText(text: string, expected: string) {
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), (v) =>
    v.toString(16).padStart(2, '0')
  ).join('');
  if (hash !== expected) throw new Error('Preserved transport original digest mismatch.');
}
export async function checkedTransportConversionContext(raw: unknown) {
  const c = transportConversionContext.parse(raw);
  await verifyTransportOriginalText(c.original_json, c.observation.state_sha256);
  return c;
}
export async function checkedTransportConversionState(raw: unknown) {
  const s = transportConversionState.parse(raw);
  await verifyTransportOriginalText(s.original_json, s.original_sha256);
  return s;
}
export type TransportConversionCommand = z.infer<typeof transportConversionCommand>;
export type TransportConversionContext = z.infer<typeof transportConversionContext>;

/** Separate original namespace; never reinterpret a document/route save as conversion. */
export const transportConversionIntent = z
  .object({
    format: z.literal('family.transport-conversion-intent.v1'),
    source_url: z
      .string()
      .url()
      .max(2048)
      .refine((value) => ['http:', 'https:'].includes(new URL(value).protocol)),
    command: transportConversionCommand,
  })
  .strict();
export type TransportConversionIntent = z.infer<typeof transportConversionIntent>;

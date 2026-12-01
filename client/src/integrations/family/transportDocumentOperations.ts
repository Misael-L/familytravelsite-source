import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
import { locationId } from './planLocationContract';
import { transportDocument, transportDocumentState } from './transportDocumentContract';

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const scope = bookingCreationScope.strict();
const mode = z.enum(['create', 'edit']);
const observation = z
  .object({
    trip_revision: z.number().int().positive().safe(),
    state_sha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable(),
  })
  .strict();
const observedMode = (m: 'create' | 'edit', o: z.infer<typeof observation>) =>
  (m === 'create') === (o.state_sha256 === null);

/** A complete original; no adaptation of an earlier booking/route original. */
export const transportDocumentCommand = z
  .object({
    format: z.literal('family.transport-document-command.v1'),
    operation_id: locationId,
    mode,
    scope,
    observation,
    document: transportDocument,
  })
  .strict()
  .superRefine((c, ctx) => {
    if (!observedMode(c.mode, c.observation))
      ctx.addIssue({ code: 'custom', message: 'The original mode and observation disagree.' });
    if (
      [
        c.document.reservation_id,
        ...c.document.route.endpoints.map((e) => e.id),
        ...c.document.route.legs.map((l) => l.id),
      ].some((id) => same(id, c.operation_id))
    )
      ctx.addIssue({ code: 'custom', message: 'The operation must have its own identity.' });
    if (new TextEncoder().encode(JSON.stringify(c)).length > 532480)
      ctx.addIssue({ code: 'custom', message: 'The original command exceeds its bound.' });
  });
export const transportDocumentContext = z
  .object({
    format: z.literal('family.transport-document-context.v1'),
    mode,
    reservation_id: locationId.nullable(),
    scope,
    observation,
    state: transportDocumentState.nullable(),
    admission: z.object({ save: z.boolean() }).strict(),
    native_controls: z.literal(false),
  })
  .strict()
  .superRefine((c, ctx) => {
    const valid =
      observedMode(c.mode, c.observation) &&
      (c.mode === 'create'
        ? c.reservation_id === null && c.state === null
        : c.reservation_id !== null &&
          c.state !== null &&
          same(c.state.trip_id, c.scope.trip_id) &&
          same(c.reservation_id, c.state.document.reservation_id) &&
          c.observation.trip_revision === c.state.trip_revision);
    if (!valid) ctx.addIssue({ code: 'custom', message: 'Read state, owner and observation must agree.' });
  });
export const transportDocumentReceipt = z
  .object({
    format: z.literal('family.transport-document-receipt.v1'),
    state: z.literal('published'),
    mode,
    operation_id: locationId,
    trip_id: locationId,
    reservation_id: locationId,
    changed: z.boolean(),
    read_current_required: z.literal(true),
  })
  .strict();
export const transportDocumentOutcome = z
  .object({
    format: z.literal('family.transport-document-outcome.v1'),
    mode,
    trip_id: locationId,
    reservation_id: locationId,
    operation_id: locationId,
    current_scope: scope,
    status: z.enum(['unknown', 'committed', 'cancelled']),
    acknowledgement: transportDocumentReceipt.nullable(),
  })
  .strict()
  .refine((o) => {
    if (!same(o.trip_id, o.current_scope.trip_id)) return false;
    const r = o.acknowledgement;
    return o.status === 'committed'
      ? r !== null &&
          r.mode === o.mode &&
          same(r.trip_id, o.trip_id) &&
          same(r.reservation_id, o.reservation_id) &&
          same(r.operation_id, o.operation_id)
      : r === null;
  }, 'An outcome must resolve the exact original operation.');
export const transportDocumentIntent = z
  .object({
    format: z.literal('family.transport-document-intent.v1'),
    source_url: z
      .string()
      .url()
      .max(2048)
      .refine((value) => ['http:', 'https:'].includes(new URL(value).protocol)),
    command: transportDocumentCommand,
  })
  .strict();
export type TransportDocumentCommand = z.infer<typeof transportDocumentCommand>;
export type TransportDocumentContext = z.infer<typeof transportDocumentContext>;
export type TransportDocumentReceipt = z.infer<typeof transportDocumentReceipt>;
export type TransportDocumentOutcome = z.infer<typeof transportDocumentOutcome>;
export type TransportDocumentIntent = z.infer<typeof transportDocumentIntent>;

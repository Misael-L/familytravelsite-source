import { z } from 'zod';
import { newTripPhotoSelectionSchema } from './newTripPhotoSelectionContract';
const uuid = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const text = (max: number) =>
  z
    .string()
    .refine(
      (s) =>
        !s.includes('\0') &&
        new TextDecoder().decode(new TextEncoder().encode(s)) === s &&
        new TextEncoder().encode(s).length <= max
    );
const ids = (max: number) =>
  z
    .array(uuid)
    .max(max)
    .refine((a) => new Set(a).size === a.length);
const numberInput = z.union([z.literal(''), z.number().int().min(-100000).max(100000)]);
export const newTripDraftImageSelection = z
  .object({
    kind: z.literal('upload'),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    mime_type: z.enum(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif']),
    byte_size: z.number().int().min(1).max(8388608),
    file_name: text(2000),
    last_modified: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  })
  .strict();
/** Editable, possibly incomplete values. This is preservation, never submission admission.
 * In particular, blank/reversed dates, an empty title and unfinished duration survive intact. */
export const newTripDraftSchema = z
  .object({
    format: z.literal('family.new-trip-draft.v1'),
    step: z.enum(['basics', 'countries', 'cities', 'notes', 'review']),
    fields: z
      .object({
        name: text(2000),
        notes: text(100000),
        start_date: text(32),
        end_date: text(32),
        day_count: numberInput,
        currency_code: text(16).nullable(),
        country_ids: ids(250),
        place_ids: ids(2000),
        traveler_person_ids: ids(1000),
        primary_country_id: uuid.nullable(),
        occasion: z.enum(['trip', 'vacation', 'weekend', 'other']),
        reminder_days: numberInput,
      })
      .strict(),
    labels: z
      .object({
        countries: z.record(uuid, text(2000)),
        places: z.record(uuid, text(2000)),
        travelers: z.record(uuid, text(2000)),
      })
      .strict(),
    queries: z.object({ cover: text(2000), country: text(2000), place: text(2000) }).strict(),
    custom_reminder: z.boolean(),
    cover: z.union([
      z.object({ kind: z.literal('none') }).strict(),
      newTripDraftImageSelection,
      z.object({ kind: z.literal('external'), selection: newTripPhotoSelectionSchema }).strict(),
    ]),
  })
  .strict();
export type NewTripDraft = z.infer<typeof newTripDraftSchema>;
export function parseNewTripDraft(raw: unknown): NewTripDraft {
  const draft = newTripDraftSchema.parse(structuredClone(raw));
  if (new TextEncoder().encode(JSON.stringify(draft)).length > 262144)
    throw Error('New Trip draft exceeds its local bound.');
  return draft;
}

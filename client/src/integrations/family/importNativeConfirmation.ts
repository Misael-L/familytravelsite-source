import { z } from 'zod';
import type { FamilyImportItemRow } from '../../db/familyImportRows';
import {
  checkedNativeDraft,
  nativeDraftIdentity,
  type ImportNativeDraft,
  type ImportNativePayload,
} from './importNativeDraftContract';
import { projectImportNativeDraft } from './importNativeProjection';
import { packingDependencyHash } from './packingBagDependencyContract';

const field = z
  .object({
    path: z.string().max(65536),
    action: z.enum(['verified', 'corrected', 'omitted', 'source_only']),
    targets: z.array(z.string().max(65536)).max(1000),
    note: z.string().max(4096),
  })
  .strict();
export const nativeImportConfirmation = z
  .object({
    format: z.literal('family.import-native-confirmation.v1'),
    draft_revision: z.number().int().positive(),
    draft_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    fields: z.array(field).max(10000),
    issues: z
      .array(
        z
          .object({ path: z.string().max(65536), message: z.string().max(65536), note: z.string().min(1).max(4096) })
          .strict()
      )
      .max(10000),
    details_confirmed: z.literal(true),
    followups_confirmed: z.literal(true),
  })
  .strict();
export type NativeImportConfirmation = z.infer<typeof nativeImportConfirmation>;
export type NativeImportChoices = Pick<
  NativeImportConfirmation,
  'fields' | 'issues' | 'details_confirmed' | 'followups_confirmed'
>;
export async function makeNativeImportConfirmation(
  draft: ImportNativeDraft,
  choices: NativeImportChoices
): Promise<NativeImportConfirmation> {
  return boundedConfirmation({
    format: 'family.import-native-confirmation.v1',
    draft_revision: draft.revision,
    draft_sha256: await packingDependencyHash(draft, true),
    ...structuredClone(choices),
  });
}
function boundedConfirmation(raw: unknown) {
  const ticket = nativeImportConfirmation.parse(raw);
  if (new TextEncoder().encode(JSON.stringify(ticket)).length > 2097152)
    throw new Error('The complete native confirmation exceeds its bound.');
  return ticket;
}
function valueAt(payload: unknown, target: string) {
  const path: unknown = JSON.parse(target);
  if (!Array.isArray(path) || !path.length || path.some((k) => typeof k !== 'string' && typeof k !== 'number'))
    throw new Error('Use a known native field target.');
  let value = payload;
  for (const k of path) {
    if (!value || typeof value !== 'object' || !Object.prototype.hasOwnProperty.call(value, k))
      throw new Error('This native target is no longer in the selected draft.');
    value = (value as Record<string, unknown>)[k];
  }
  return value;
}
const empty = (v: unknown) =>
  v === null ||
  v === '' ||
  (v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v).length === 1 &&
    (v as { kind?: unknown }).kind === 'unspecified');
function nativeTargets(payload: ImportNativePayload) {
  const allowed = new Set<string>();
  const walk = (v: unknown, p: (string | number)[]) => {
    const key = String(p[p.length - 1]);
    if (
      ['kind', 'format', 'id', 'reservation_id', 'leg_id', 'from_endpoint_id', 'to_endpoint_id', 'source'].includes(
        key
      ) ||
      key.startsWith('new_')
    )
      return;
    const date = p.length && key === 'date' && v && typeof v === 'object' && !Array.isArray(v);
    if (p.length && (v === null || typeof v !== 'object' || date)) allowed.add(JSON.stringify(p));
    if (date) return;
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, [...p, i]));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, [...p, k]);
  };
  walk(payload, []);
  return allowed;
}
/** Suggestions in inactive hotel controls are retained source data, not saved values. */
function activeTarget(payload: ImportNativePayload, target: string) {
  const p = JSON.parse(target) as (string | number)[];
  if (payload.kind !== 'hotel' || p[0] !== 'hotel') return true;
  const h = payload.hotel,
    k = p[1];
  if (['publication', 'dates'].includes(String(k))) return true;
  if (['venue_location_id', 'venue_address'].includes(String(k))) return h.venue_action === 'set';
  if (['location_label', 'location_address', 'latitude', 'longitude'].includes(String(k)))
    return h.location_action === 'create_manual';
  if (k === 'location_changes') return h.location_action === 'update';
  if (['arrival_date', 'departure_date'].includes(String(k)))
    return ['create', 'update'].includes(h.stay_action) && h.date_kind === 'civil';
  if (['arrival_day_id', 'departure_day_id'].includes(String(k)))
    return ['create', 'update'].includes(h.stay_action) && h.date_kind === 'trip_days';
  return ['create', 'update'].includes(h.stay_action);
}
/** The editor uses the same checked target grammar as final confirmation. */
export function nativeImportConfirmationTargets(payload: ImportNativePayload) {
  return [...nativeTargets(payload)].map((path) => ({
    path,
    value: valueAt(payload, path),
    active: activeTarget(payload, path),
  }));
}
/** A ticket confirms this kept revision. It never authorizes a different payload or executes correction notes. */
export async function checkedNativeImportConfirmation(
  item: FamilyImportItemRow,
  trip: string,
  raw: unknown,
  context: unknown
) {
  const draft = checkedNativeDraft(item, item.nativeDraft, trip),
    ticket = boundedConfirmation(raw);
  if (
    nativeDraftIdentity(raw) !== nativeDraftIdentity(ticket) ||
    ticket.draft_revision !== draft.revision ||
    ticket.draft_sha256 !== (await packingDependencyHash(draft, true))
  )
    throw new Error('Final confirmation belongs to another draft revision. Keep and review the current draft.');
  const baseline = projectImportNativeDraft(item, context),
    allowed = nativeTargets(draft.payload);
  if (nativeDraftIdentity(draft.projection) !== nativeDraftIdentity(baseline.projection))
    throw new Error('The retained source projection changed. Keep the original data for explicit review.');
  if (
    ticket.fields.length !== draft.projection.fields.length ||
    ticket.issues.length !== draft.projection.issues.length
  )
    throw new Error('Confirm every source field and unresolved issue against the final native details.');
  ticket.fields.forEach((f, i) => {
    const source = draft.projection.fields[i];
    if (
      f.path !== source.path ||
      new Set(f.targets).size !== f.targets.length ||
      f.targets.some((t) => !allowed.has(t))
    )
      throw new Error('The final field targets differ from the retained review.');
    const troubled =
      source.status === 'needs_review' ||
      draft.projection.issues.some((q) => q.path === f.path || source.targets.includes(q.path));
    if (f.action === 'verified') {
      if (
        source.decision !== 'use' ||
        troubled ||
        !source.targets.length ||
        nativeDraftIdentity(f.targets) !== nativeDraftIdentity(source.targets) ||
        f.targets.some(
          (t) =>
            (!activeTarget(draft.payload, t) && !empty(valueAt(draft.payload, t))) ||
            nativeDraftIdentity(valueAt(draft.payload, t)) !== nativeDraftIdentity(valueAt(baseline.payload, t))
        )
      )
        throw new Error(
          `Source field ${source.path} changed, is unmapped or unresolved; choose an explicit correction, omission or source-only decision.`
        );
    } else {
      if (!f.note.trim()) throw new Error('Explain each final correction, omission or source-only decision.');
      if (f.action === 'corrected') {
        if (
          source.decision === 'leave_unset' ||
          !f.targets.length ||
          f.targets.some((t) => !activeTarget(draft.payload, t)) ||
          f.targets.every((t) => empty(valueAt(draft.payload, t)))
        )
          throw new Error(
            'A correction needs actual native field choices; a deliberate source omission cannot be silently reversed.'
          );
      } else if (
        f.targets.length ||
        source.targets.some((t) => activeTarget(draft.payload, t) && !empty(valueAt(draft.payload, t)))
      )
        throw new Error('An omitted or source-only field still has a native value. Review the final details.');
    }
  });
  ticket.issues.forEach((q, i) => {
    const expected = draft.projection.issues[i];
    if (q.path !== expected.path || q.message !== expected.message || !q.note.trim())
      throw new Error('Explain every exact retained projection issue.');
  });
  return { draft, ticket };
}

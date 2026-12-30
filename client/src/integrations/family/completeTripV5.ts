import { parseExpenseSnapshot } from '@family/backend/lib/costs/expenseSnapshot';
import { z } from 'zod';
import { completeTripCompanions } from './completeTripCompanions';
import {
  canonicalTripJson,
  completeTripEnvelopeBase,
  completeTripManifests,
  completeTripMediaManifest,
  hashCompleteTrip,
} from './completeTripSnapshot';
import {
  boundCompleteTrip,
  checkCoherentTripOwnership,
  checkedCoherentTripData,
  coherentTripBindings,
  coherentTripDataSchema,
  coherentTripRevisions,
  deriveCompleteTripV4,
  type CompleteTripV4Capture,
  type CompleteTripV4Expected,
} from './completeTripV4';
import { expenseSnapshotCompanions } from './exactExpenseProjection';
export const completeTripV5DataSchema = coherentTripDataSchema
  .extend({
    companions: completeTripCompanions.omit({ expenses: true, shares: true, payers: true }).strict(),
    expenses: z.unknown().transform(parseExpenseSnapshot),
  })
  .strict();
export const completeTripV5Schema = completeTripEnvelopeBase
  .extend({
    format: z.literal('family.offline-trip.v5'),
    producer: z.literal('family-web/complete-trip-v5'),
    data: completeTripV5DataSchema,
    capabilities: completeTripEnvelopeBase.shape.capabilities.extend({
      coldRead: z.literal(true),
      coherentStays: z.literal(true),
      nativeStays: z.literal(false),
      exactExpenses: z.literal(true),
    }),
    access: z
      .object({ policy: z.literal('recent-read-only-v1'), checkedAt: z.number().int().nonnegative().safe() })
      .strict(),
  })
  .strict();
export type CompleteTripV5Data = z.infer<typeof completeTripV5DataSchema>;
export type CompleteTripV5 = z.infer<typeof completeTripV5Schema>;
function compatible(data: CompleteTripV5Data) {
  const { expenses, ...other } = data;
  return { ...other, companions: { ...other.companions, ...expenseSnapshotCompanions(expenses) } };
}
export function deriveCompleteTripV5(data: CompleteTripV5Data) {
  return deriveCompleteTripV4(compatible(data));
}
export async function checkedCompleteTripV5Data(raw: unknown, scope: CompleteTripV4Expected['scope']) {
  const data = completeTripV5DataSchema.parse(raw),
    e = data.expenses;
  if (canonicalTripJson(data) !== canonicalTripJson(raw)) throw new Error('Lossy complete Trip v5 data');
  if (
    ['trip_id', 'user_id', 'family_id', 'person_id', 'layer'].some(
      (k) => e.scope[k as 'trip_id'] !== scope[k as 'trip_id']
    ) ||
    e.trip_revision !== data.core.trip_revision ||
    (e.trip_currency_code ?? 'USD') !== data.header.currency
  )
    throw new Error('Mixed expense/core owner, Trip revision or currency');
  const v4 = compatible(data),
    validated = await checkedCoherentTripData(v4, scope);
  return { data, v4, derived: validated.derived };
}
export function completeTripV5Revisions(
  d: CompleteTripV5Data,
  v4: ReturnType<typeof compatible>,
  derived: ReturnType<typeof deriveCompleteTripV4>
) {
  const old = coherentTripRevisions(v4, derived);
  const { companions: _legacy, ...unversioned } = old.ancillary.unversioned;
  return {
    ...old,
    version: 5,
    consistency: {
      ...old.consistency,
      expenses: 'single-MVCC-expenses; matched-Trip-revision; independently-read-core',
    },
    expenses: {
      collection: d.expenses.collection_revision,
      rows: d.expenses.entries.map((e) => [e.state.id, e.state.expense_revision]),
      counts: d.expenses.counts,
    },
    ancillary: {
      ...old.ancillary,
      unversioned: {
        ...unversioned,
        companions: {
          evidence: 'stable-exact-count-ranges',
          counts: Object.fromEntries(Object.entries(d.companions).map(([k, v]) => [k, v.length])),
        },
      },
    },
  };
}
export async function serializeCompleteTripV5(c: CompleteTripV4Capture): Promise<CompleteTripV5> {
  boundCompleteTrip(c);
  const { data, v4, derived } = await checkedCompleteTripV5Data(c.data, c.scope);
  const body = {
    format: 'family.offline-trip.v5' as const,
    producer: 'family-web/complete-trip-v5' as const,
    generation: crypto.randomUUID(),
    source: c.source,
    scope: c.scope,
    ownership: c.ownership,
    capturedAt: c.capturedAt,
    verifiedAt: c.verifiedAt,
    expiresAt: c.capturedAt + 900000,
    capabilities: {
      coldRead: true as const,
      writes: false as const,
      tags: false as const,
      mediaBytes: false as const,
      coherentStays: true as const,
      nativeStays: false as const,
      exactExpenses: true as const,
    },
    access: { policy: 'recent-read-only-v1' as const, checkedAt: c.verifiedAt },
    data,
    bindings: coherentTripBindings(v4, derived),
    revisions: completeTripV5Revisions(data, v4, derived),
    manifests: await completeTripManifests(data),
    media: completeTripMediaManifest(derived),
  };
  return parseCompleteTripV5({ ...body, digest: (await hashCompleteTrip(body)).sha256 }, { ...c, now: c.verifiedAt });
}
export async function parseCompleteTripV5(raw: unknown, expected: CompleteTripV4Expected): Promise<CompleteTripV5> {
  const input = boundCompleteTrip(raw),
    e = completeTripV5Schema.parse(input);
  if (canonicalTripJson(e) !== canonicalTripJson(input)) throw new Error('Lossy complete Trip v5 envelope');
  checkCoherentTripOwnership(e, expected);
  const { digest, ...body } = e;
  if (digest !== (await hashCompleteTrip(body)).sha256) throw new Error('Invalid complete Trip v5 digest');
  const { data, v4, derived } = await checkedCompleteTripV5Data(e.data, expected.scope);
  for (const [actual, wanted] of [
    [e.bindings, coherentTripBindings(v4, derived)],
    [e.revisions, completeTripV5Revisions(data, v4, derived)],
    [e.manifests, await completeTripManifests(data)],
    [e.media, completeTripMediaManifest(derived)],
  ])
    if (canonicalTripJson(actual) !== canonicalTripJson(wanted)) throw new Error('Invalid complete Trip v5 manifest');
  return e;
}

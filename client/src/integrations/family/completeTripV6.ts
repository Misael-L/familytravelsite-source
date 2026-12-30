import { z } from 'zod';
import {
  canonicalTripJson,
  completeTripManifests,
  completeTripMediaManifest,
  hashCompleteTrip,
} from './completeTripSnapshot';
import {
  boundCompleteTrip,
  checkCoherentTripOwnership,
  coherentTripBindings,
  type CompleteTripV4Capture,
  type CompleteTripV4Expected,
} from './completeTripV4';
import {
  checkedCompleteTripV5Data,
  completeTripV5DataSchema,
  completeTripV5Revisions,
  completeTripV5Schema,
  deriveCompleteTripV5,
  type CompleteTripV5Data,
} from './completeTripV5';
import { parseTripPeopleView, type TripPeopleView } from './tripPeopleContract';
const dataSchema = completeTripV5DataSchema
  .extend({
    companions: completeTripV5DataSchema.shape.companions.omit({ members: true }).strict(),
    people: z.unknown().transform((raw): TripPeopleView => {
      // The enclosing reader binds this validated scope to its expected owner below.
      const scope = (raw as TripPeopleView | null)?.scope;
      return parseTripPeopleView(raw, scope as TripPeopleView['scope']);
    }),
  })
  .strict();
const schema = completeTripV5Schema
  .extend({
    format: z.literal('family.offline-trip.v6'),
    producer: z.literal('family-web/complete-trip-v6'),
    data: dataSchema,
    capabilities: completeTripV5Schema.shape.capabilities.extend({ completePeople: z.literal(true) }),
  })
  .strict();
export type CompleteTripV6Data = z.infer<typeof dataSchema>;
export type CompleteTripV6 = z.infer<typeof schema>;
/** A temporary label index for existing module validation, never a saved second roster. */
export function completeTripV6Compatibility(data: CompleteTripV6Data): CompleteTripV5Data {
  const { people, ...other } = data;
  const labels = new Map(
    [...people.roster, ...people.directory, ...(people.owner ? [people.owner] : [])].map((row) => [row.person_id, row])
  );
  return {
    ...other,
    companions: {
      ...other.companions,
      members: [...labels.values()].map((row) => ({
        person_id: row.person_id,
        people: { display_name: row.display_name, color: row.color },
      })),
    },
  };
}
export const deriveCompleteTripV6 = (data: CompleteTripV6Data) =>
  deriveCompleteTripV5(completeTripV6Compatibility(data));
async function checked(raw: unknown, scope: CompleteTripV4Expected['scope']) {
  const data = dataSchema.parse(raw);
  if (canonicalTripJson(data) !== canonicalTripJson(raw)) throw new Error('Lossy complete Trip v6 data');
  const people = data.people;
  if (scope.layer !== 'published') throw new Error('Saved people require the published Trip.');
  parseTripPeopleView(people, { ...scope, layer: 'published', version: 1, session_id: data.expenses.scope.session_id });
  if (people.revision !== String(data.core.trip_revision)) throw new Error('Mixed people/core Trip revision');
  const validated = await checkedCompleteTripV5Data(completeTripV6Compatibility(data), scope);
  return { v4: validated.v4, derived: validated.derived, original: data }; // Validation does not replace the stored canonical data.
}
function metadata(value: Awaited<ReturnType<typeof checked>>) {
  const { original: data, v4, derived } = value;
  const old = completeTripV5Revisions(completeTripV6Compatibility(data), v4, derived);
  const { companions: _labels, ...unversioned } = old.ancillary.unversioned;
  return {
    bindings: coherentTripBindings(v4, derived),
    revisions: {
      ...old,
      version: 6,
      consistency: {
        ...old.consistency,
        people: 'single-MVCC-people; matched-Trip-revision-and-Auth-session; independently-read-core',
      },
      people: {
        revision: data.people.revision,
        roster: data.people.roster.length,
        directory: data.people.directory.length,
      },
      ancillary: {
        ...old.ancillary,
        unversioned: {
          ...unversioned,
          companions: {
            evidence: 'stable-exact-count-ranges',
            counts: Object.fromEntries(Object.entries(data.companions).map(([key, rows]) => [key, rows.length])),
          },
        },
      },
    },
    media: completeTripMediaManifest(derived),
  };
}
export async function serializeCompleteTripV6(c: CompleteTripV4Capture): Promise<CompleteTripV6> {
  boundCompleteTrip(c);
  const value = await checked(c.data, c.scope),
    data = value.original;
  const body = {
    format: 'family.offline-trip.v6' as const,
    producer: 'family-web/complete-trip-v6' as const,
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
      completePeople: true as const,
    },
    access: { policy: 'recent-read-only-v1' as const, checkedAt: c.verifiedAt },
    data,
    ...metadata(value),
    manifests: await completeTripManifests(data),
  };
  return parseCompleteTripV6({ ...body, digest: (await hashCompleteTrip(body)).sha256 }, { ...c, now: c.verifiedAt });
}
export async function parseCompleteTripV6(raw: unknown, expected: CompleteTripV4Expected): Promise<CompleteTripV6> {
  const input = boundCompleteTrip(raw),
    e = schema.parse(input);
  if (canonicalTripJson(e) !== canonicalTripJson(input)) throw new Error('Lossy complete Trip v6 envelope');
  checkCoherentTripOwnership(e, expected);
  const { digest, ...body } = e;
  if (digest !== (await hashCompleteTrip(body)).sha256) throw new Error('Invalid complete Trip v6 digest');
  const value = await checked(e.data, expected.scope),
    wanted = metadata(value);
  for (const [actual, required] of [
    [e.bindings, wanted.bindings],
    [e.revisions, wanted.revisions],
    [e.media, wanted.media],
    [e.manifests, await completeTripManifests(value.original)],
  ])
    if (canonicalTripJson(actual) !== canonicalTripJson(required)) throw new Error('Invalid complete Trip v6 manifest');
  return e;
}

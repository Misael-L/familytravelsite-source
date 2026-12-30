import { z } from 'zod';
import { bookingCreationScope } from './bookingCreationContract';
import { locationId } from './planLocationContract';
const person = z
  .object({
    person_id: locationId,
    roster_id: locationId.nullable(),
    display_name: z.string().max(1048576),
    color: z.string().max(1048576).nullable(),
    kind: z.enum(['family_person', 'trip_guest']),
    archived: z.boolean(),
    is_active: z.boolean(),
    selectable: z.boolean(),
    owner_eligible: z.boolean(),
  })
  .strict();
const view = z
  .object({
    format: z.literal('family.trip-people-view.v1'),
    scope: bookingCreationScope,
    revision: z
      .string()
      .regex(/^[1-9][0-9]{0,18}$/)
      .refine((v) => BigInt(v) <= 9223372036854775807n),
    roster: z.array(person).max(2000),
    directory: z.array(person).max(2000),
    owner: person.nullable(),
    ownership: z
      .object({
        person_id: locationId.nullable(),
        source: z.enum(['explicit', 'creator_default', 'unassigned']),
        creator_person_id: locationId.nullable(),
      })
      .strict(),
    authority: z.object({ manage: z.boolean() }).strict(),
    admission: z.object({ management_commands: z.literal(false), native_controls: z.literal(false) }).strict(),
  })
  .strict();
export type TripPeopleView = z.infer<typeof view>;
export type TripPeopleScope = TripPeopleView['scope'];
function fail(): never {
  throw new Error('The original Trip people view changed or is incomplete.');
}
function checkPerson(row: z.infer<typeof person>) {
  if (
    row.selectable !== (row.is_active && !row.archived) ||
    (row.roster_id === null && row.is_active) ||
    (row.kind === 'trip_guest' && (row.roster_id === null || row.owner_eligible)) ||
    (row.archived && row.owner_eligible)
  )
    fail();
}
function checkPeople(p: TripPeopleView) {
  const roster = new Map(p.roster.map((v) => [v.person_id, v]));
  const directory = new Map(p.directory.map((v) => [v.person_id, v]));
  if (
    roster.size !== p.roster.length ||
    directory.size !== p.directory.length ||
    new Set(p.roster.map((v) => v.roster_id)).size !== p.roster.length
  )
    fail();
  const people = new Map<string, z.infer<typeof person>>();
  for (const row of [...p.roster, ...p.directory, ...(p.owner ? [p.owner] : [])]) {
    checkPerson(row);
    const previous = people.get(row.person_id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(row)) fail();
    people.set(row.person_id, row);
  }
  if (
    people.size > 2000 ||
    p.roster.some((v) => v.roster_id === null) ||
    p.directory.some((v) => v.kind !== 'family_person' || v.archived)
  )
    fail();
  for (const row of people.values()) {
    if (row.kind === 'family_person' && !row.archived && !directory.has(row.person_id)) fail();
    if (row.roster_id !== null && !roster.has(row.person_id)) fail();
  }
}
function checkOwnership(p: TripPeopleView) {
  if (
    (p.owner?.person_id ?? null) !== p.ownership.person_id ||
    (p.ownership.source === 'unassigned' && (p.owner !== null || p.ownership.creator_person_id !== null)) ||
    (p.ownership.source !== 'unassigned' && p.owner === null) ||
    (p.ownership.source === 'creator_default' && p.ownership.person_id !== p.ownership.creator_person_id) ||
    p.owner?.kind === 'trip_guest'
  )
    fail();
}
export function parseTripPeopleView(raw: unknown, expected: TripPeopleScope): TripPeopleView {
  const p = view.parse(raw),
    scope = bookingCreationScope.parse(expected);
  if (Object.keys(scope).some((k) => p.scope[k as keyof typeof scope] !== scope[k as keyof typeof scope])) fail();
  if (new TextEncoder().encode(JSON.stringify(p)).length > 2097152) fail();
  checkPeople(p);
  checkOwnership(p);
  return p;
}
/** Presentation IDs retain canonical Person identity; names never select a subject. */
export function projectTripPeople(p: TripPeopleView, register: (person: string) => number) {
  const member = (r: z.infer<typeof person>) => ({
    id: register(r.person_id),
    username: r.display_name,
    color: r.color,
    is_guest: r.kind === 'trip_guest',
    is_active: r.is_active,
    selectable: r.selectable,
    owner_eligible: r.owner_eligible,
  });
  return {
    owner: p.owner ? member(p.owner) : undefined,
    members: p.roster.filter((v) => v.person_id !== p.owner?.person_id).map(member),
    directory: p.directory.map(member),
    management_enabled: false as const,
  };
}

/** All retained travelers, including a rostered owner. Directory membership alone never means participation. */
export function projectTripPeopleRoster(p: TripPeopleView, register: (person: string) => number) {
  const projected = projectTripPeople(p, register),
    people = new Map([...projected.members, ...(projected.owner ? [projected.owner] : [])].map((row) => [row.id, row]));
  return p.roster.map((row) => {
    const value = people.get(register(row.person_id));
    if (!value) throw new Error('Incomplete Trip people projection');
    return value;
  });
}

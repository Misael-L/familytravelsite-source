import { expect, it } from 'vitest';
import { peopleTripCapture } from '../../../tests/helpers/familyCompleteTripV6';
import { projectCompleteTrip } from './completeTripProjection';
import { canonicalTripJson, hashCompleteTrip, parseCompleteTrip } from './completeTripSnapshot';
import { parseCompleteTripV4 } from './completeTripV4';
import { parseCompleteTripV5 } from './completeTripV5';
import { parseCompleteTripV6, serializeCompleteTripV6, type CompleteTripV6 } from './completeTripV6';
import { projectTripPeople } from './tripPeopleContract';
function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error('Missing fixture observation');
  return value;
}
async function sign(e: CompleteTripV6) {
  const { digest: _d, ...body } = e;
  e.digest = (await hashCompleteTrip(body)).sha256;
  return e;
}
it('round trips one explicit roster with same-name child/guest and nonparticipating owner without duplicate member labels', async () => {
  const c = peopleTripCapture(),
    e = await serializeCompleteTripV6(c);
  expect((await parseCompleteTripV6(JSON.stringify(e), { ...c, now: c.verifiedAt })).data).toEqual(c.data);
  expect(e.data.companions).not.toHaveProperty('members');
  expect(e.capabilities).toMatchObject({ completePeople: true, writes: false, nativeStays: false, mediaBytes: false });
  expect(e.revisions).toMatchObject({ version: 6, people: { revision: c.data.people.revision } });
  for (const row of [...c.data.people.roster, ...c.data.people.directory])
    expect(e.bindings.some((b) => b.kind === 'person' && b.uuid === row.person_id)).toBe(true);
  const p = await projectCompleteTrip(e, () => {}),
    roster = projectTripPeople(e.data.people, (id) => p.ids.register('person', id));
  expect(roster.owner).toMatchObject({ selectable: false, is_active: false });
  const same = p.bundle.members.filter((r) => r.username === 'Same name');
  expect(same).toHaveLength(2);
  expect(new Set(same.map((r) => r.id)).size).toBe(2);
  expect(same).toEqual([
    expect.objectContaining({ is_guest: false, is_active: true, selectable: true }),
    expect.objectContaining({ is_guest: true, is_active: false, selectable: false }),
  ]);
  expect(p.bundle.members.some((r) => r.id === roster.owner?.id)).toBe(false);
  expect(p.bundle.familyTripPeopleSnapshot).toEqual(c.data.people);
  expect(p.bundle.familyExpenseSnapshot).toEqual(c.data.expenses);
});
it.each([parseCompleteTrip, parseCompleteTripV4, parseCompleteTripV5])(
  'older parser refuses V6 without deleting or reinterpreting it',
  async (parse) => {
    const c = peopleTripCapture(),
      e = await serializeCompleteTripV6(c),
      before = canonicalTripJson(e);
    await expect(parse(e, { ...c, now: c.verifiedAt })).rejects.toThrow();
    expect(canonicalTripJson(e)).toBe(before);
  }
);
it.each([
  'revision',
  'session',
  'family',
  'person',
  'user',
  'trip',
  'layer',
  'duplicate-roster',
  'missing-roster',
  'duplicate-labels',
  'guest-owner',
  'inactive-selectable',
  'unknown-people',
  'unknown-data',
])('refuses incoherent %s before saving', async (field) => {
  const c = peopleTripCapture(),
    p = c.data.people;
  if (field === 'revision') p.revision = String(Number(p.revision) + 1);
  if (field === 'session') p.scope.session_id = crypto.randomUUID();
  if (['family', 'person', 'user', 'trip'].includes(field))
    (p.scope as Record<string, unknown>)[field + '_id'] = crypto.randomUUID();
  if (field === 'layer') p.scope.layer = 'myDraft' as never;
  if (field === 'duplicate-roster') p.roster.push(p.roster[0]);
  if (field === 'missing-roster') p.roster.splice(0, 1);
  if (field === 'duplicate-labels') Object.assign(c.data.companions, { members: [] });
  if (field === 'guest-owner') p.owner = required(p.roster.find((r) => r.kind === 'trip_guest'));
  if (field === 'inactive-selectable') required(p.roster.find((r) => r.kind === 'trip_guest')).selectable = true;
  if (field === 'unknown-people') Object.assign(p, { email: 'peer@fixture.invalid' });
  if (field === 'unknown-data') Object.assign(c.data, { legacy: true });
  await expect(serializeCompleteTripV6(c)).rejects.toThrow();
});
it.each(['digest', 'bindings', 'revisions', 'manifests', 'media', 'labels'] as const)(
  'refuses altered %s even after body rehash',
  async (field) => {
    const c = peopleTripCapture(),
      e = await serializeCompleteTripV6(c);
    if (field === 'digest') e.digest = '0'.repeat(64);
    if (field === 'bindings') e.bindings = [];
    if (field === 'revisions' || field === 'manifests') e[field] = {};
    if (field === 'media') e.media = [];
    if (field === 'labels')
      required(e.data.people.roster.find((r) => r.kind === 'trip_guest')).display_name = 'changed';
    if (field !== 'digest') await sign(e);
    await expect(parseCompleteTripV6(e, { ...c, now: c.verifiedAt })).rejects.toThrow();
  }
);
it.each(['source', 'family', 'ownerGeneration', 'tripGeneration', 'expired', 'future'])(
  'refuses changed %s ownership/freshness',
  async (field) => {
    const c = peopleTripCapture(),
      e = await serializeCompleteTripV6(c),
      x = { ...c, scope: { ...c.scope }, ownership: { ...c.ownership }, now: c.verifiedAt };
    if (field === 'source') x.source = 'https://foreign.invalid';
    if (field === 'family') x.scope.family_id = crypto.randomUUID();
    if (field === 'ownerGeneration' || field === 'tripGeneration') x.ownership[field] = crypto.randomUUID();
    if (field === 'expired') x.now += 900001;
    if (field === 'future') x.now -= 1;
    await expect(parseCompleteTripV6(e, x)).rejects.toThrow();
  }
);

it('includes a retained owner in the traveler roster only when the explicit roster contains that Person', async () => {
  const c = peopleTripCapture(),
    p = c.data.people;
  required(p.owner).roster_id = crypto.randomUUID();
  p.roster.push(structuredClone(required(p.owner)));
  const directory = p.directory.findIndex((r) => r.person_id === required(p.owner).person_id);
  p.directory[directory] = structuredClone(required(p.owner));
  const e = await serializeCompleteTripV6(c),
    projected = await projectCompleteTrip(e, () => {});
  expect(
    projected.bundle.members.filter((row) => row.id === projected.ids.register('person', required(p.owner).person_id))
  ).toEqual([expect.objectContaining({ is_active: false, selectable: false, owner_eligible: true })]);
});

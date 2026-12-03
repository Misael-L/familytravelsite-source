import { expect, it } from 'vitest';
import packets from '../../../tests/helpers/fixtures/bookingUnits.json';
import {
  bookingUnitCommand,
  bookingUnitContext,
  bookingUnitIntent,
  bookingUnitOutcome,
  bookingUnitReceipt,
  checkedBookingUnitOutcome,
} from './bookingUnitContract';
import { checkedCompletePlannerView, completePlannerView } from './completePlannerContract';
import { bookingTravelerPresentation, projectCompleteReservations } from './completePlannerProjection';
import { FamilyIdentityRegistry } from './identity';
import { nativeBookingBaseline } from './nativeBookingDetails';
import { nativeBookingUnitFields, nativeBookingUnitPeople } from './nativeBookingUnit';
import { FamilyViews } from './views';

// Captured from owned schema213 Auth/REST. Synthetic UUIDs are remapped, sets
// re-sorted. Server observation hashes remain opaque observations, never recomputed by a form.
const clone = () => structuredClone(packets);
const check = (v = clone().view) => checkedCompletePlannerView(v, { ...v.planner.scope, layer: 'published' });
const intent = () =>
  bookingUnitIntent.parse({
    format: 'family.booking-unit-intent.v1',
    source_url: 'https://source.example.test',
    command: clone().command,
  });

it('accepts actual server context/command/receipt/outcome without dropping fields', () => {
  expect(bookingUnitContext.parse(packets.context)).toEqual(packets.context);
  expect(bookingUnitCommand.parse(packets.command)).toEqual(packets.command);
  expect(bookingUnitReceipt.parse(packets.receipt)).toEqual(packets.receipt);
  expect(checkedBookingUnitOutcome(intent(), packets.outcome)).toEqual(packets.outcome);
});
it.each(['files', 'cost', 'metadata', 'place_id', 'endpoints'])('refuses unsupported booking companion %s', (key) => {
  const p = clone().command;
  (p.booking as Record<string, unknown>)[key] = [];
  expect(bookingUnitCommand.safeParse(p).success).toBe(false);
});
it.each([
  [
    'reused operation',
    (p: ReturnType<typeof clone>['command']) => {
      p.operation_id = p.reservation_id;
    },
  ],
  [
    'duplicate person',
    (p: ReturnType<typeof clone>['command']) => {
      p.travelers.push(p.travelers[0]);
    },
  ],
  [
    'invalid person',
    (p: ReturnType<typeof clone>['command']) => {
      p.travelers = ['not-a-person'];
    },
  ],
  [
    'nullable selection',
    (p: ReturnType<typeof clone>['command']) => {
      p.travelers = null;
    },
  ],
  [
    'non-published layer',
    (p: ReturnType<typeof clone>['command']) => {
      p.scope.layer = 'draft';
    },
  ],
  [
    'unsafe revision',
    (p: ReturnType<typeof clone>['command']) => {
      p.observation.trip_revision = Number.MAX_SAFE_INTEGER + 1;
    },
  ],
  [
    'unknown field',
    (p: ReturnType<typeof clone>['command']) => {
      Object.assign(p, { partial: true });
    },
  ],
  [
    'invalid URL',
    (p: ReturnType<typeof clone>['command']) => {
      Object.assign(p.booking, { url: 'javascript:alert(1)' });
    },
  ],
  [
    'multibyte field bound',
    (p: ReturnType<typeof clone>['command']) => {
      Object.assign(p.booking, { title: '旅'.repeat(2000) });
    },
  ],
])('refuses malformed original: %s', (_label, change) => {
  const p = clone().command;
  change(p);
  expect(bookingUnitCommand.safeParse(p).success).toBe(false);
});
it('requires distinct sorted Person identities, including an explicit empty array', () => {
  const p = clone().command;
  p.travelers = clone().context.roster.slice().reverse();
  expect(bookingUnitCommand.safeParse(p).success).toBe(false);
  p.travelers = [];
  expect(bookingUnitCommand.parse(p).travelers).toEqual([]);
});
it.each(['reservation_id', 'trip_id'])('refuses a context whose observed record has another %s', (key) => {
  const c = clone().context;
  if (key === 'reservation_id') c.state.booking.record.id = c.scope.family_id;
  else c.state.booking.record.trip_id = c.scope.family_id;
  expect(bookingUnitContext.safeParse(c).success).toBe(false);
});
it('requires null state for creation and present state for update', () => {
  const c = clone().context;
  c.state = null;
  expect(bookingUnitContext.safeParse(c).success).toBe(false);
  c.action = 'create';
  expect(bookingUnitContext.parse(c).state).toBeNull();
});
it.each(['operation_id', 'reservation_id', 'trip_id'])('refuses a receipt with another %s', (key) => {
  const o = clone().outcome;
  Reflect.set(o.acknowledgement, key, o.current_scope.family_id);
  expect(bookingUnitOutcome.safeParse(o).success).toBe(false);
});
it('binds parsed outcome to the dispatched actor and action', () => {
  const p = intent();
  p.command.scope.person_id = p.command.scope.family_id;
  expect(() => checkedBookingUnitOutcome(p, packets.outcome)).toThrow('another original');
});
it('keeps durable proposal submission distinct from a published booking', () => {
  const o = clone().outcome;
  o.status = o.acknowledgement.status = 'proposed';
  o.acknowledgement.changed = false;
  expect(() => checkedBookingUnitOutcome(intent(), o)).toThrow('another original');
  const proposed = intent();
  proposed.command.publication = 'propose';
  expect(checkedBookingUnitOutcome(proposed, o).status).toBe('proposed');
  o.acknowledgement.changed = true;
  expect(bookingUnitOutcome.safeParse(o).success).toBe(false);
});
it('accepts only a pure unknown read or a bound terminal cancellation', () => {
  const o = clone().outcome;
  o.status = 'unknown';
  expect(bookingUnitOutcome.safeParse(o).success).toBe(false);
  o.acknowledgement = null;
  expect(bookingUnitOutcome.parse(o).status).toBe('unknown');
  o.status = 'cancelled';
  expect(bookingUnitOutcome.parse(o).acknowledgement).toBeNull();
});
it('accepts the allocation-coherent SQL view, with all old embedded contracts checked', async () => {
  const result = await check();
  expect(result.view).toEqual(packets.view);
  expect(completePlannerView.safeParse(packets.view).success).toBe(false);
});
it.each([
  [
    'missing booking allocation',
    (v: ReturnType<typeof clone>['view']) => {
      v.booking_allocations = [];
    },
  ],
  [
    'duplicate booking allocation',
    (v: ReturnType<typeof clone>['view']) => {
      v.booking_allocations.push(v.booking_allocations[0]);
    },
  ],
  [
    'foreign booking allocation',
    (v: ReturnType<typeof clone>['view']) => {
      v.booking_allocations[0].reservation_id = v.scope.family_id;
    },
  ],
  [
    'duplicate roster identity',
    (v: ReturnType<typeof clone>['view']) => {
      v.booking_roster.push(v.booking_roster[0]);
    },
  ],
  [
    'unbound person',
    (v: ReturnType<typeof clone>['view']) => {
      v.booking_allocations[0].person_ids = [v.scope.family_id];
    },
  ],
  [
    'duplicate person',
    (v: ReturnType<typeof clone>['view']) => {
      v.booking_allocations[0].person_ids.push(v.booking_allocations[0].person_ids[0]);
    },
  ],
  [
    'booking/party revision split',
    (v: ReturnType<typeof clone>['view']) => {
      v.revision++;
    },
  ],
  [
    'unknown allocation field',
    (v: ReturnType<typeof clone>['view']) => {
      Object.assign(v.booking_allocations[0], { all_people: true });
    },
  ],
])('refuses an incomplete allocation read: %s', async (_label, alter) => {
  const v = clone().view;
  alter(v);
  await expect(check(v)).rejects.toThrow();
});
it('projects the canonical Person key for guests without guessing an Auth user', async () => {
  const checked = await check(),
    ids = new FamilyIdentityRegistry(packets.context.scope.family_id);
  const [r] = projectCompleteReservations(checked, new FamilyViews(ids));
  const guest = packets.view.booking_roster.find((p) => p.is_guest);
  if (!guest) throw new Error('Owned guest fixture required');
  expect(r.travelers).toEqual([
    { user_id: ids.register('person', guest.person_id), username: guest.display_name, is_guest: 1 },
  ]);
  expect(r.family_booking_allocation.trip_revision).toBe(packets.view.revision);
});
it('does not interpret an empty allocation as everyone in the Family', async () => {
  const v = clone().view;
  v.booking_allocations[0].person_ids = [];
  const checked = await check(v);
  expect(
    projectCompleteReservations(
      checked,
      new FamilyViews(new FamilyIdentityRegistry(packets.context.scope.family_id))
    )[0].travelers
  ).toEqual([]);
});
it('matches signed avatar presentation by Person key while preserving canonical names', async () => {
  const checked = await check(),
    ids = new FamilyIdentityRegistry(packets.context.scope.family_id);
  const rows = projectCompleteReservations(checked, new FamilyViews(ids)),
    person = rows[0].travelers[0];
  const [r] = bookingTravelerPresentation(rows, [
    { id: person.user_id, username: 'Other presentation name', avatar_url: 'https://media.example.test/signed-avatar' },
  ]);
  expect(r.travelers[0]).toEqual({
    ...person,
    avatar: undefined,
    avatar_url: 'https://media.example.test/signed-avatar',
  });
  expect(r.travelers[0].username).toBe(person.username);
});
it('converts native selections with the person namespace and requires observed membership', () => {
  const ids = new FamilyIdentityRegistry(packets.context.scope.family_id),
    people = clone().context.roster;
  const native = people.map((p) => ids.register('person', p));
  expect(nativeBookingUnitPeople(ids, native.slice().reverse(), people)).toEqual(people);
  expect(nativeBookingUnitPeople(ids, [], people)).toEqual([]);
  expect(() => nativeBookingUnitPeople(ids, [native[0], native[0]], people)).toThrow();
  expect(() => nativeBookingUnitPeople(ids, [ids.register('auth', people[0])], people)).toThrow();
  expect(() => nativeBookingUnitPeople(ids, native, [])).toThrow();
});
it('allows explicit travelers with supported ordinary fields, refusing every other companion', async () => {
  const ids = new FamilyIdentityRegistry(packets.context.scope.family_id),
    [original] = projectCompleteReservations(await check(), new FamilyViews(ids));
  const request = { tripId: original.trip_id, original, accommodations: [], places: [], withCheckInEnd: true };
  const data = { ...nativeBookingBaseline(original, request), notes: 'Independent edited notes' };
  const c = bookingUnitContext.parse(packets.context);
  expect(nativeBookingUnitFields(c, request, data, ['travelers'])).toEqual({ notes: 'Independent edited notes' });
  for (const effect of ['files', 'cost', 'importing'])
    expect(() => nativeBookingUnitFields(c, request, data, [effect])).toThrow();
  expect(() => nativeBookingUnitFields(c, request, { ...data, location: 'Unqualified location change' }, [])).toThrow();
});

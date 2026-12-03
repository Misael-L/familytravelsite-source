import { expect, it } from 'vitest';
import wire from '../../../tests/helpers/fixtures/bookingConversionTransfer.json';
import { bookingConversionCopyExport, checkedBookingConversionExport } from './bookingConversionExportContract';
import {
  checkedCompletePlannerView,
  completeConversionBookingPlannerView,
  completeHotelBookingPlannerView,
} from './completePlannerContract';
import { projectCompleteReservations } from './completePlannerProjection';
import { FamilyIdentityRegistry } from './identity';
import { FamilyViews } from './views';

const observed: Record<string, unknown> = wire;
const fixture = (name = 'converted') => completeConversionBookingPlannerView.parse(structuredClone(observed[name]));
type View = ReturnType<typeof fixture>;
const eventRow = (v: View) => {
  const row = v.booking_conversion_provenance.find((e) => e.events.length);
  if (!row) throw new Error('Actual conversion history required');
  return row;
};
const check = (v: View) => checkedCompletePlannerView(v, v.planner.scope);
for (const [name, raw] of Object.entries(observed)) {
  if (raw && typeof raw === 'object' && 'format' in raw && raw.format === 'family.complete-planner-view.v6')
    it(`validates complete actual API ${name}`, async () => {
      const v = fixture(name);
      expect((await check(v)).view).toEqual(raw);
      expect(completeHotelBookingPlannerView.safeParse(raw).success).toBe(false);
    });
  if (raw && typeof raw === 'object' && 'format' in raw && raw.format === 'family.booking-conversion-export.v1')
    it(`verifies actual producer ${name} through the worker JSON/TextEncoder path`, async () => {
      const exported = JSON.parse(new TextDecoder().decode(new TextEncoder().encode(JSON.stringify(raw))));
      expect(await checkedBookingConversionExport(exported)).toEqual(raw);
    });
}
it.each<[string, (v: View) => void]>([
  [
    'missing registry entry',
    (v) => {
      v.booking_conversion_provenance.pop();
    },
  ],
  [
    'wrong registry count',
    (v) => {
      v.booking_conversion_provenance_count++;
    },
  ],
  [
    'duplicate registry',
    (v) => {
      v.booking_conversion_provenance.push(structuredClone(v.booking_conversion_provenance[0]));
      v.booking_conversion_provenance_count++;
    },
  ],
  [
    'missing event',
    (v) => {
      eventRow(v).events.pop();
    },
  ],
  [
    'changed sequence',
    (v) => {
      eventRow(v).events[0].sequence++;
    },
  ],
  [
    'duplicate operation',
    (v) => {
      const e = eventRow(v).events;
      e[1].operation_id = e[0].operation_id;
    },
  ],
  [
    'wrong active state',
    (v) => {
      eventRow(v).state = 'deleted';
    },
  ],
  [
    'wrong event direction',
    (v) => {
      eventRow(v).events[0].to_type = eventRow(v).events[0].from_type;
    },
  ],
  [
    'missing count marker',
    (v) => {
      delete v.transport.booking_view.bookings[0].record.booking_conversion_history_count;
    },
  ],
  [
    'missing copy marker',
    (v) => {
      delete v.transport.booking_view.bookings[0].record.booking_conversion_copy_retained;
    },
  ],
  [
    'fake copy marker',
    (v) => {
      v.transport.booking_view.bookings[0].record.booking_conversion_copy_retained = true;
    },
  ],
])('refuses incomplete conversion read: %s', async (_label, mutate) => {
  const v = fixture();
  mutate(v);
  await expect(check(v)).rejects.toThrow();
});
it('retains deleted history and hidden source references without fabricating current bookings', async () => {
  expect(fixture('deleted').booking_conversion_provenance.some((r) => r.state === 'deleted')).toBe(true);
  const v = fixture('hidden_source');
  expect(v.booking_conversion_provenance.some((r) => r.copy_origin?.source === null)).toBe(true);
  expect((await check(v)).view).toEqual(v);
});
it('refuses a copy source that points at the current Trip', async () => {
  const v = fixture('copy'),
    row = v.booking_conversion_provenance.find((r) => r.copy_origin?.source);
  if (!row?.copy_origin?.source) throw new Error('Actual copied source required');
  row.copy_origin.source.trip_id = v.scope.trip_id;
  await expect(check(v)).rejects.toThrow();
});
it('keeps authoritative portable number text intact', async () => {
  const entry = await checkedBookingConversionExport(observed.portable);
  expect(entry.before.json).toContain('9007199254740993');
  expect(entry.before.policy.exact_original).toBe(false);
});
it('refuses portable hash changes, owner changes and weakened policies', async () => {
  const original = await checkedBookingConversionExport(observed.portable);
  await expect(
    checkedBookingConversionExport({ ...original, before: { ...original.before, sha256: '0'.repeat(64) } })
  ).rejects.toThrow();
  await expect(checkedBookingConversionExport({ ...original, trip_id: original.operation_id })).rejects.toThrow();
  await expect(
    checkedBookingConversionExport({
      ...original,
      before: { ...original.before, policy: { ...original.before.policy, protected_fields: [] } },
    })
  ).rejects.toThrow();
  await expect(
    checkedBookingConversionExport({
      ...original,
      before: { ...original.before, policy: { ...original.before.policy, exact_original: true } },
    })
  ).rejects.toThrow();
});
it('detects protected fields and orphan allocations even with a matching portable checksum', async () => {
  const original = await checkedBookingConversionExport(observed.portable);
  for (const patch of ['secret', 'orphan']) {
    const p = structuredClone(original),
      value = JSON.parse(p.before.json);
    if (patch === 'secret') value.reservation.metadata = { actor_session_id: 'Synthetic private binding' };
    else value.expense_shares = [{ expense_id: p.operation_id }];
    p.before.json = JSON.stringify(value);
    p.before.sha256 = Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(p.before.json))),
      (b) => b.toString(16).padStart(2, '0')
    ).join('');
    await expect(checkedBookingConversionExport(p)).rejects.toThrow();
  }
});
it('refuses copy export source self-reference and private actor bindings', () => {
  const v = fixture('copy'),
    row = v.booking_conversion_provenance.find((r) => r.copy_origin?.source);
  const entry = {
    format: 'family.booking-conversion-copy-export.v1',
    trip_id: v.scope.trip_id,
    reservation_id: row?.reservation_id,
    ...row?.copy_origin,
  };
  expect(bookingConversionCopyExport.safeParse(entry).success).toBe(true);
  expect(bookingConversionCopyExport.safeParse({ ...entry, actor_user_id: v.scope.user_id }).success).toBe(false);
  expect(
    bookingConversionCopyExport.safeParse({
      ...entry,
      source: { ...row?.copy_origin?.source, trip_id: v.scope.trip_id },
    }).success
  ).toBe(false);
});
for (const name of ['timed_hotel', 'manual_hotel', 'copied_hotel'])
  if (name in observed)
    it(`projects ${name} with exact hotel clocks and independent linked guidance`, async () => {
      const v = fixture(name),
        checked = await check(v),
        ids = new FamilyIdentityRegistry(v.scope.family_id);
      const projected = projectCompleteReservations(checked, new FamilyViews(ids));
      expect(projected.some((r) => r.family_hotel_booking)).toBe(true);
    });

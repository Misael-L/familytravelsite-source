import { describe, expect, it } from 'vitest';
import { bookingCreationCommand, bookingCreationContext, bookingCreationOutcome } from './bookingCreationContract';
const id = (n: number) => `f0210000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const scope = { version: 1, layer: 'published', trip_id: id(1), family_id: id(2), user_id: id(3), person_id: id(4), session_id: id(5) };
const command = () => ({
  format: 'family.booking-create.v1', operation_id: id(6), reservation_id: id(7), scope,
  observation: { trip_revision: 1 },
  booking: { type: 'restaurant', status: 'pending', title: 'Dinner', dates: { start_date: null, end_date: null } },
});
const outcome = () => ({
  format: 'family.booking-create-outcome.v1', trip_id: id(1), reservation_id: id(7), operation_id: id(6),
  status: 'unknown', current_scope: scope, acknowledgement: null,
});
describe('booking creation wire contract', () => {
  it('preserves an undated intent without manufacturing calendar dates or timestamps', () => {
    expect(bookingCreationCommand.parse(command())).toEqual(command());
  });
  it('accepts independent end-only civil dates and explicit nullable text', () => {
    const c = command();
    c.booking.dates.end_date = '2028-02-29';
    expect(bookingCreationCommand.parse({ ...c, booking: { ...c.booking, notes: null } }).booking.dates.start_date).toBeNull();
  });
  it.each(['files', 'travelers', 'cost', 'metadata', 'place_id', 'starts_at'])('refuses unsupported %s rather than dropping it', (field) => {
    const c = command();
    expect(bookingCreationCommand.safeParse({ ...c, booking: { ...c.booking, [field]: null } }).success).toBe(false);
  });
  it.each(['2027-02-29', '2027-04-01T00:00Z'])('refuses invalid or clock-bearing date %s', (end) => {
    const c = command(); c.booking.dates.end_date = end;
    expect(bookingCreationCommand.safeParse(c).success).toBe(false);
  });
  it('keeps the original authentication session and published scope mandatory', () => {
    const c = command();
    expect(bookingCreationCommand.safeParse({ ...c, scope: { ...scope, session_id: undefined } }).success).toBe(false);
    expect(bookingCreationCommand.safeParse({ ...c, scope: { ...scope, layer: 'myDraft' } }).success).toBe(false);
  });
  it('requires distinct durable identities and UTF-8 byte bounds', () => {
    const c = command();
    expect(bookingCreationCommand.safeParse({ ...c, operation_id: c.reservation_id }).success).toBe(false);
    expect(bookingCreationCommand.safeParse({ ...c, booking: { ...c.booking, title: 'あ'.repeat(1400) } }).success).toBe(false);
  });
  it('keeps context admission separate from native control activation', () => {
    const c = { format: 'family.booking-create-context.v1', scope, observation: { trip_revision: 1 }, admission: { create: true }, native_controls: false };
    expect(bookingCreationContext.parse(c)).toEqual(c);
    expect(bookingCreationContext.parse({ ...c, native_controls: true }).native_controls).toBe(true);
    expect(bookingCreationContext.safeParse({ ...c, native_controls: 'true' }).success).toBe(false);
  });
  it('refuses a successful outcome carrying another booking or a wrong trip scope', () => {
    const c = outcome();
    const receipt = { format: 'family.booking-create-receipt.v1', state: 'published', operation_id: id(6), trip_id: id(1), reservation_id: id(7), read_current_required: true };
    expect(bookingCreationOutcome.parse({ ...c, status: 'committed', acknowledgement: receipt }).status).toBe('committed');
    expect(bookingCreationOutcome.safeParse({ ...c, status: 'committed', acknowledgement: { ...receipt, reservation_id: id(90) } }).success).toBe(false);
    expect(bookingCreationOutcome.safeParse({ ...c, current_scope: { ...scope, trip_id: id(90) } }).success).toBe(false);
    expect(bookingCreationOutcome.safeParse({ ...c, acknowledgement: receipt }).success).toBe(false);
  });
});

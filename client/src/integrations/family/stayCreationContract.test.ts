import { describe, expect, it } from 'vitest';
import {
  stayCreationCommand,
  stayCreationContext,
  stayCreationOutcome,
  stayCreationReview,
} from './stayCreationContract';
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const scope = {
  version: 1,
  layer: 'published',
  trip_id: id(1),
  family_id: id(2),
  user_id: id(3),
  person_id: id(4),
  session_id: id(5),
};
const command = () => ({
  format: 'family.stay-create.v1',
  publication: 'direct',
  operation_id: id(6),
  scope,
  observation: { trip_revision: 1, location_sha256: 'a'.repeat(64) },
  stay: {
    id: id(7),
    location_id: id(8),
    dates: {
      kind: 'trip_days',
      arrival: { id: id(9), day_index: 1, civil_day: null },
      departure: { id: id(10), day_index: 3, civil_day: null },
    },
    check_in_time: null as string | null,
    check_in_window_end: null,
    check_out_time: null,
    check_in_window_end_day_offset: 0,
    time_zone: null,
    notes: 'Stay only',
  },
  booking: {
    id: id(11),
    title: 'Hotel',
    status: 'pending',
    dates: { start_date: null as string | null, end_date: null as string | null },
    notes: 'Booking only',
    confirmation_code: null,
    url: null,
  },
  arrival: { id: id(12), day_id: id(9) },
});
const receipt = (status: string) => ({
  format: 'family.stay-create-receipt.v1',
  operation_id: id(6),
  trip_id: id(1),
  stay_id: id(7),
  reservation_id: id(11),
  arrival_visit_id: id(12),
  status,
  read_current_required: true,
});
const outcome = (status: string, acknowledgement: unknown) => ({
  format: 'family.stay-create-outcome.v1',
  current_scope: scope,
  operation_id: id(6),
  trip_id: id(1),
  stay_id: id(7),
  status,
  acknowledgement,
});
describe('governed lodging creation originals', () => {
  it.each([undefined, 'automatic'])('requires explicit publication intent %s', (publication) => {
    expect(stayCreationCommand.safeParse({ ...command(), publication }).success).toBe(false);
  });
  it('preserves complete undated intent and independent notes', () =>
    expect(stayCreationCommand.parse(command())).toEqual(command()));
  it('allows deliberately absent companions', () => {
    const p = { ...command(), booking: null, arrival: null };
    expect(stayCreationCommand.parse(p)).toEqual(p);
  });
  it('keeps hotel dates independent of numbered stay days', () => {
    const p = command();
    p.booking.dates = { start_date: '2028-02-29', end_date: '2028-03-01' };
    expect(stayCreationCommand.parse(p)).toEqual(p);
  });
  it.each(['operation_id', 'stay', 'booking', 'arrival'])('refuses missing original %s', (key) => {
    const p: Record<string, unknown> = command();
    delete p[key];
    expect(stayCreationCommand.safeParse(p).success).toBe(false);
  });
  it.each(['stay', 'booking', 'arrival'] as const)('refuses child identity collision %s', (key) => {
    const p = command();
    p[key].id = p.operation_id;
    expect(stayCreationCommand.safeParse(p).success).toBe(false);
  });
  it.each(['24:00', '12:60', '12:30Z', '12:30:00.123'])('refuses unsupported stay clock %s', (value) => {
    const p = command();
    p.stay.check_in_time = value;
    expect(stayCreationCommand.safeParse(p).success).toBe(false);
  });
  it('requires original session and explicit published layer', () => {
    expect(stayCreationCommand.safeParse({ ...command(), scope: { ...scope, session_id: undefined } }).success).toBe(
      false
    );
    expect(stayCreationCommand.safeParse({ ...command(), scope: { ...scope, layer: 'myDraft' } }).success).toBe(false);
  });
  it('refuses unknown companion data instead of stripping', () => {
    expect(stayCreationCommand.safeParse({ ...command(), flight: {} }).success).toBe(false);
    expect(
      stayCreationCommand.safeParse({ ...command(), booking: { ...command().booking, seat: 'Dropped?' } }).success
    ).toBe(false);
  });
  it('bounds UTF8 stay text', () => {
    const p = command();
    p.stay.notes = '界'.repeat(7000);
    expect(stayCreationCommand.safeParse(p).success).toBe(false);
  });
  it('keeps native admission held', () => {
    const p = {
      format: 'family.stay-create-context.v1',
      scope,
      observation: command().observation,
      admission: { direct: true, propose: true },
      native_controls: false,
    };
    expect(stayCreationContext.parse(p)).toEqual(p);
    expect(stayCreationContext.safeParse({ ...p, native_controls: true }).success).toBe(false);
  });
  it.each(['committed', 'proposed', 'rejected'])('requires a matching %s acknowledgement', (status) => {
    const p = outcome(status, receipt(status));
    expect(stayCreationOutcome.parse(p)).toEqual(p);
    expect(stayCreationOutcome.safeParse(outcome(status, null)).success).toBe(false);
  });
  it('distinguishes unknown, terminal cancellation and withdrawn proposal', () => {
    expect(stayCreationOutcome.safeParse(outcome('unknown', null)).success).toBe(true);
    expect(stayCreationOutcome.safeParse(outcome('cancelled', null)).success).toBe(true);
    expect(stayCreationOutcome.safeParse(outcome('cancelled', receipt('cancelled'))).success).toBe(true);
    expect(stayCreationOutcome.safeParse(outcome('unknown', receipt('committed'))).success).toBe(false);
  });
  it.each(['operation_id', 'trip_id', 'stay_id'])('binds acknowledgements to original %s', (key) => {
    expect(
      stayCreationOutcome.safeParse(outcome('committed', { ...receipt('committed'), [key]: id(99) })).success
    ).toBe(false);
  });
  it('binds review to the immutable submitted command', () => {
    const p = {
      format: 'family.stay-create-review.v1',
      scope,
      operation_id: id(20),
      proposal_id: id(21),
      command_sha256: 'b'.repeat(64),
      accept: true,
      note: null,
    };
    expect(stayCreationReview.parse(p)).toEqual(p);
    expect(stayCreationReview.safeParse({ ...p, command_sha256: 'old' }).success).toBe(false);
    expect(stayCreationReview.safeParse({ ...p, accept: 'true' }).success).toBe(false);
  });
});

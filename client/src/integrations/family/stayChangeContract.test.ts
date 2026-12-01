import { describe, expect, it } from 'vitest';
import {
  stayChangeCommand,
  stayChangeOutcome,
  stayChangeReceipt,
  stayChangeReview,
  stayChangeReviewOutcome,
  stayChangeSelection,
  stayCreationReviewOutcome,
} from './stayChangeContract';
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const scope = {
  version: 1,
  layer: 'published',
  trip_id: id(10),
  family_id: id(11),
  user_id: id(12),
  person_id: id(13),
  session_id: id(14),
};
const target = () => ({
  id: id(2),
  location_id: id(3),
  dates: {
    kind: 'trip_days',
    arrival: { id: id(4), day_index: 1, civil_day: null },
    departure: { id: id(5), day_index: 3, civil_day: null },
  },
  check_in_time: null,
  check_in_window_end: null,
  check_out_time: null,
  check_in_window_end_day_offset: 0,
  time_zone: null,
  notes: 'Retained stay note',
});
const packet = () => ({
  format: 'family.stay-change.v1',
  publication: 'direct',
  operation_id: id(1),
  stay_id: id(2),
  action: 'save',
  scope,
  observation: { trip_revision: 7, state_sha256: 'a'.repeat(64), selection_sha256: 'b'.repeat(64) },
  payload: { target: target(), booking: { kind: 'retain' }, arrival: { policy: 'preserve', visit_id: id(6) } },
});
const ack = (status = 'committed', changed = true) => ({
  format: 'family.stay-change-receipt.v1',
  operation_id: id(1),
  trip_id: id(10),
  stay_id: id(2),
  action: 'save',
  status,
  changed,
  read_current_required: true,
});
describe('observed stay changes and restoration', () => {
  it('retains the full original target and optional link intent', () =>
    expect(stayChangeCommand.parse(packet())).toEqual(packet()));
  it('supports an explicit unlink without clearing independent hotel facts', () => {
    const p = packet();
    const value = { ...p, payload: { ...p.payload, booking: { kind: 'set', reservation_id: null } } };
    expect(stayChangeCommand.parse(value)).toEqual(value);
  });
  it.each(['preserve', 'ensure', 'release'])('retains explicit arrival policy %s', (policy) => {
    const p = packet();
    p.payload.arrival.policy = policy;
    expect(stayChangeCommand.parse(p)).toEqual(p);
  });
  it('requires a separate restore action with a complete target', () => {
    const p = { ...packet(), action: 'restore' };
    expect(stayChangeCommand.parse(p)).toEqual(p);
    expect(stayChangeCommand.safeParse({ ...p, payload: {} }).success).toBe(false);
  });
  it.each([true, false])('preserves Trash keep-stop choice %s', (keep_stop) => {
    const p = { ...packet(), action: 'trash', payload: { keep_stop } };
    expect(stayChangeCommand.parse(p)).toEqual(p);
  });
  it('rejects hidden field edits in a Trash command', () =>
    expect(
      stayChangeCommand.safeParse({ ...packet(), action: 'trash', payload: { keep_stop: false, target: target() } })
        .success
    ).toBe(false));
  it.each(['publication', 'scope', 'observation', 'operation_id', 'stay_id', 'payload'])(
    'rejects missing original %s',
    (key) => {
      const p: Record<string, unknown> = packet();
      delete p[key];
      expect(stayChangeCommand.safeParse(p).success).toBe(false);
    }
  );
  it('does not permit a target to replace the original stay identity', () => {
    const p = packet();
    p.payload.target.id = id(99);
    expect(stayChangeCommand.safeParse(p).success).toBe(false);
  });
  it.each([id(1), id(2)])('requires a distinct proposed arrival UUID %s', (visit_id) => {
    const p = packet();
    p.payload.arrival.visit_id = visit_id;
    expect(stayChangeCommand.safeParse(p).success).toBe(false);
  });
  it('does not strip unknown booking companions', () =>
    expect(
      stayChangeCommand.safeParse({
        ...packet(),
        payload: { ...packet().payload, booking: { kind: 'retain', replace_date: '2028-01-01' } },
      }).success
    ).toBe(false));
  it.each([{ kind: 'set' }, { kind: 'retain', reservation_id: null }, { kind: 'unknown' }])(
    'requires exact booking selection %#',
    (booking) => expect(stayChangeSelection.safeParse({ location_id: id(3), booking }).success).toBe(false)
  );
  it('allows a null lodging selection only as an explicit observation choice', () => {
    const value = { location_id: null, booking: { kind: 'retain' } };
    expect(stayChangeSelection.parse(value)).toEqual(value);
  });
  it('permits no-op receipts but never a published change on a proposal', () => {
    expect(stayChangeReceipt.safeParse(ack('committed', false)).success).toBe(true);
    expect(stayChangeReceipt.safeParse(ack('proposed', true)).success).toBe(false);
  });
  it('binds recovered receipts to the original operation and Trip', () => {
    const value = {
      format: 'family.stay-change-outcome.v1',
      current_scope: scope,
      operation_id: id(1),
      trip_id: id(10),
      stay_id: id(2),
      status: 'committed',
      acknowledgement: ack(),
    };
    expect(stayChangeOutcome.parse(value)).toEqual(value);
    expect(stayChangeOutcome.safeParse({ ...value, acknowledgement: { ...ack(), stay_id: id(99) } }).success).toBe(
      false
    );
  });
  it('distinguishes unknown and cancelled originals without invented acknowledgements', () => {
    const value = {
      format: 'family.stay-change-outcome.v1',
      current_scope: scope,
      operation_id: id(1),
      trip_id: id(10),
      stay_id: id(2),
      status: 'unknown',
      acknowledgement: null,
    };
    expect(stayChangeOutcome.parse(value)).toEqual(value);
    expect(stayChangeOutcome.safeParse({ ...value, acknowledgement: ack() }).success).toBe(false);
    expect(stayChangeOutcome.safeParse({ ...value, status: 'cancelled' }).success).toBe(true);
  });
  it('pins the reviewed original by digest', () => {
    const value = {
      format: 'family.stay-change-review.v1',
      scope,
      operation_id: id(20),
      proposal_id: id(21),
      command_sha256: 'c'.repeat(64),
      accept: true,
      note: null,
    };
    expect(stayChangeReview.parse(value)).toEqual(value);
    expect(stayChangeReview.safeParse({ ...value, accept: 'true' }).success).toBe(false);
  });
  it.each(['unknown', 'superseded'])("does not attach someone else's acknowledgement to %s", (status) => {
    const value = {
      format: 'family.stay-change-review-outcome.v1',
      current_scope: scope,
      operation_id: id(20),
      proposal_id: id(21),
      status,
      acknowledgement: null,
    };
    expect(stayChangeReviewOutcome.parse(value)).toEqual(value);
    expect(stayChangeReviewOutcome.safeParse({ ...value, acknowledgement: ack() }).success).toBe(false);
  });
  it('requires the exact retained acknowledgement when a review committed', () => {
    const value = {
      format: 'family.stay-change-review-outcome.v1',
      current_scope: scope,
      operation_id: id(20),
      proposal_id: id(21),
      status: 'committed',
      acknowledgement: ack(),
    };
    expect(stayChangeReviewOutcome.parse(value)).toEqual(value);
    expect(stayChangeReviewOutcome.safeParse({ ...value, acknowledgement: null }).success).toBe(false);
  });
  it('keeps original creation-review recovery separate', () => {
    const value = {
      format: 'family.stay-create-review-outcome.v1',
      current_scope: scope,
      operation_id: id(20),
      proposal_id: id(21),
      status: 'unknown',
      acknowledgement: null,
    };
    expect(stayCreationReviewOutcome.parse(value)).toEqual(value);
    expect(stayChangeReviewOutcome.safeParse(value).success).toBe(false);
  });
});

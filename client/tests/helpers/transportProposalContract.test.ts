import { describe, expect, it } from 'vitest';
import { bookingUnitReviewIntent } from '../../src/integrations/family/bookingUnitReviewContract';
import { bookingUnitOriginal } from '../../src/integrations/family/bookingUnitVersions';
import {
  checkedTransportProposalOutcome,
  checkedTransportProposalReceipt,
  checkedTransportProposalReviewOutcome,
  checkedTransportProposalReviewReceipt,
  transportProposalCommand,
  transportProposalContext,
  transportProposalIntent,
  transportProposalReviewIntent,
  transportProposalReviewView,
} from '../../src/integrations/family/transportProposalContract';
import wire from './fixtures/transportProposalUnits.json';

const different = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const wrap = (command: unknown) =>
  transportProposalIntent.parse({
    format: 'family.booking-unit-intent.v7',
    source_url: 'https://family.example/',
    command,
  });
function review(command: unknown, original: typeof wire.proposal_command) {
  return transportProposalReviewIntent.parse({
    format: 'family.booking-unit-review-intent.v7',
    protocol: 'family.booking-unit.v7',
    source_url: 'https://family.example/',
    command,
    booking: { operation_id: original.operation_id, reservation_id: original.reservation_id, action: original.action },
  });
}
describe('complete transport v7 wire contract from owned SQL/Auth/REST', () => {
  it.each(['create_command', 'proposal_command', 'update_command'] as const)('preserves %s exactly', (key) => {
    expect(transportProposalCommand.parse(wire[key])).toEqual(wire[key]);
    expect(wrap(wire[key]).command).toEqual(wire[key]);
  });
  it.each(['create_context', 'update_context'] as const)('preserves %s and keeps controls closed', (key) => {
    expect(transportProposalContext.parse(wire[key])).toEqual(wire[key]);
    expect(wire[key].native_controls).toBe(false);
  });
  it('requires an explicit publication and matching observed action', () => {
    const c = wire.create_command;
    for (const raw of [
      { ...c, publication: undefined },
      { ...c, action: 'update' },
      { ...c, reservation_id: different },
      { ...c, operation_id: c.document.route.legs[0].id },
      { ...c, observation: { ...c.observation, roster_sha256: null } },
      { ...c, automation: true },
      { ...c, travelers: [...c.travelers, ...c.travelers] },
    ])
      expect(transportProposalCommand.safeParse(raw).success).toBe(false);
  });
  it('refuses malformed clocks, route identity and unsupported companions', () => {
    const c = structuredClone(wire.create_command);
    c.document.schedule.legs[0].departure.local_time = '99:00';
    expect(transportProposalCommand.safeParse(c).success).toBe(false);
    const d = structuredClone(wire.create_command);
    d.document.schedule.legs[0].leg_id = different;
    expect(transportProposalCommand.safeParse(d).success).toBe(false);
    expect(
      transportProposalCommand.safeParse({
        ...wire.create_command,
        document: { ...wire.create_command.document, attachments: [] },
      }).success
    ).toBe(false);
  });
  it.each(['booking', 'day', 'trip', 'action', 'state hash', 'controls'] as const)(
    'refuses an inconsistent context: %s',
    (kind) => {
      const c = structuredClone(wire.update_context);
      if (kind === 'booking') c.reservation_id = different;
      if (kind === 'day') c.days[0].day_index = 2;
      if (kind === 'trip') c.days[0].trip_id = different;
      if (kind === 'action') c.action = 'create';
      if (kind === 'state hash') c.observation.state_sha256 = null;
      if (kind === 'controls') c.native_controls = true;
      expect(transportProposalContext.safeParse(c).success).toBe(false);
    }
  );
  it('checks the initial receipt against the explicit publication choice', () => {
    expect(checkedTransportProposalReceipt(wrap(wire.create_command), wire.receipt)).toEqual(wire.receipt);
    expect(checkedTransportProposalReceipt(wrap(wire.proposal_command), wire.proposal_receipt)).toEqual(
      wire.proposal_receipt
    );
    expect(() => checkedTransportProposalReceipt(wrap(wire.proposal_command), wire.review_receipt)).toThrow();
  });
  it.each([
    ['create_command', 'outcome'],
    ['proposal_command', 'approved_outcome'],
    ['rejected_original', 'rejected_outcome'],
    ['withdrawn_original', 'withdrawn_outcome'],
    ['cancelled_original', 'cancelled_outcome'],
  ] as const)('checks complete %s / %s recovery', (original, outcome) => {
    expect(checkedTransportProposalOutcome(wrap(wire[original]), wire[outcome])).toEqual(wire[outcome]);
  });
  it.each(['operation_id', 'reservation_id', 'trip_id'] as const)('refuses another outcome %s', (key) => {
    expect(() =>
      checkedTransportProposalOutcome(wrap(wire.create_command), { ...wire.outcome, [key]: different })
    ).toThrow();
  });
  it.each(['family_id', 'user_id', 'person_id', 'trip_id'] as const)('refuses another current scope %s', (key) => {
    expect(() =>
      checkedTransportProposalOutcome(wrap(wire.create_command), {
        ...wire.outcome,
        current_scope: { ...wire.outcome.current_scope, [key]: different },
      })
    ).toThrow();
  });
  it('allows current sign-in recovery without rewriting the original sign-in', () => {
    const p = wrap(wire.create_command),
      o = structuredClone(wire.outcome);
    o.current_scope.session_id = different;
    expect(checkedTransportProposalOutcome(p, o)).toEqual(o);
    expect(p.command.scope.session_id).toBe(wire.create_command.scope.session_id);
  });
  it('refuses missing, mismatched or unpublished mutation acknowledgements', () => {
    const p = wrap(wire.create_command);
    for (const o of [
      { ...wire.outcome, acknowledgement: null },
      { ...wire.outcome, acknowledgement: { ...wire.receipt, action: 'update' } },
      { ...wire.outcome, acknowledgement: { ...wire.receipt, status: 'cancelled' } },
      { ...wire.outcome, status: 'proposed', acknowledgement: wire.proposal_receipt },
    ])
      expect(() => checkedTransportProposalOutcome(p, o)).toThrow();
  });
  it('preserves the full review view without exposing original author session envelopes', () => {
    expect(transportProposalReviewView.parse(wire.review_view)).toEqual(wire.review_view);
    expect(wire.review_view.proposals[0].intent.document).toEqual(wire.proposal_command.document);
    expect(wire.review_view.proposals[0].intent).not.toHaveProperty('scope');
  });
  it('refuses incomplete, cross-booking or duplicate review rows', () => {
    const v = wire.review_view;
    for (const raw of [
      { ...v, current: [] },
      { ...v, current: [{ ...v.current[0], reservation_id: different }] },
      { ...v, current: [...v.current, ...v.current], proposals: [...v.proposals, ...v.proposals] },
      { ...v, proposals: [{ ...v.proposals[0], intent: { ...v.proposals[0].intent, publication: 'direct' } }] },
    ])
      expect(transportProposalReviewView.safeParse(raw).success).toBe(false);
  });
  it('checks review acknowledgements against the author operation, not the reviewer operation', () => {
    const p = review(wire.review_command, wire.proposal_command);
    expect(checkedTransportProposalReviewReceipt(p, wire.review_receipt)).toEqual(wire.review_receipt);
    expect(() =>
      checkedTransportProposalReviewReceipt(p, { ...wire.review_receipt, operation_id: p.command.operation_id })
    ).toThrow();
    expect(() => checkedTransportProposalReviewReceipt(p, { ...wire.review_receipt, status: 'rejected' })).toThrow();
  });
  it('checks durable review resolution and unknown cancellation independently', () => {
    const p = review(wire.review_recovery_command, wire.review_recovery_original);
    expect(checkedTransportProposalReviewOutcome(p, wire.review_outcome)).toEqual(wire.review_outcome);
    const cancelled = review(wire.review_cancelled_command, wire.review_cancelled_original);
    expect(checkedTransportProposalReviewOutcome(cancelled, wire.review_cancelled_outcome)).toEqual(
      wire.review_cancelled_outcome
    );
    expect(() => checkedTransportProposalReviewOutcome(p, wire.review_cancelled_outcome)).toThrow();
  });
  it('refuses a cross-Family or mismatched review decision', () => {
    const p = review(wire.review_recovery_command, wire.review_recovery_original),
      o = wire.review_outcome;
    for (const raw of [
      { ...o, proposal_id: different },
      { ...o, operation_id: different },
      { ...o, current_scope: { ...o.current_scope, family_id: different } },
      { ...o, acknowledgement: { ...o.acknowledgement, reservation_id: different } },
    ])
      expect(() => checkedTransportProposalReviewOutcome(p, raw)).toThrow();
  });
  it('keeps v7 out of unqualified dispatch and older review unions', () => {
    expect(bookingUnitOriginal.safeParse(wrap(wire.create_command)).success).toBe(false);
    expect(bookingUnitReviewIntent.safeParse(review(wire.review_command, wire.proposal_command)).success).toBe(false);
  });
});

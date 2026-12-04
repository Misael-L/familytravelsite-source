import { bookingCreationScope } from '../../src/integrations/family/bookingCreationContract';
import {
  bookingLifecycleIntent,
  isLifecycleReview,
  type BookingLifecycleIntent,
} from '../../src/integrations/family/bookingLifecycleContract';
import packets from './fixtures/bookingUnits.json';
export const lifecycleTestScope = () => bookingCreationScope.parse(structuredClone(packets.context.scope));
export function lifecycleTestIntent(publication: 'direct' | 'propose' = 'direct') {
  return bookingLifecycleIntent.parse({
    format: 'family.booking-lifecycle-intent.v1',
    source_url: 'https://lifecycle.fixture.invalid',
    display_name: 'Fixture booking',
    command: {
      format: 'family.booking-lifecycle.v1',
      operation_id: crypto.randomUUID(),
      reservation_id: packets.context.reservation_id,
      scope: lifecycleTestScope(),
      action: 'trash',
      publication,
      observation: {
        format: 'family.booking-lifecycle-observation.v1',
        trip_revision: 7,
        record_sha256: 'a'.repeat(64),
        references_sha256: 'b'.repeat(64),
        lifecycle_revision: 0,
        lifecycle_sha256: 'c'.repeat(64),
      },
    },
  });
}
export function lifecycleTestReview(accept = true) {
  const p = lifecycleTestIntent('propose');
  if (isLifecycleReview(p)) throw new Error('Lifecycle original required');
  const proposal = {
    id: crypto.randomUUID(),
    operation_id: p.command.operation_id,
    reservation_id: p.command.reservation_id,
    action: p.command.action,
    author_person_id: p.command.scope.person_id,
    command_sha256: 'd'.repeat(64),
  };
  return bookingLifecycleIntent.parse({
    format: 'family.booking-lifecycle-review-intent.v1',
    source_url: p.source_url,
    display_name: p.display_name,
    proposal,
    command: {
      format: 'family.booking-lifecycle-review.v1',
      operation_id: crypto.randomUUID(),
      scope: p.command.scope,
      proposal_id: proposal.id,
      command_sha256: proposal.command_sha256,
      accept,
      note: null,
    },
  });
}
export const testProposalId = '41318214-6c50-49f0-8251-19bfd886fb11';
export function lifecycleTestReceipt(p: BookingLifecycleIntent, status = 'committed'): unknown {
  if (isLifecycleReview(p))
    return {
      format: 'family.booking-lifecycle-review-receipt.v1',
      operation_id: p.command.operation_id,
      proposal_id: p.proposal.id,
      decision: p.command.accept ? 'approved' : 'rejected',
      read_current_required: true,
      result: {
        format: 'family.booking-lifecycle-receipt.v1',
        operation_id: p.proposal.operation_id,
        trip_id: p.command.scope.trip_id,
        reservation_id: p.proposal.reservation_id,
        action: p.proposal.action,
        status: p.command.accept ? 'committed' : 'rejected',
        changed: p.command.accept,
        lifecycle_revision: p.command.accept ? 1 : null,
        proposal_id: p.proposal.id,
        read_current_required: true,
      },
    };
  return {
    format: 'family.booking-lifecycle-receipt.v1',
    operation_id: p.command.operation_id,
    trip_id: p.command.scope.trip_id,
    reservation_id: p.command.reservation_id,
    action: p.command.action,
    status,
    changed: status === 'committed',
    lifecycle_revision: status === 'committed' ? p.command.observation.lifecycle_revision + 1 : null,
    proposal_id: p.command.publication === 'propose' ? testProposalId : null,
    read_current_required: true,
  };
}
export function lifecycleTestOutcome(p: BookingLifecycleIntent, status = 'unknown', scope = p.command.scope): unknown {
  return {
    format: isLifecycleReview(p) ? 'family.booking-lifecycle-review-outcome.v1' : 'family.booking-lifecycle-outcome.v1',
    current_scope: scope,
    operation_id: p.command.operation_id,
    ...(isLifecycleReview(p) ? { proposal_id: p.proposal.id } : { reservation_id: p.command.reservation_id }),
    status,
    acknowledgement: ['unknown', 'cancelled', 'superseded'].includes(status) ? null : lifecycleTestReceipt(p, status),
  };
}

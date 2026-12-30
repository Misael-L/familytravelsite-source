import type { RemovalCopyAck } from '@family/backend/lib/costs/removalCopy';
import type { RemovalCopyRecoveryOutcome } from '@family/backend/lib/costs/removalCopyCancellation';
import {
  assertRemovalCopyOwner,
  checkedRemovalCopyOutcome,
  parseRemovalCopyOriginal,
  removalCopyFailure,
  removalCopyOriginalUrl,
  removalCopyQueue,
  sameRemovalCopyOutcome,
  type RemovalCopyOriginal,
} from './removalCopyOriginal';
import type { RetainedCopyProtocol } from './retainedCopyProtocol';
export const removalCopyProtocol: RetainedCopyProtocol<
  RemovalCopyOriginal,
  RemovalCopyAck,
  RemovalCopyRecoveryOutcome
> = {
  domain: 'removal_copies',
  path: /^\/trips\/[^/]+\/family\/removal-copies(?:\/|$)/,
  outcomeFormat: 'family.trip-planning-copy-outcome.v4',
  markers: {
    attempt: 'family.trip-planning-copy-attempt.v2',
    proof: 'family.trip-planning-copy-proof.v2',
    withdrawal: 'family.trip-planning-copy-withdrawal.v2',
    cancellation: 'family.trip-planning-copy-cancellation-pending.v2',
  },
  parseOriginal: parseRemovalCopyOriginal,
  originalUrl: removalCopyOriginalUrl,
  matches: removalCopyQueue.matches,
  assertOwner: assertRemovalCopyOwner,
  parseOutcome: checkedRemovalCopyOutcome,
  sameOutcome: sameRemovalCopyOutcome,
  failure: removalCopyFailure,
};

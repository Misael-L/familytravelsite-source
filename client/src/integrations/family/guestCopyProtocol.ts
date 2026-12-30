import type { GuestCopyAck, GuestCopyOriginal, GuestCopyOutcome } from './guestCopyContract';
import {
  assertGuestCopyOwner,
  checkedGuestCopyOutcome,
  guestCopyFailure,
  guestCopyOriginalUrl,
  guestCopyQueue,
  parseGuestCopyOriginal,
  sameGuestCopyOutcome,
} from './guestCopyOriginal';
import type { RetainedCopyProtocol } from './retainedCopyProtocol';
export const guestCopyProtocol: RetainedCopyProtocol<GuestCopyOriginal, GuestCopyAck, GuestCopyOutcome> = {
  domain: 'guest_copies',
  path: /^\/trips\/[^/]+\/family\/guest-copies(?:\/|$)/,
  outcomeFormat: 'family.trip-planning-copy-outcome.v5',
  markers: {
    attempt: 'family.trip-planning-copy-attempt.v3',
    proof: 'family.trip-planning-copy-proof.v3',
    withdrawal: 'family.trip-planning-copy-withdrawal.v3',
    cancellation: 'family.trip-planning-copy-cancellation-pending.v3',
  },
  parseOriginal: parseGuestCopyOriginal,
  originalUrl: guestCopyOriginalUrl,
  matches: guestCopyQueue.matches,
  assertOwner: assertGuestCopyOwner,
  parseOutcome: checkedGuestCopyOutcome,
  sameOutcome: sameGuestCopyOutcome,
  failure: guestCopyFailure,
};

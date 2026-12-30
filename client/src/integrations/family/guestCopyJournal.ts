import { guestCopyProtocol } from './guestCopyProtocol';
import { createRetainedCopyJournal } from './retainedCopyJournal';
export const guestCopyJournal = createRetainedCopyJournal(guestCopyProtocol);
export const {
  checked: checkedGuestCopyEntry,
  read: readGuestCopyJournal,
  retain: retainGuestCopy,
  markAttempted: markGuestCopyAttempted,
  withdraw: withdrawPreparedGuestCopy,
  markCancellationPending: markGuestCopyCancellationPending,
  preserveOutcome: preserveGuestCopyOutcome,
} = guestCopyJournal;

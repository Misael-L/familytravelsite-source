import { removalCopyProtocol } from './removalCopyProtocol';
import { createRetainedCopyJournal } from './retainedCopyJournal';
export const removalCopyJournal = createRetainedCopyJournal(removalCopyProtocol);
export const {
  checked: checkedRemovalCopyEntry,
  read: readRemovalCopyJournal,
  retain: retainRemovalCopy,
  markAttempted: markRemovalCopyAttempted,
  withdraw: withdrawPreparedRemovalCopy,
  markCancellationPending: markRemovalCopyCancellationPending,
  preserveOutcome: preserveRemovalCopyOutcome,
} = removalCopyJournal;

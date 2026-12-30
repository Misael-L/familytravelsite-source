import type { OriginalCommandEntry } from '../../db/originalCommandArchive';
import { createAuthenticatedGuestCopyWorkspace } from './authenticatedGuestCopyWorkspace';
import { createAuthenticatedRemovalCopyWorkspace } from './authenticatedRemovalCopyWorkspace';
import { createAuthenticatedTripPlanningCopyWorkspace } from './authenticatedTripPlanningCopyWorkspace';
import { checkedGuestCopyEntry, readGuestCopyJournal, withdrawPreparedGuestCopy } from './guestCopyJournal';
import { guestCopyFailure } from './guestCopyOriginal';
import { guestCopyQualified } from './guestCopyQualification';
import type { OriginalStayOwner } from './originalStayIntentQueue';
import { planningCopyQualificationEnabled } from './planningCopyQualification';
import { checkedRemovalCopyEntry, readRemovalCopyJournal, withdrawPreparedRemovalCopy } from './removalCopyJournal';
import { removalCopyFailure } from './removalCopyOriginal';
import { removalCopyWorkspaceQualified } from './removalCopyWorkspaceQualification';
import {
  checkedTripPlanningCopyEntry,
  readTripPlanningCopyJournal,
  withdrawPreparedTripPlanningCopy,
} from './tripPlanningCopyJournal';

type Workspace = Awaited<ReturnType<typeof createAuthenticatedTripPlanningCopyWorkspace>>;
type Checked = Pick<ReturnType<typeof checkedTripPlanningCopyEntry>, 'phase'> & {
  original: {
    command: { scope: ReturnType<typeof checkedTripPlanningCopyEntry>['original']['command']['scope']; title: string };
  };
};
/** Versions stay in their own journal and transport. The view never rewrites an original. */
export type RetainedCopyDialogPort = {
  enabled(): boolean;
  checked(entry: OriginalCommandEntry): Checked;
  read(owner: OriginalStayOwner): Promise<OriginalCommandEntry[]>;
  open(
    ...args: [...Parameters<typeof createAuthenticatedTripPlanningCopyWorkspace>, OriginalCommandEntry?]
  ): Promise<Workspace>;
  withdraw(owner: OriginalStayOwner, entry: OriginalCommandEntry): Promise<OriginalCommandEntry>;
  removalHistory?(entry?: OriginalCommandEntry): boolean;
  guestPeople?(entry?: OriginalCommandEntry): boolean;
};
export const planningCopyDialogPort: RetainedCopyDialogPort = {
  enabled: planningCopyQualificationEnabled,
  checked: checkedTripPlanningCopyEntry,
  read: async (owner) => (await readTripPlanningCopyJournal(owner)).entries,
  open: createAuthenticatedTripPlanningCopyWorkspace,
  withdraw: withdrawPreparedTripPlanningCopy,
};
function isRemoval(entry: OriginalCommandEntry) {
  const format = (entry.row.body as { format?: unknown } | null)?.format;
  if (format === 'family.trip-planning-copy-original.v2') {
    checkedRemovalCopyEntry(entry);
    return true;
  }
  if (format === 'family.trip-planning-copy-original.v1') {
    checkedTripPlanningCopyEntry(entry);
    return false;
  }
  throw removalCopyFailure();
}
export const removalAwareCopyDialogPort: RetainedCopyDialogPort = {
  enabled: removalCopyWorkspaceQualified,
  checked: (entry) => (isRemoval(entry) ? checkedRemovalCopyEntry(entry) : checkedTripPlanningCopyEntry(entry)),
  read: async (owner) => {
    const a = await readTripPlanningCopyJournal(owner);
    const b = await readRemovalCopyJournal(owner);
    owner.assertCurrent();
    const entries = [...a.entries, ...b.entries];
    if (new Set(entries.map((entry) => entry.id)).size !== entries.length) throw removalCopyFailure();
    return entries;
  },
  open: (repo, env, selector, entry) =>
    entry && !isRemoval(entry)
      ? createAuthenticatedTripPlanningCopyWorkspace(repo, env, selector)
      : createAuthenticatedRemovalCopyWorkspace(repo, env, selector),
  withdraw: (owner, entry) =>
    isRemoval(entry) ? withdrawPreparedRemovalCopy(owner, entry) : withdrawPreparedTripPlanningCopy(owner, entry),
  removalHistory: (entry) => !entry || isRemoval(entry),
};

function isGuest(entry: OriginalCommandEntry) {
  const format = (entry.row.body as { format?: unknown } | null)?.format;
  if (format === 'family.trip-planning-copy-original.v3') {
    checkedGuestCopyEntry(entry);
    return true;
  }
  // Strictly validate the older original. Unknown/malformed V3 never reaches an older writer.
  removalAwareCopyDialogPort.checked(entry);
  return false;
}
export const guestAwareCopyDialogPort: RetainedCopyDialogPort = {
  enabled: guestCopyQualified,
  checked: (entry) => (isGuest(entry) ? checkedGuestCopyEntry(entry) : removalAwareCopyDialogPort.checked(entry)),
  read: async (owner) => {
    const legacy = await removalAwareCopyDialogPort.read(owner);
    const guest = await readGuestCopyJournal(owner);
    owner.assertCurrent();
    const entries = [...legacy, ...guest.entries];
    if (new Set(entries.map((entry) => entry.id)).size !== entries.length) throw guestCopyFailure();
    return entries;
  },
  open: (repo, env, selector, entry) =>
    entry && !isGuest(entry)
      ? removalAwareCopyDialogPort.open(repo, env, selector, entry)
      : createAuthenticatedGuestCopyWorkspace(repo, env, selector),
  withdraw: (owner, entry) =>
    isGuest(entry) ? withdrawPreparedGuestCopy(owner, entry) : removalAwareCopyDialogPort.withdraw(owner, entry),
  removalHistory: (entry) => !entry || isGuest(entry) || Boolean(removalAwareCopyDialogPort.removalHistory?.(entry)),
  guestPeople: (entry) => !entry || isGuest(entry),
};

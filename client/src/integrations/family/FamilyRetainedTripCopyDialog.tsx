import type { ComponentProps } from 'react';
import { isNativeApp } from '../../native/platform';
import { FamilyTripFxCopyDialog } from './FamilyTripFxCopyDialog';
import { FamilyTripPlanningCopyDialog } from './FamilyTripPlanningCopyDialog';
import { guestCopySelected } from './guestCopyQualification';
import { planningCopyQualificationEnabled } from './planningCopyQualification';
import { removalCopyWorkspaceQualified } from './removalCopyWorkspaceQualification';
import { guestAwareCopyDialogPort, removalAwareCopyDialogPort } from './retainedCopyDialogPort';
/** Select before mounting; a refused planning request never falls back to a legacy writer. */
export function FamilyRetainedTripCopyDialog(props: ComponentProps<typeof FamilyTripFxCopyDialog>) {
  if (isNativeApp()) return <FamilyTripFxCopyDialog {...props} />;
  if (guestCopySelected()) return <FamilyTripPlanningCopyDialog {...props} port={guestAwareCopyDialogPort} />;
  return removalCopyWorkspaceQualified() ? (
    <FamilyTripPlanningCopyDialog {...props} port={removalAwareCopyDialogPort} />
  ) : planningCopyQualificationEnabled() ? (
    <FamilyTripPlanningCopyDialog {...props} />
  ) : (
    <FamilyTripFxCopyDialog {...props} />
  );
}

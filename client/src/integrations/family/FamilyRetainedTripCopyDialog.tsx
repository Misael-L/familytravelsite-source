import type { ComponentProps } from 'react';
import { isNativeApp } from '../../native/platform';
import { FamilyTripFxCopyDialog } from './FamilyTripFxCopyDialog';
import { FamilyTripPlanningCopyDialog } from './FamilyTripPlanningCopyDialog';
import { planningCopyQualificationEnabled } from './planningCopyQualification';
import { removalCopyWorkspaceQualified } from './removalCopyWorkspaceQualification';
import { removalAwareCopyDialogPort } from './retainedCopyDialogPort';
/** Select before mounting; a refused planning request never falls back to a legacy writer. */
export function FamilyRetainedTripCopyDialog(props: ComponentProps<typeof FamilyTripFxCopyDialog>) {
  if (isNativeApp()) return <FamilyTripFxCopyDialog {...props} />;
  return removalCopyWorkspaceQualified() ? (
    <FamilyTripPlanningCopyDialog {...props} port={removalAwareCopyDialogPort} />
  ) : planningCopyQualificationEnabled() ? (
    <FamilyTripPlanningCopyDialog {...props} />
  ) : (
    <FamilyTripFxCopyDialog {...props} />
  );
}

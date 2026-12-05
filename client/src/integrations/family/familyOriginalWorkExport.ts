import { currentSourcePolicy } from '../../db/sourceDatabase';
import { downloadOriginalWork, prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { downloadRetainedWork, prepareRetainedWorkExport } from '../../sync/retainedRecovery';
import { offlineTripQualificationEnabled } from './offlineTripQualification';
import { isFamilyFrontendActive } from './runtime';
export const familyOriginalWorkExportEnabled = () =>
  isFamilyFrontendActive() && (offlineTripQualificationEnabled() || !!currentSourcePolicy());
/** Preserve ordinary v1 behavior until the binary archive passes local qualification. */
export function downloadFamilyOriginalWork() {
  return familyOriginalWorkExportEnabled() ? downloadOriginalWork() : downloadRetainedWork();
}
/** Recovery banners use the same qualified archive, with their own final visibility check. */
export function prepareFamilyOriginalWorkExport() {
  return familyOriginalWorkExportEnabled() ? prepareOriginalWorkExport() : prepareRetainedWorkExport();
}

import { expenseBundleRecoveryQualificationEnabled } from './expenseBundleRecovery';
import { currentPlannerFileLifecyclePort } from '../../repo/plannerFileLifecyclePort';
import { currentPlannerFileCommandPort } from '../../repo/plannerFileCommandPort';
import { currentPlannerCalendarPort } from '../../repo/plannerCalendarPort';
import { currentPlannerFileUploadPort } from '../../repo/plannerFileUploadPort';
import { currentPlannerPackingPort } from '../../repo/plannerPackingPort';
import { currentPlannerTaskPort } from '../../repo/plannerTaskPort';
/** Native permission keys are broader than individual commands. This is availability,
 * not Family authorization: both must pass, and unsupported raw writers still refuse. */
export const plannerActionSupport = {
  day_edit: 'observed day/calendar commands',
  place_edit: 'observed saved-location/visit forms and scheduling',
  reservation_edit: 'observed booking forms only; raw repository mutations still refuse',
} as const;
/** Unqualified and unknown native actions cannot become writable from a server grant alone. */
export function plannerActionAvailable(action: string): boolean {
  if (action === 'budget_create') return expenseBundleRecoveryQualificationEnabled();
  if (action === 'file_delete') return currentPlannerFileLifecyclePort() !== null;
  if (action === 'file_edit') return currentPlannerFileCommandPort() !== null;
  if (action === 'file_upload') return currentPlannerFileUploadPort() !== null;
  if (action === 'packing_edit') return currentPlannerPackingPort() !== null;
  if (action === 'todo_edit') return currentPlannerTaskPort() !== null;
  if (action === 'trip_assign_dates') return currentPlannerCalendarPort() !== null;
  return Object.prototype.hasOwnProperty.call(plannerActionSupport, action);
}

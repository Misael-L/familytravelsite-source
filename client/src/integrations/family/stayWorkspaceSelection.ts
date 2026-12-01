import { bookingJson } from './nativeBookingDetails';
import type { StayEditSelection } from './StayWorkspaceEditor';
import type { StayWorkspaceLaunch } from './stayWorkspaceNavigation';
import type { StayWorkspaceData } from './stayWorkspacePort';
export function launchedStaySelection(launch: StayWorkspaceLaunch, data: StayWorkspaceData): StayEditSelection | null {
  if (!launch.current()) throw new Error('The original lodging view changed. Close this dialog and reopen the Trip.');
  if (launch.action === 'browse') return null;
  if (launch.action === 'create') {
    if (
      launch.revision !== data.view.revision ||
      (launch.dayId && !data.choices?.days.some((d) => d.id === launch.dayId))
    )
      throw new Error('The selected lodging day changed. Close this dialog and reopen the Trip.');
    return { action: 'create', dayId: launch.dayId };
  }
  const row = data.view.stays.find((s) => s.calendar.stay_id === launch.row.calendar.stay_id);
  if (!row || bookingJson(row) !== bookingJson(launch.row))
    throw new Error('The selected lodging changed. Close this dialog and reopen its current card.');
  return { action: launch.action, row };
}

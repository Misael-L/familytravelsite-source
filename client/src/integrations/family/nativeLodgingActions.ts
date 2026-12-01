import { currentPlannerReadPort } from '../../repo/plannerReadPort';
import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
import type { Accommodation } from '../../types';
import { bookingJson } from './nativeBookingDetails';
import { currentPlannerBoundaryOwner } from './plannerBoundaryOwner';
import { stayWorkspaceNavigation } from './stayWorkspaceNavigation';
/** A native opener only. The shared editor obtains its own observed command and backend authority. */
export function openFamilyLodging(
  tripId: number,
  action: 'create' | 'save' | 'trash',
  accommodation?: Accommodation | number,
  dayId?: number
) {
  const owner = currentPlannerBoundaryOwner(),
    port = owner?.stayWorkspace;
  if (!port) return false;
  const publication = owner.get(),
    reads = currentPlannerReadPort();
  const lease = captureReadSession();
  const current = () => {
    try {
      lease.assertCurrent();
      return (
        currentPlannerBoundaryOwner() === owner &&
        owner.get() === publication &&
        publication?.current() === true &&
        publication.layer === 'published' &&
        currentPlannerReadPort() === reads &&
        useTripStore.getState().trip?.id === tripId &&
        publication.ids.register('trip', publication.trip) === tripId
      );
    } catch {
      return false;
    }
  };
  if (!current() || !publication) throw new Error('Reopen the current published Trip before editing lodgings.');
  const paired = reads?.currentStays?.(tripId),
    complete = paired?.familyLodgings;
  if (!complete || complete.scope.trip_id !== publication.trip)
    throw new Error('Reload the complete lodging view before editing.');
  const navigation = stayWorkspaceNavigation(port);
  if (action === 'create') {
    const day = dayId === undefined ? undefined : useTripStore.getState().days.find((d) => d.id === dayId);
    if (dayId !== undefined && !day) throw new Error('The selected lodging day changed. Reload the Trip.');
    navigation.open({
      action,
      revision: complete.revision,
      dayId: day ? publication.ids.uuid('day', day.id) : undefined,
      current,
    });
  } else {
    const nativeId = typeof accommodation === 'number' ? accommodation : accommodation?.id;
    const row = complete.stays.find((s) => publication.ids.register('stay', s.calendar.stay_id) === nativeId);
    if (!row) throw new Error('The selected lodging changed. Reload the Trip.');
    assertOriginalAccommodation(accommodation, row);
    navigation.open({ action, row: structuredClone(row), current });
  }
  return true;
}
function assertOriginalAccommodation(value: Accommodation | number | undefined, row: unknown) {
  if (
    value &&
    typeof value !== 'number' &&
    'family_lodging' in value &&
    bookingJson(value.family_lodging) !== bookingJson(row)
  )
    throw new Error('The selected lodging changed. Reload the Trip.');
}

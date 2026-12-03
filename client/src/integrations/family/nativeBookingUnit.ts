import type { PlannerBookingRequest } from '../../repo/plannerBookingPort';
import { bookingUnitChanges, bookingUnitPeople, type BookingUnitContext } from './bookingUnitContract';
import type { FamilyIdentityRegistry } from './identity';
import { nativeBookingCreation } from './nativeBookingCreation';
import { nativeBookingBaseline, nativeBookingChanges } from './nativeBookingDetails';
import { FamilyApiError } from './repository';

/** Explicit selection, never a changed/not-changed boolean or an Auth user UUID. */
export function nativeBookingUnitPeople(
  ids: FamilyIdentityRegistry,
  selected: readonly number[],
  roster: readonly string[]
) {
  if (new Set(selected).size !== selected.length || selected.some((id) => !Number.isSafeInteger(id) || id === 0))
    throw new FamilyApiError(409, 'booking_unit_people', 'Use the complete original traveler selection.');
  const people = selected.map((id) => ids.uuid('person', id)).sort();
  if (people.some((id) => !roster.includes(id)))
    throw new FamilyApiError(409, 'booking_unit_roster', 'The selected person is not in the observed Trip roster.');
  return bookingUnitPeople.parse(people);
}
/** Desktop and phone forms share this grammar; unsupported companions still refuse the whole save. */
export function nativeBookingUnitFields(
  context: BookingUnitContext,
  request: PlannerBookingRequest,
  data: Record<string, unknown>,
  effects: readonly string[]
) {
  const unsupported = effects.filter((e) => e !== 'travelers');
  if (context.action === 'create') {
    if (request.original) throw new FamilyApiError(409, 'booking_unit_action', 'The original booking action changed.');
    return nativeBookingCreation(data, unsupported);
  }
  if (!context.state || !request.original)
    throw new FamilyApiError(409, 'booking_unit_action', 'Open the original booking again.');
  return bookingUnitChanges.parse(
    nativeBookingChanges(
      {
        version: 1,
        trip_id: context.scope.trip_id,
        family_id: context.scope.family_id,
        user_id: context.scope.user_id,
        person_id: context.scope.person_id,
        observation: context.state.booking,
      },
      nativeBookingBaseline(request.original, request),
      data,
      unsupported
    )
  );
}

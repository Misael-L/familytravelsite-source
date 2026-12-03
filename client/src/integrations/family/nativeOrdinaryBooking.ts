import type { PlannerBookingRequest } from '../../repo/plannerBookingPort';
import { bookingUnitFailure } from './bookingUnitContract';
import type { FamilyIdentityRegistry } from './identity';
import { nativeBookingCreation } from './nativeBookingCreation';
import { bookingJson, nativeBookingBaseline, nativeBookingChanges } from './nativeBookingDetails';
import {
  ordinaryBookingChanges,
  ordinaryBookingCreation,
  type OrdinaryBookingContext,
} from './ordinaryBookingContract';

/** Presentation keys are resolved only in their own namespace and observed Trip choices. */
function reference(value: unknown, kind: 'place' | 'assignment', ids: FamilyIdentityRegistry, allowed: string[]) {
  if (value === '' || value === null) return null;
  if (
    (typeof value !== 'number' && typeof value !== 'string') ||
    !/^\d+$/.test(String(value)) ||
    !Number.isSafeInteger(Number(value)) ||
    Number(value) <= 0
  )
    bookingUnitFailure('Use the original saved-place or stop choice.');
  const id = ids.uuid(kind, value);
  if (!allowed.includes(id)) bookingUnitFailure('The selected saved place or stop is not in the observed Trip.');
  return id;
}
export function nativeOrdinaryBookingFields(
  c: OrdinaryBookingContext,
  request: PlannerBookingRequest,
  data: Record<string, unknown>,
  effects: readonly string[],
  ids: FamilyIdentityRegistry
) {
  const unsupported = effects.filter((e) => e !== 'travelers');
  const text = (value: unknown) => {
    if (value !== null && typeof value !== 'string')
      bookingUnitFailure('Use explicit booking address text or clear it.');
    return typeof value === 'string' ? value.trim() || null : null;
  };
  const venue = () => ({
    location_id: reference(
      data.place_id,
      'place',
      ids,
      c.references.locations
        .filter((l) => (!l.deleted_at && !l.source_archived) || l.id === c.state?.venue.location_id)
        .map((l) => l.id)
    ),
    address_text: text(data.location),
  });
  const visit = () =>
    reference(
      data.assignment_id,
      'assignment',
      ids,
      c.references.visits
        .filter((v) => !v.deleted_at || v.id === c.state?.booking.record.schedule_item_id)
        .map((v) => v.id)
    );
  if (c.action === 'create') {
    if (request.original) bookingUnitFailure('The original booking action changed.');
    const base = nativeBookingCreation(
      { ...data, type: data.type === 'parking' ? 'other' : data.type, location: '', place_id: '', assignment_id: '' },
      unsupported
    );
    return ordinaryBookingCreation.parse({ ...base, type: data.type, venue: venue(), visit_id: visit() });
  }
  if (!c.state || !request.original) bookingUnitFailure('Open the complete original booking again.');
  const before = nativeBookingBaseline(request.original, request),
    safe = { ...data };
  for (const key of ['type', 'location', 'place_id', 'assignment_id']) {
    if (!(key in data)) bookingUnitFailure('Use the complete original booking form.');
    safe[key] = before[key];
  }
  const changes: Record<string, unknown> = nativeBookingChanges(
    {
      version: 1,
      trip_id: c.scope.trip_id,
      family_id: c.scope.family_id,
      user_id: c.scope.user_id,
      person_id: c.scope.person_id,
      observation: c.state.booking,
    },
    before,
    safe,
    unsupported
  );
  if (bookingJson(data.type) !== bookingJson(before.type)) changes.type = data.type;
  if (
    bookingJson(data.location) !== bookingJson(before.location) ||
    bookingJson(data.place_id) !== bookingJson(before.place_id)
  )
    changes.venue = venue();
  if (bookingJson(data.assignment_id) !== bookingJson(before.assignment_id)) changes.visit_id = visit();
  return ordinaryBookingChanges.parse(changes);
}

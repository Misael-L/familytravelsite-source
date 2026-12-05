import { useTripStore } from '../../store/tripStore';
import { createCompletePlannerReader } from './completePlannerRead';
import { checkedNativeContext, nativeDraftIdentity, type ImportNativeContext } from './importNativeDraftContract';
import type { FamilyFrontendRepository } from './repository';

type Snapshot = Awaited<ReturnType<ReturnType<typeof createCompletePlannerReader>['read']>>;
const mismatch = () =>
  new Error('The Trip changed while booking choices loaded. Reopen the details; your kept work remains available.');
export function createImportNativeReader(
  repo: FamilyFrontendRepository,
  disposed: () => boolean,
  source: () => string
) {
  return createCompletePlannerReader(repo, disposed, source, true, {
    ordinaryBookings: true,
    timedBookingRead: true,
    hotelBookingRead: true,
    bookingConversionRead: true,
    bookingLifecycleRead: true,
    nativeLifecycle: true,
  });
}
/** Context and display choices come from the same checked native Trip revision and sign-in. */
export async function importNativeObservedContext(snapshot: Snapshot, kind: ImportNativeContext['kind'], raw: unknown) {
  await snapshot.fence();
  const v = snapshot.view;
  if (v.format !== 'family.complete-planner-view.v6') throw mismatch();
  const days = snapshot.planner.state.days.map((d) => ({
    id: d.id,
    day_index: d.day_index,
    civil_day: d.civil_day ?? null,
  }));
  const c = checkedNativeContext({ kind, context: raw, ...(kind === 'transport' ? { days } : {}) });
  if (
    nativeDraftIdentity(c.context.scope) !== nativeDraftIdentity(v.scope) ||
    c.context.observation.trip_revision !== v.revision
  )
    throw mismatch();
  if (c.kind !== 'transport') {
    if (
      nativeDraftIdentity(c.context.roster) !==
        nativeDraftIdentity(
          v.booking_roster
            .filter((p) => p.active)
            .map((p) => p.person_id)
            .sort()
        ) ||
      (c.kind !== 'transport_proposal' &&
        nativeDraftIdentity(c.context.references) !== nativeDraftIdentity(v.booking_references)) ||
      nativeDraftIdentity(
        c.context.days.map((d) => ({ id: d.id, day_index: d.day_index, civil_day: d.civil_day ?? null }))
      ) !== nativeDraftIdentity(days)
    )
      throw mismatch();
    if (c.kind === 'hotel' && nativeDraftIdentity(c.context.stays) !== nativeDraftIdentity(v.lodgings.stays))
      throw mismatch();
  }
  return c;
}
/** This verifies the existing full-cohort publisher, rather than publishing a partial import-only store update. */
export async function assertImportNativeRefresh(snapshot: Snapshot) {
  await snapshot.fence();
  const state = useTripStore.getState(),
    expected = snapshot.planner.state.native;
  const calendar = (state.trip as { family_calendar?: { trip_revision?: number } } | null)?.family_calendar;
  if (
    calendar?.trip_revision !== snapshot.view.revision ||
    nativeDraftIdentity(state.days) !== nativeDraftIdentity(expected.days)
  )
    throw mismatch();
  const places = (rows: typeof state.places) =>
    rows.map((p) => ({
      id: p.id,
      name: p.name,
      address: p.address,
      lat: p.lat,
      lng: p.lng,
      family_revision: (p as { family_revision?: number }).family_revision,
    }));
  if (nativeDraftIdentity(places(state.places)) !== nativeDraftIdentity(places(expected.places))) throw mismatch();
  const bookings = (rows: typeof state.reservations) =>
    rows.map((r) => {
      const { travelers: _people, ...rest } = r;
      return rest;
    });
  if (
    nativeDraftIdentity(bookings(state.reservations)) !== nativeDraftIdentity(bookings(snapshot.booking.reservations))
  )
    throw mismatch();
}
export type ImportNativeSnapshot = Snapshot;

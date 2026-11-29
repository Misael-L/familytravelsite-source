import type { TripStoreState } from '../../store/tripStore';
import type { FamilyIdentityRegistry } from './identity';
import type { FamilyDayNote } from './legacy/data/supabase/dayNotes';
import type { FamilyScheduleItem } from './legacy/data/supabase/scheduleItems';
import type { FamilyTripPlace } from './legacy/data/supabase/tripPlaces';
import type { FamilyPlanExportInput } from './legacy/lib/plan/familyPlanIcs';
import { plannerStateSchema } from './plannerStateContract';
import { visitSchema } from './planVisits';

/** A file-view projection of a checked publication, never a new API read or writer. */
export function projectPublishedPlanExport(
  snapshot: Pick<TripStoreState, 'trip' | 'days'>,
  trip: string,
  ids: FamilyIdentityRegistry
): FamilyPlanExportInput {
  const invalid = () => {
    throw new Error('The published plan is not ready.');
  };
  if (!snapshot.trip || snapshot.trip.id !== ids.register('trip', trip)) return invalid();
  const placesById = new Map<string, FamilyTripPlace>();
  const itemsByDayId = new Map<string, FamilyScheduleItem[]>();
  const notesByDayId = new Map<string, FamilyDayNote[]>();
  const days = snapshot.days.map((native) => {
    const day = plannerStateSchema.shape.days.element.parse('family_day' in native ? native.family_day : undefined);
    if (day.trip_id !== trip || ids.uuid('day', native.id) !== day.id) return invalid();
    const items = (native.assignments ?? []).map((assignment) => {
      const visit = visitSchema.parse('family_visit' in assignment ? assignment.family_visit : undefined);
      if (
        visit.trip_id !== trip ||
        visit.trip_day_id !== day.id ||
        visit.deleted_at !== null ||
        ids.uuid('assignment', assignment.id) !== visit.id
      )
        return invalid();
      const location = visit.location;
      if (visit.plan_location_id !== (location?.id ?? null)) return invalid();
      if (location) {
        if (location.trip_id !== trip || location.id !== visit.plan_location_id || location.deleted_at !== null)
          return invalid();
        placesById.set(location.id, {
          id: location.id,
          name: location.name,
          lat: location.latitude,
          lng: location.longitude,
          notes: null,
          timeZone: location.time_zone,
          countryId: location.country_id,
          placeTypeId: null,
          isPrimary: false,
          imageUrl: null,
          familyPlaceCategoryId: location.category?.id ?? null,
          familyPlaceCategoryName: location.category?.name ?? null,
          familyPlaceCategoryColor: location.category?.color ?? null,
          familyPlaceCategoryIcon: location.category?.icon ?? null,
        });
      }
      return {
        id: visit.id,
        tripId: trip,
        activity: visit.activity,
        placeId: location?.id ?? null,
        startsAt: visit.starts_at,
        endsAt: visit.ends_at,
        address: location?.address ?? null,
        timeZone: visit.time_zone,
        sortOrder: visit.sort_order,
        experienceId: null,
        foodId: null,
        linkUrl: null,
      };
    });
    itemsByDayId.set(day.id, items);
    notesByDayId.set(
      day.id,
      (native.notes_items ?? []).map((nativeNote) => {
        const note = plannerStateSchema.shape.notes.element.parse(
          'family_note' in nativeNote ? nativeNote.family_note : undefined
        );
        if (
          note.trip_id !== trip ||
          note.civil_day !== day.civil_day ||
          (note.trip_day_id ? note.trip_day_id !== day.id : day.civil_day === null) ||
          ids.uuid('note', nativeNote.id) !== note.id
        )
          return invalid();
        return {
          id: note.id,
          tripId: trip,
          tripDayId: day.id,
          civilDay: day.civil_day,
          body: [note.body, note.detail].filter(Boolean).join('\n'),
          icon: note.icon,
          sortOrder: note.sort_order,
        };
      })
    );
    return { id: day.id, tripId: trip, civilDay: day.civil_day, dayIndex: day.day_index, title: day.title };
  });
  return { tripTitle: snapshot.trip.title, days, itemsByDayId, placesById, notesByDayId };
}

import type { FamilyIdentityRegistry } from './identity';
import type { RetainedOrdinaryLinks } from './ordinaryBookingRelations';
import type { ProjectedPlannerState } from './plannerProjection';
import { FamilyApiError } from './repository';

/** Read-time compatibility only. Never persist the old catalog selector as a saved-location identity. */
export function reconcilePlannerResources<T extends Record<string, unknown[]>>(
  resources: T,
  state: ProjectedPlannerState,
  ids: FamilyIdentityRegistry,
  retainedBookings: RetainedOrdinaryLinks = new Map(),
  observedFileLocations: ReadonlyMap<number, ReadonlySet<number>> = new Map()
): T {
  const trip = ids.register('trip', state.trip_id),
    pool = new Set(state.locations.map((l) => ids.register('place', l.id))),
    visits = new Set(state.visits.map((v) => ids.register('assignment', v.id)));
  const aliases = new Map(
    state.locations.flatMap((l) =>
      l.source.kind === 'place' && l.source.id
        ? [[ids.register('place', l.source.id), ids.register('place', l.id)]]
        : []
    )
  );
  const invalid = () =>
    new FamilyApiError(
      409,
      'planner_resource_identity',
      'A retained attachment/booking/cost link needs an explicit identity bridge.'
    );
  const place = (value: unknown, retained?: number | null) => {
    if (value == null) return value;
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw invalid();
    if (pool.has(value) || value === retained) return value;
    const saved = aliases.get(value);
    if (saved === undefined) throw invalid();
    return saved;
  };
  return Object.fromEntries(
    Object.entries(resources).map(([key, rows]) => [
      key,
      rows.map((raw) => {
        if (!raw || typeof raw !== 'object') throw invalid();
        const row = { ...raw } as Record<string, unknown>;
        if ('trip_id' in row && row.trip_id !== trip) throw invalid();
        const retained =
          key === 'reservations' && typeof row.id === 'number' ? retainedBookings.get(row.id) : undefined;
        for (const k of ['place_id', 'accommodation_place_id'])
          if (k in row) row[k] = place(row[k], k === 'place_id' ? retained?.place : undefined);
        if (
          row.assignment_id != null &&
          (typeof row.assignment_id !== 'number' ||
            (!visits.has(row.assignment_id) && row.assignment_id !== retained?.visit))
        )
          throw invalid();
        if ('linked_place_ids' in row) {
          if (!Array.isArray(row.linked_place_ids)) throw invalid();
          const observed = key === 'files' && typeof row.id === 'number' ? observedFileLocations.get(row.id) : undefined;
          row.linked_place_ids = row.linked_place_ids.map((value) =>
            observed?.has(value as number) ? value : place(value)
          );
        }
        return row;
      }),
    ])
  ) as T;
}

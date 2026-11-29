import { vi } from 'vitest';
import { buildAssignment, buildPlace } from './factories';

export function makeActions() {
  return {
    loadTrip: vi.fn(async () => undefined),
    loadReservations: vi.fn(async () => undefined),
    loadBudgetItems: vi.fn(async () => undefined),
    loadFiles: vi.fn(async () => undefined),
    refreshDays: vi.fn(async () => undefined),
    addPlace: vi.fn(async () => ({ id: 900, name: 'Rasthof' })),
    updatePlace: vi.fn(async () => undefined),
    deletePlace: vi.fn(async () => undefined),
    deletePlacesMany: vi.fn(async () => undefined),
    updatePlacesMany: vi.fn(async () => undefined),
    addFile: vi.fn(async () => undefined),
    assignPlaceToDay: vi.fn(async () => ({ id: 555 })),
    moveAssignment: vi.fn(async () => undefined),
    removeAssignment: vi.fn(async () => undefined),
    reorderAssignments: vi.fn(async () => undefined),
    setAssignmentEndDay: vi.fn(async () => undefined),
    reorderDays: vi.fn(async () => undefined),
    insertDay: vi.fn(async () => undefined),
    updateDayTitle: vi.fn(async () => undefined),
    addReservation: vi.fn(async () => ({ id: 77 })),
    updateReservation: vi.fn(async () => ({ id: 77 })),
    deleteReservation: vi.fn(async () => undefined),
    setSelectedDay: vi.fn(() => undefined),
  };
}
/** A stop as the rail counts them: an assignment whose place has coordinates. */
export function stopAt(id: number, dayId: number, orderIndex: number, over: Record<string, unknown> = {}) {
  return buildAssignment({
    id,
    day_id: dayId,
    order_index: orderIndex,
    place: buildPlace({ id: 1000 + id, lat: 53 + orderIndex, lng: 10 + orderIndex }),
    ...over,
  });
}

/** A row the rail never shows, because the map cannot put it anywhere. */
export function placeless(id: number, dayId: number, orderIndex: number) {
  return buildAssignment({
    id,
    day_id: dayId,
    order_index: orderIndex,
    place: buildPlace({ id: 2000 + id, lat: null as never, lng: null as never }),
  });
}

export const poi = (over: Record<string, unknown> = {}) => ({
  osm_id: 'node/1',
  name: 'Rasthof Dammer Berge',
  lat: 52.5,
  lng: 8.2,
  category: 'fuel',
  poi_type: 'fuel',
  address: 'A1',
  website: null,
  phone: null,
  opening_hours: null,
  cuisine: null,
  source: 'openstreetmap' as const,
  offRouteKm: 0.4,
  alongKm: 120,
  ...over,
});

export const via = (id: number, dayId: number, afterOrderIndex: number, sequence = 0, lat = 53.2, lng = 10.4) => ({
  id,
  day_id: dayId,
  after_order_index: afterOrderIndex,
  sequence,
  lat,
  lng,
});

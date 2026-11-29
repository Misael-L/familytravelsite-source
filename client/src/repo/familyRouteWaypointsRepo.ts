import { apiClient } from '../api/client';
import { waypointViewSchema, type WaypointSave } from '../integrations/family/routeWaypointContract';
import { requireOnline } from './onlineOnly';

function resource(tripId: number | string) {
  return `/trips/${tripId}/family/route-waypoints`;
}

/** Family waypoint snapshots and revision-checked commands stay online. */
export const familyRouteWaypointsRepo = {
  async read(tripId: number | string) {
    requireOnline();
    return waypointViewSchema.parse((await apiClient.get(resource(tripId))).data);
  },
  async save(tripId: number | string, leg: WaypointSave) {
    requireOnline();
    await apiClient.put(resource(tripId), leg);
  },
};

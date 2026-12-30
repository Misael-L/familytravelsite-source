import type { projectTripPeople } from '../integrations/family/tripPeopleContract';
/** A scoped saved-generation reader, never an authority or a network/cache fallback. */
export type SavedTripPeopleReadPort = (trip: number | string) => Promise<ReturnType<typeof projectTripPeople>>;
let port: SavedTripPeopleReadPort | null = null;
export const currentSavedTripPeopleReadPort = () => port;
export function installSavedTripPeopleReadPort(next: SavedTripPeopleReadPort) {
  if (port) throw new Error('Another saved Trip people reader is already installed.');
  port = next;
  return () => {
    if (port === next) port = null;
  };
}

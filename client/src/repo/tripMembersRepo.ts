import { tripMemberSchema, type TripMember } from '@trek/shared';
import { z } from 'zod';
import { authApi, tripsApi } from '../api/client';
import { tripPeopleReadSelected } from '../integrations/family/tripPeopleReadQualification';
import { readConnectedTrip, writeConnectedTrip } from './onlineTrip';
import { currentPlannerReadPort } from './plannerReadPort';
import { currentSavedTripPeopleReadPort } from './savedTripPeopleReadPort';
import { sessionRead } from './sessionRead';

// Preserve Family color and other server metadata; no traveler is promoted to owner.
const member = tripMemberSchema
  .extend({
    id: z.number().int().positive(),
    selectable: z.boolean().optional(),
    is_active: z.boolean().optional(),
    owner_eligible: z.boolean().optional(),
  })
  .loose();
type RosterMember = z.infer<typeof member>;
const roster = z
  .object({
    owner: member.nullish(),
    members: z.array(member),
    directory: z.array(member).optional(),
    management_enabled: z.literal(false).optional(),
  })
  .loose();
const directory = z.object({ users: z.array(member) });
export interface TripRoster {
  owner?: RosterMember;
  members: RosterMember[];
  directory?: RosterMember[];
  management_enabled?: false;
}
async function readRoster(tripId: number): Promise<TripRoster> {
  const planner = currentPlannerReadPort();
  const data = roster.parse(planner?.members ? await planner.members(tripId) : await tripsApi.getMembers(tripId));
  if (tripPeopleReadSelected()) {
    const complete =
      data.management_enabled === false &&
      data.directory !== undefined &&
      [...data.members, ...(data.owner ? [data.owner] : [])].every(
        (row) => typeof row.selectable === 'boolean' && typeof row.is_active === 'boolean'
      );
    if (!complete)
      throw new Error('A current complete Family people read is required. Reconnect before selecting people.');
  }
  return { ...data, owner: data.owner ?? undefined };
}
function travelers(data: TripRoster): TripMember[] {
  const unique = new Map<number, RosterMember>();
  for (const row of [...(data.owner ? [data.owner] : []), ...data.members])
    if (row.selectable !== false && !unique.has(row.id)) unique.set(row.id, row);
  return [...unique.values()];
}
/** The canonical trip bundle remains the cache writer. Dialog reads do not overwrite it. */
export const tripMembersRepo = {
  roster: (tripId: number) => readConnectedTrip(() => readRoster(tripId)),
  list: (tripId: number): Promise<TripMember[]> =>
    sessionRead(
      async () => travelers(await readRoster(tripId)),
      async (session) => {
        if (tripPeopleReadSelected()) {
          const saved = currentSavedTripPeopleReadPort();
          if (!saved) throw new Error('Reconnect for a current complete Family people read.');
          return travelers(roster.parse(await saved(tripId)));
        }
        return currentPlannerReadPort()?.members
          ? travelers(await readRoster(tripId))
          : z
              .array(member)
              .parse(await session.db.tripMembers.where('tripId').equals(tripId).toArray())
              .filter((row) => row.selectable !== false);
      }
    ),
  directory: () => readConnectedTrip(async () => directory.parse(await authApi.listUsers())),
  add: (tripId: number, identifier: string) => writeConnectedTrip<void>(() => tripsApi.addMember(tripId, identifier)),
  remove: (tripId: number, userId: number) => writeConnectedTrip<void>(() => tripsApi.removeMember(tripId, userId)),
  transfer: (tripId: number, userId: number) =>
    writeConnectedTrip<void>(() => tripsApi.transferOwnership(tripId, userId)),
  createGuest: (tripId: number, name: string) => writeConnectedTrip<void>(() => tripsApi.createGuest(tripId, name)),
  renameGuest: (tripId: number, userId: number, name: string) =>
    writeConnectedTrip<void>(() => tripsApi.renameGuest(tripId, userId, name)),
  deleteGuest: (tripId: number, userId: number) => writeConnectedTrip<void>(() => tripsApi.deleteGuest(tripId, userId)),
};

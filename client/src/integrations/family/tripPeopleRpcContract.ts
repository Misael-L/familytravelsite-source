import { locationId } from './planLocationContract';
import { parseTripPeopleCommand, tripPeopleKind, type TripPeopleKind } from './tripPeopleCommandContract';
export const tripPeopleRpcNames = {
  membership: [
    'get_family_trip_membership_context_v1',
    'save_family_trip_membership_v1',
    'get_family_trip_membership_outcome_v1',
  ],
  guest: ['get_family_trip_guest_context_v1', 'save_family_trip_guest_v1', 'get_family_trip_guest_outcome_v1'],
  owner: ['get_family_trip_owner_context_v1', 'save_family_trip_owner_v1', 'get_family_trip_owner_outcome_v1'],
} as const;
export const isTripPeopleRpc = (name: string | undefined) =>
  Object.values(tripPeopleRpcNames).some((names) => names.some((n) => n === name));
function fail(): never {
  throw Error('The original Trip people source or sign-in changed.');
}
export function tripPeopleRpcRequest(name: string, raw: unknown) {
  const kind = (Object.keys(tripPeopleRpcNames) as TripPeopleKind[]).find((k) =>
    tripPeopleRpcNames[k].some((n) => n === name)
  );
  if (!kind || !raw || typeof raw !== 'object' || Array.isArray(raw)) return fail();
  const p = raw as Record<string, unknown>,
    mode = tripPeopleRpcNames[kind].findIndex((n) => n === name);
  if (mode === 0) {
    const field = kind === 'membership' ? 'p_person_id' : kind === 'guest' ? 'p_guest_person_id' : 'p_target_person_id';
    if (Object.keys(p).sort().join(',') !== [field, 'p_trip_id'].sort().join(',')) return fail();
    return {
      kind,
      mode,
      command: undefined,
      args: {
        p_trip_id: locationId.parse(p.p_trip_id),
        [field]: kind === 'guest' && p[field] === null ? null : locationId.parse(p[field]),
      },
    };
  }
  if (
    Object.keys(p).sort().join(',') !== (mode === 2 ? 'p_cancel,p_command' : 'p_command') ||
    (mode === 2 && typeof p.p_cancel !== 'boolean')
  )
    return fail();
  const command = parseTripPeopleCommand(p.p_command);
  if (tripPeopleKind(command) !== kind) return fail();
  return {
    kind,
    mode,
    command,
    args: { p_command: command, ...(mode === 2 ? { p_cancel: p.p_cancel as boolean } : {}) },
  };
}

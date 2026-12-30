import { completeTripGovernanceProfileEnabled } from './completeTripGovernanceProfile';

const readArguments: Record<string, 'p_trip_id' | 'p_family_id'> = {
  get_family_trip_people_view_v1: 'p_trip_id',
  list_family_permission_policies: 'p_family_id',
};
/** Named reads used by the qualified website; SQL still authorizes its current actor. */
export function allowsTripGovernanceReadRpc(name: string | undefined, body?: BodyInit | null): boolean | undefined {
  if (!name || !Object.prototype.hasOwnProperty.call(readArguments, name)) return;
  if (!completeTripGovernanceProfileEnabled() || typeof body !== 'string' || body.length > 1024) return false;
  try {
    const p: unknown = JSON.parse(body);
    if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
    const field = readArguments[name],
      value = (p as Record<string, unknown>)[field];
    return (
      Object.keys(p).join(',') === field &&
      typeof value === 'string' &&
      /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value)
    );
  } catch {
    return false;
  }
}

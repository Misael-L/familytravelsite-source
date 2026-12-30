import { parseGuestCopyCommand } from './guestCopyContract';
import { locationId } from './planLocationContract';
export const guestCopyRpcNames = [
  'get_family_trip_guest_copy_write_context_v3',
  'copy_family_trip_with_guest_identities_v3',
  'get_family_trip_guest_copy_outcome_v3',
] as const;
export const isGuestCopyRpc = (name: string | undefined) => guestCopyRpcNames.some((value) => value === name);
function fail(): never {
  throw new Error('The original guest Copy source or sign-in changed.');
}
export function guestCopyRpcRequest(name: string, raw: unknown) {
  const mode = guestCopyRpcNames.findIndex((value) => value === name);
  if (mode < 0 || !raw || typeof raw !== 'object' || Array.isArray(raw)) return fail();
  const p = raw as Record<string, unknown>;
  if (mode === 0) {
    if (Object.keys(p).join(',') !== 'p_trip_id') return fail();
    return { mode, command: undefined, args: { p_trip_id: locationId.parse(p.p_trip_id) } };
  }
  if (
    Object.keys(p).sort().join(',') !== (mode === 2 ? 'p_cancel,p_command' : 'p_command') ||
    (mode === 2 && typeof p.p_cancel !== 'boolean')
  )
    return fail();
  const command = parseGuestCopyCommand(p.p_command);
  return { mode, command, args: { p_command: command, ...(mode === 2 ? { p_cancel: p.p_cancel as boolean } : {}) } };
}

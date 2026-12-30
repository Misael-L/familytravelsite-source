import { guestCopyRpcRequest, isGuestCopyRpc } from './guestCopyRpcContract';
import { isNewTripRpc, parseNewTripRpc } from './newTripSdkBoundary';
import { isTripCoverRpcV2, tripCoverRpcRequestV2 } from './tripCoverRpcContract';
import { tripGovernanceFallbackQualified } from './tripGovernanceFallbackProfile';
import { isTripMetadataRpc, tripMetadataRpcRequest } from './tripMetadataRpcContract';
import { isTripPeopleRpc, tripPeopleRpcRequest } from './tripPeopleRpcContract';
import { isTripSharingRpc, tripSharingRpcRequest } from './tripSharingRpcContract';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const emptyReads = new Set(['get_my_auth_bootstrap', 'get_my_profile_display_preferences']);
const tripReads = new Set(['get_family_complete_planner_view_v8', 'get_family_trip_people_view_v1']);
const familyReads = new Set([
  'list_family_export_jobs',
  'list_family_permission_policies',
  'get_my_effective_features',
  'get_my_effective_map_settings',
  'get_my_effective_preferences',
  'count_my_unread_notifications',
]);
function ids(raw: unknown, fields: string[]): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const p = raw as Record<string, unknown>;
  return (
    Object.keys(p).sort().join(',') === [...fields].sort().join(',') &&
    fields.every((k) => typeof p[k] === 'string' && uuid.test(p[k]))
  );
}
function recoveryOutcome(name: string, raw: unknown) {
  return isNewTripRpc(name)
    ? parseNewTripRpc(name, raw)
    : isTripCoverRpcV2(name)
      ? tripCoverRpcRequestV2(name, raw)
      : isTripMetadataRpc(name)
        ? tripMetadataRpcRequest(name, raw)
        : isTripPeopleRpc(name)
          ? tripPeopleRpcRequest(name, raw)
          : isGuestCopyRpc(name)
            ? guestCopyRpcRequest(name, raw)
            : isTripSharingRpc(name)
              ? tripSharingRpcRequest(name, raw)
              : null;
}
/** Deny first. An RPC beginning with get_ can allocate an upload or cancel a
 * request. Only these reviewed reads and typed, non-cancelling outcomes pass.
 * Authorization and original-owner/session validation remain server duties. */
export function allowsTripGovernanceFallbackRpc(name: string | undefined, body?: BodyInit | null): boolean {
  if (
    !tripGovernanceFallbackQualified() ||
    !name ||
    typeof body !== 'string' ||
    new TextEncoder().encode(body).length > 270336
  )
    return false;
  try {
    const raw: unknown = JSON.parse(body);
    if (emptyReads.has(name))
      return !!raw && typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length === 0;
    if (tripReads.has(name)) return ids(raw, ['p_trip_id']);
    if (familyReads.has(name)) return ids(raw, ['p_family_id']);
    if (name === 'authorize_family_export_download') return ids(raw, ['p_family_id', 'p_job_id']);
    const request = recoveryOutcome(name, raw);
    return !!request && request.mode >= 2 && 'p_cancel' in request.args && request.args.p_cancel === false;
  } catch {
    return false;
  }
}
/** Reads of the configured backend are named here. RPCs always use the typed
 * POST branch, and Edge endpoints never acquire authority through GET/HEAD. */
export function allowsTripGovernanceFallbackGet(url: URL): boolean {
  return (
    /^\/rest\/v1\/[a-z][a-z0-9_]*$/.test(url.pathname) ||
    ['/auth/v1/health', '/auth/v1/user', '/auth/v1/factors', '/auth/v1/.well-known/jwks.json'].includes(url.pathname) ||
    /^\/storage\/v1\/object\/(?:public|sign|authenticated)\//.test(url.pathname)
  );
}

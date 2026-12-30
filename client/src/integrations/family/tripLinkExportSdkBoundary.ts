import { getSupabaseUrl } from '@family/backend/supabase/env';
import {
  completeTripGovernanceProfileEnabled,
  tripGovernanceHostedProfileSelected,
} from './completeTripGovernanceProfile';
import { photoTrackingExportRequestQualified } from './photoTrackingExportQualification';
import { tripExternalCoverExportRequestQualified } from './tripExternalCoverExportQualification';
import { tripLinkExportReadQualified, tripLinkExportRequestQualified } from './tripLinkExportQualification';
import { tripInvitationExportRequestQualified } from './tripSharingQualification';
const RPC = 'request_family_trip_link_export_v1';
const INVITATION_RPC = 'request_family_trip_invitation_export_v1';
const TRACKING_RPC = 'request_family_photo_tracking_export_v1';
const COVER_RPC = 'request_family_trip_external_cover_export_v1';
const id = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
function args(body: BodyInit | null | undefined, keys: string) {
  if (typeof body !== 'string' || body.length > 1024) return false;
  try {
    const p: unknown = JSON.parse(body);
    return (
      !!p &&
      typeof p === 'object' &&
      !Array.isArray(p) &&
      Object.keys(p).sort().join(',') === keys.split(' ').sort().join(',') &&
      Object.values(p).every((v) => typeof v === 'string' && id.test(v))
    );
  } catch {
    return false;
  }
}
/** Exact named dispatch only; SQL and the fixed transport still authorize the current requester. */
export function allowsTripLinkExportRpc(
  name: string | undefined,
  body: BodyInit | null | undefined,
  primary: string | undefined
): boolean | undefined {
  if (name === 'request_family_trip_identity_export_v1' || name === 'request_family_trip_metadata_export_v1')
    return primary === 'write' && completeTripGovernanceProfileEnabled() && args(body, 'p_family_id');
  if (name === INVITATION_RPC)
    return primary === 'write' && tripInvitationExportRequestQualified() && args(body, 'p_family_id');
  if (name === TRACKING_RPC)
    return primary === 'write' && photoTrackingExportRequestQualified() && args(body, 'p_family_id');
  if (name === COVER_RPC)
    return primary === 'write' && tripExternalCoverExportRequestQualified() && args(body, 'p_family_id');
  if (name === RPC) return primary === 'write' && tripLinkExportRequestQualified() && args(body, 'p_family_id');
  if (!tripLinkExportReadQualified() || !['read', 'write'].includes(primary ?? '')) return;
  if (name === 'authorize_family_export_download') return args(body, 'p_family_id p_job_id');
  if (name === 'list_family_export_jobs') return args(body, 'p_family_id');
}
export function allowsTripLinkExportSigning(url: URL, body: BodyInit | null | undefined) {
  return (
    tripLinkExportReadQualified() &&
    url.origin === getSupabaseUrl() &&
    !url.search &&
    url.pathname === '/functions/v1/get-family-export-download' &&
    args(body, 'family_id job_id')
  );
}
/** Installed alongside the primary fence. Local rehearsals also use this exact
 * guard when the hosted primary profile is deliberately unselected. */
export function tripLinkExportFetch(next: typeof fetch): typeof fetch {
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), globalThis.location?.origin);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const name = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z0-9_]+)$/)?.[1];
    if (
      name === RPC ||
      name === COVER_RPC ||
      name === TRACKING_RPC ||
      name === INVITATION_RPC ||
      (tripGovernanceHostedProfileSelected() &&
        ['request_family_trip_identity_export_v1', 'request_family_trip_metadata_export_v1'].includes(name ?? ''))
    ) {
      if (
        url.origin !== getSupabaseUrl() ||
        url.username ||
        url.password ||
        url.hash ||
        url.search ||
        method !== 'POST' ||
        !allowsTripLinkExportRpc(name, init?.body, 'write')
      )
        throw Error('Trip export request is not qualified.');
    } else if (
      (url.origin === 'http://127.0.0.1:58071' || tripGovernanceHostedProfileSelected()) &&
      (name === 'authorize_family_export_download' ||
        name === 'list_family_export_jobs' ||
        url.pathname === '/functions/v1/get-family-export-download')
    ) {
      const allowed = name
        ? allowsTripLinkExportRpc(name, init?.body, 'read')
        : allowsTripLinkExportSigning(url, init?.body);
      if (
        url.origin !== getSupabaseUrl() ||
        url.username ||
        url.password ||
        url.hash ||
        url.search ||
        method !== 'POST' ||
        !allowed
      )
        throw Error('Trip export read scope changed.');
    }
    return next(input, init);
  };
}

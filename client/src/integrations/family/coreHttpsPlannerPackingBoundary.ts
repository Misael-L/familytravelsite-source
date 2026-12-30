import { FAMILY_AVATAR_BUCKET, SIGNED_URL_EXPIRES_SEC } from '@family/backend/supabase/personAvatars';
import { TRIP_COVER_PATH, TRIP_COVER_SIGN_SECONDS } from '@family/backend/supabase/tripCovers';
import { allowsCompleteBookingRpc, isCompleteBookingRequest } from './bookingBoundary';
import { completePlannerProfileEnabled } from './completePlannerProfile';
import { tripGovernanceHostedProfileSelected } from './completeTripGovernanceProfile';
import {
  coreHttpsCombinedProfileEnabled,
  coreHttpsPlannerPackingProfileEnabled,
} from './coreHttpsPlannerPackingProfile';
import { primaryCoreMode, type PrimaryCoreMode } from './corePrimaryProfile';
import { allowsCompleteCostsPost, allowsCompleteCostsRpc } from './costsSdkBoundary';
import { FamilyApiError } from './errors';
import { allowsCompleteFilesPost, allowsCompleteFilesRpc } from './fileSdkBoundary';
import { isGuestCopyRpc } from './guestCopyRpcContract';
import { allowsGuestCopyRpc } from './guestCopySdkBoundary';
import { allowsNewTripPhotoSelection } from './newTripPhotoSelectionSdkBoundary';
import { allowsNewTripRpc, allowsNewTripUpload, isNewTripRpc } from './newTripSdkBoundary';
import { allowsPublicTripRead } from './publicTripReadBoundary';
import { hostedRoadtripToursTripId, isHostedMexicoPreview, routePlanningPreviewTripId } from './routePlanningPreview';
import type { FamilyRequest } from './transport';
import { isTripCoverRpcV2 } from './tripCoverRpcContract';
import { allowsTripCoverRpcV2, allowsTripCoverUploadV2 } from './tripCoverSdkBoundary';
import { allowsTripCoverPhotoSelection } from './tripCoverSelectionSdkBoundary';
import { allowsTripGovernanceFallbackGet, allowsTripGovernanceFallbackRpc } from './tripGovernanceFallbackBoundary';
import { tripGovernanceFallbackSelected } from './tripGovernanceFallbackProfile';
import { allowsTripGovernanceReadRpc } from './tripGovernanceReadBoundary';
import { allowsTripLinkExportRpc, allowsTripLinkExportSigning } from './tripLinkExportSdkBoundary';
import { isTripMetadataRpc } from './tripMetadataRpcContract';
import { allowsTripMetadataRpc, allowsTripMetadataUpload } from './tripMetadataSdkBoundary';
import { isTripPeopleRpc } from './tripPeopleRpcContract';
import { allowsTripPeopleRpc } from './tripPeopleSdkBoundary';
import { allowsTripPlaceSearchRpc } from './tripPlaceSearchSdkBoundary';
import { isTripSharingRpc } from './tripSharingRpcContract';
import { allowsTripSharingRpc } from './tripSharingSdkBoundary';

const reads = new Set([
  'get_family_complete_planner_view_v1',
  'get_family_trip_calendar_v1',
  'get_my_auth_bootstrap',
  'get_my_effective_features',
  'get_my_effective_map_settings',
  'get_my_effective_preferences',
  'count_my_unread_notifications',
  'catalog_media_variants_for_assets',
  'get_family_trip_planner_view_v1',
  'get_family_trip_planner_state_v1',
  'get_family_trip_booking_view_v1',
  'get_family_trip_transport_booking_view_v1',
  'get_family_trip_transport_booking_view_v3',
  'get_family_plan_governance_v1',
  'get_family_native_plan_receipt_v1',
  'get_family_native_plan_receipt_v2',
  'get_family_native_arrangement_receipt_v1',
  'get_family_trip_location_v1',
  'list_family_trip_locations_v1',
  'get_family_trip_visit_v1',
  'list_family_trip_visits_v1',
  'get_family_trip_location_form_v1',
  'get_family_trip_visit_form_v1',
  'get_family_trip_location_form_receipt_v1',
  'get_family_trip_visit_form_receipt_v1',
  'get_family_trip_visit_classification_v1',
  'get_family_trip_visit_timing_revision_v1',
  'get_family_trip_tasks_v1',
  'get_family_trip_packing_v1',
  'list_family_trip_packing_trash_v1',
  'get_family_trip_packing_receipt_v1',
  'get_family_trip_packing_group_receipt_v1',
  'get_family_collection_library_v1',
  'get_family_collection_page_v1',
]);
const adminReads = new Set([
  'get_family_preference_defaults',
  'get_family_map_settings',
  'list_family_packing_templates',
  'list_family_place_categories',
  'get_family_identity_assurance',
  'get_family_file_policy',
  'list_family_feature_controls',
  'list_feature_rollout_events',
  'get_family_notification_defaults',
  'list_family_export_jobs',
  'list_family_audit_events',
]);
const primaryMetadataReads = new Set([
  'get_my_profile_display_preferences',
  'list_family_trip_trash',
  'list_family_trip_cover_paths_v1',
]);
const commands = new Set([
  'create_family_native_plan_v1',
  'cancel_family_native_plan_v1',
  'create_family_trip_plan_entry_v1',
  'arrange_family_native_visits_v1',
  'mutate_family_trip_location_v1',
  'mutate_family_trip_visit_v1',
  'save_family_trip_location_form_v1',
  'save_family_trip_visit_form_v1',
  'set_family_trip_visit_timing_v1',
  'classify_family_trip_visit_untimed_v1',
  'execute_family_trip_packing_v1',
  'execute_family_trip_packing_group_v1',
]);
const auth = new Set(['/auth/login', '/auth/logout', '/auth/mfa/verify-login']);
const primaryAuthContinuations = new Set([
  '/auth/mfa/setup',
  '/auth/mfa/enable',
  '/auth/forgot-password',
  '/auth/reset-password',
]);
const nativeCommands = [
  /^\/trips\/[^/]+\/family\/planner-(?:create|arrange|editor)-command$/,
  /^\/trips\/[^/]+\/family\/plan-entries$/,
  /^\/trips\/[^/]+\/family\/(?:plan-locations|visits)\/[^/]+\/(?:form|trash|restore)$/,
  /^\/trips\/[^/]+\/family\/packing\/(?:commands|group-commands)$/,
];
const nativeTaskCommand = /^\/trips\/[^/]+\/family\/tasks\/commands$/;
const nativeBookingCommand = /^\/trips\/[^/]+\/family\/booking-create(?:\/(?:outcome|cancel))?$/;
// These application routes always construct p_cancel:false; SDK validation repeats the read-only fence.
const nativeBookingCheck =
  /^\/trips\/[^/]+\/family\/(?:booking-create|transport-document\/[^/]+|transport-conversion\/[^/]+)\/outcome$/;
const stayManagementRead = /^\/trips\/[^/]+\/family\/stay-management\/(?:context|page|outcome)$/;
const bookingRpcs = new Set([
  'get_family_booking_creation_context_v1',
  'create_family_booking_v1',
  'get_family_booking_creation_outcome_v1',
]);
function allowsNativeBooking(request: Pick<FamilyRequest, 'method' | 'pathname'>, primary: PrimaryCoreMode) {
  if (request.method !== 'POST') return false;
  if (
    primary === 'write' &&
    completePlannerProfileEnabled() &&
    /^\/trips\/[^/]+\/family\/(?:stay-management\/(?:commands|cancel)|transport-(?:document|conversion)\/[^/]+(?:\/cancel)?)$/.test(
      request.pathname
    )
  )
    return true;
  if ((primary === 'write' || primary === 'read') && stayManagementRead.test(request.pathname)) return true;
  if (primary === 'write')
    return nativeBookingCommand.test(request.pathname) || nativeBookingCheck.test(request.pathname);
  return primary === 'read' && nativeBookingCheck.test(request.pathname);
}
const taskReads = new Set(['get_family_trip_task_receipt_v1', 'list_family_trip_task_trash_v1']);
const roadtripToursReads = new Set([
  'get_family_route_preferences_v1',
  'get_family_route_waypoints_v1',
  'get_family_trip_tours_v1',
]);
const mexicoTripReads = new Set([
  'get_family_trip_journal_v1',
  'get_family_trip_collab_notes_v1',
  'get_family_trip_collab_links_v1',
  'get_family_trip_collab_chat_v1',
  'get_family_trip_collab_chat_updates_v2',
  'get_family_trip_collab_polls_v1',
]);

function refused(taskEnabled: boolean, primary?: PrimaryCoreMode): never {
  if (primary === 'read') {
    throw new FamilyApiError(503, 'family_writes_paused', 'Changes are paused. Previously queued work is retained.');
  }
  if (primary === 'blocked') {
    throw new FamilyApiError(503, 'family_release_origin_mismatch', 'This build cannot connect from this website.');
  }
  if (primary === 'write') {
    throw new FamilyApiError(501, 'family_core_scope', 'This action is not yet enabled in this release.');
  }
  throw new FamilyApiError(
    501,
    taskEnabled ? 'isolated_task_planner_packing_only' : 'isolated_planner_packing_only',
    taskEnabled
      ? 'This isolated HTTPS profile qualifies task, planner and base packing commands only. Other work remains retained.'
      : 'This isolated HTTPS profile qualifies planner and base packing commands only. Other work remains retained.'
  );
}
function allowsFallbackApplicationRequest(
  request: Pick<FamilyRequest, 'method' | 'pathname'>,
  primary: PrimaryCoreMode
): boolean {
  if (!tripGovernanceFallbackSelected()) return false;
  if (request.method === 'POST' && (auth.has(request.pathname) || primaryAuthContinuations.has(request.pathname)))
    return true;
  refused(true, primary);
}
/** Native transport and installed SDK both refuse unrelated writes before dispatch. */
export function assertCoreHttpsPlannerPackingRequest(request: Pick<FamilyRequest, 'method' | 'pathname'>) {
  const primary = primaryCoreMode();
  if (primary === 'blocked') refused(true, primary);
  if (!coreHttpsPlannerPackingProfileEnabled() || ['GET', 'HEAD'].includes(request.method)) return;
  const taskEnabled = coreHttpsCombinedProfileEnabled();
  if (allowsFallbackApplicationRequest(request, primary)) return;
  if (isCompleteBookingRequest(request.method, request.pathname) || allowsNativeBooking(request, primary)) return;
  if (
    (primary === 'write' || primary === 'read') &&
    request.method === 'POST' &&
    primaryAuthContinuations.has(request.pathname)
  )
    return;
  if (
    primary === 'write' &&
    request.method === 'POST' &&
    /^\/trips\/[^/]+\/(?:restore|copy|family\/calendar)$/.test(request.pathname)
  )
    return;
  if (
    request.method === 'POST' &&
    (auth.has(request.pathname) ||
      (primary !== 'read' &&
        (nativeCommands.some((p) => p.test(request.pathname)) ||
          (taskEnabled && nativeTaskCommand.test(request.pathname)))))
  )
    return;
  refused(taskEnabled, primary);
}
function passwordFlowBody(body: BodyInit | null | undefined, field: 'email' | 'password'): boolean {
  if (typeof body !== 'string') return false;
  try {
    const value = JSON.parse(body);
    if (!value || typeof value[field] !== 'string' || !value[field].trim()) return false;
    return Object.entries(value).every(([key, item]) => {
      if (key === field) return true;
      // This client uses implicit email callbacks. The installed Auth SDK
      // includes null PKCE fields even when PKCE is not enabled.
      if (key === 'code_challenge' || key === 'code_challenge_method') return item === null;
      if (field === 'email' && key === 'gotrue_meta_security') {
        return (
          item !== null &&
          typeof item === 'object' &&
          !Array.isArray(item) &&
          Object.entries(item).every(([name, token]) => name === 'captcha_token' && typeof token === 'string')
        );
      }
      return false;
    });
  } catch {
    return false;
  }
}
function allowsRecoveredPasswordUpdate(url: URL, primary: PrimaryCoreMode, body?: BodyInit | null): boolean {
  return (
    (primary === 'write' || primary === 'read') &&
    url.pathname === '/auth/v1/user' &&
    !url.search &&
    passwordFlowBody(body, 'password')
  );
}
function authWriteAllowed(url: URL, primary: PrimaryCoreMode, body?: BodyInit | null): boolean {
  if (url.pathname === '/auth/v1/token') return /^\?grant_type=(?:password|refresh_token)$/.test(url.search);
  if (url.pathname === '/auth/v1/logout') return !url.search || /^\?scope=(?:global|local|others)$/.test(url.search);
  if (url.pathname === '/auth/v1/recover' && (primary === 'write' || primary === 'read')) {
    const query = [...url.searchParams];
    return (
      query.length === 1 &&
      query[0][0] === 'redirect_to' &&
      query[0][1] === `${window.location.origin}/reset-password` &&
      passwordFlowBody(body, 'email')
    );
  }
  if (url.pathname === '/auth/v1/factors' && !url.search && (primary === 'write' || primary === 'read')) {
    if (typeof body !== 'string') return false;
    try {
      const factor = JSON.parse(body);
      return (
        factor?.factor_type === 'totp' &&
        factor.friendly_name === 'Family Travel' &&
        Object.keys(factor).every((key) => key === 'factor_type' || key === 'friendly_name')
      );
    } catch {
      return false;
    }
  }
  return /^\/auth\/v1\/factors\/[0-9a-f-]+\/(?:challenge|verify)$/.test(url.pathname) && !url.search;
}
function scopedTripReadAllowed(trip: string | null, body: BodyInit | null | undefined): boolean {
  if (!trip || typeof body !== 'string') return false;
  try {
    return JSON.parse(body)?.p_trip_id === trip;
  } catch {
    return false;
  }
}

function allowsRpc(
  pathname: string,
  taskEnabled: boolean,
  primary: PrimaryCoreMode,
  body: BodyInit | null | undefined
) {
  const name = pathname.match(/^\/rest\/v1\/rpc\/([a-z0-9_]+)$/)?.[1];
  if (tripGovernanceFallbackSelected()) return allowsTripGovernanceFallbackRpc(name, body);
  const governanceRead = allowsTripGovernanceReadRpc(name, body);
  if (governanceRead !== undefined) return governanceRead;
  const exportAllowed = allowsTripLinkExportRpc(name, body, primary);
  if (exportAllowed !== undefined) return exportAllowed;
  if (name === 'search_family_trip_places_v1') return allowsTripPlaceSearchRpc(body, primary);
  if (isNewTripRpc(name)) return allowsNewTripRpc(name, body, primary === 'write');
  if (isTripCoverRpcV2(name)) return allowsTripCoverRpcV2(name, body, primary === 'write');
  if (isTripSharingRpc(name)) return allowsTripSharingRpc(name, body, primary);
  if (isTripMetadataRpc(name)) return allowsTripMetadataRpc(name, body, primary === 'write');
  if (isGuestCopyRpc(name)) return allowsGuestCopyRpc(name, body);
  if (isTripPeopleRpc(name)) return allowsTripPeopleRpc(name, body);
  return (
    allowsCompleteCostsRpc(name, body) ??
    allowsCompleteFilesRpc(name, body) ??
    allowsCompleteBookingRpc(name, body) ??
    allowsCompletePlannerCandidateRpc(name, body) ??
    allowsDocumentRead(name, primary, body) ??
    allowsCoreRpc(pathname, taskEnabled, primary, body)
  );
}
function allowsCompletePlannerCandidateRpc(name: string | undefined, body: BodyInit | null | undefined) {
  if (!completePlannerProfileEnabled()) return undefined;
  if (
    [
      'save_family_transport_document_v1',
      'convert_family_transport_document_v1',
      'create_family_stay_companions_v1',
      'change_family_stay_v1',
      'review_family_stay_creation_v1',
      'review_family_stay_change_v1',
    ].includes(name ?? '')
  )
    return true;
  if (
    ![
      'get_family_transport_document_outcome_v1',
      'get_family_transport_conversion_outcome_v1',
      'get_family_stay_creation_outcome_v1',
      'get_family_stay_change_outcome_v1',
      'get_family_stay_creation_review_outcome_v2',
      'get_family_stay_change_review_outcome_v2',
    ].includes(name ?? '')
  )
    return undefined;
  if (typeof body !== 'string') return false;
  try {
    const value = JSON.parse(body);
    return (
      value !== null &&
      typeof value === 'object' &&
      typeof value.p_cancel === 'boolean' &&
      Object.keys(value).sort().join(',') === 'p_cancel,p_command'
    );
  } catch {
    return false;
  }
}
function allowsDocumentRead(name: string | undefined, primary: PrimaryCoreMode, body: BodyInit | null | undefined) {
  if (
    name === 'get_family_stay_management_view_v1' ||
    name === 'get_family_stay_creation_context_v1' ||
    name === 'get_family_stay_change_context_v1' ||
    name === 'get_family_stay_creation_review_outcome_v1' ||
    name === 'get_family_stay_change_review_outcome_v1'
  )
    return primary === 'write' || primary === 'read';
  if (
    [
      'get_family_stay_creation_outcome_v1',
      'get_family_stay_change_outcome_v1',
      'get_family_stay_creation_review_outcome_v2',
      'get_family_stay_change_review_outcome_v2',
    ].includes(name ?? '')
  )
    return (primary === 'write' || primary === 'read') && readOnlyBookingOutcome(body);
  if (
    name === 'get_family_transport_document_context_v1' ||
    name === 'get_family_transport_catalog_source_v1' ||
    name === 'get_family_transport_conversion_context_v1' ||
    name === 'get_family_transport_conversion_v1'
  )
    return primary === 'write' || primary === 'read';
  if (name === 'get_family_transport_document_outcome_v1' || name === 'get_family_transport_conversion_outcome_v1')
    return (primary === 'write' || primary === 'read') && readOnlyBookingOutcome(body);
  return undefined;
}
function allowsCoreRpc(
  pathname: string,
  taskEnabled: boolean,
  primary: PrimaryCoreMode,
  body: BodyInit | null | undefined
) {
  const name = pathname.match(/^\/rest\/v1\/rpc\/([a-z0-9_]+)$/)?.[1];
  if (!name) return false;
  if (bookingRpcs.has(name)) return allowsBookingRpc(name, primary, body);
  const primaryRead = primary === 'write' || primary === 'read';
  if (reads.has(name) || (taskEnabled && taskReads.has(name))) return true;
  if (primaryRead && (adminReads.has(name) || primaryMetadataReads.has(name))) return true;
  if (name === 'restore_family_trip' || name === 'copy_family_trip_v1') return primary === 'write';
  if (roadtripToursReads.has(name)) return scopedTripReadAllowed(hostedRoadtripToursTripId(), body);
  if (mexicoTripReads.has(name))
    return isHostedMexicoPreview() && scopedTripReadAllowed(routePlanningPreviewTripId(), body);
  if (
    [
      'create_family_trip_proposal_v1',
      'create_family_trip_proposal_v2',
      'revise_family_trip_calendar_v1',
      'revise_family_trip_calendar_v2',
      'save_family_trip_day_note_v2',
      'save_family_trip_day_note_v3',
      'delete_family_trip_day_note_v2',
    ].includes(name)
  )
    return primary === 'write';
  return primary !== 'read' && (commands.has(name) || (taskEnabled && name === 'execute_family_trip_task_v1'));
}

function allowsBookingRpc(name: string, primary: PrimaryCoreMode, body: BodyInit | null | undefined) {
  if (primary === 'write') return true;
  if (primary !== 'read') return false;
  return (
    name === 'get_family_booking_creation_context_v1' ||
    (name === 'get_family_booking_creation_outcome_v1' && readOnlyBookingOutcome(body))
  );
}

/** The outcome RPC can also cancel. A paused build may only send its explicit read form. */
function readOnlyBookingOutcome(body: BodyInit | null | undefined): boolean {
  if (typeof body !== 'string') return false;
  try {
    const p = JSON.parse(body);
    return (
      p !== null &&
      typeof p === 'object' &&
      p.p_cancel === false &&
      Object.keys(p).sort().join(',') === 'p_cancel,p_command'
    );
  } catch {
    return false;
  }
}

// The Storage API authorizes each private object even when several are requested.
const avatarUuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const avatarObjectPath = new RegExp(`^${avatarUuid}/people/${avatarUuid}/${avatarUuid}\\.(?:jpe?g|png|gif|webp|avif)$`);

function allowsAvatarSigning(url: URL, body?: BodyInit | null): boolean {
  if (url.search || url.pathname !== `/storage/v1/object/sign/${FAMILY_AVATAR_BUCKET}` || typeof body !== 'string')
    return false;
  try {
    const { expiresIn, paths } = JSON.parse(body) as { expiresIn?: unknown; paths?: unknown };
    return (
      expiresIn === SIGNED_URL_EXPIRES_SEC &&
      Array.isArray(paths) &&
      paths.length > 0 &&
      paths.every((path: unknown) => typeof path === 'string' && avatarObjectPath.test(path))
    );
  } catch {
    return false;
  }
}

function allowsMexicoMediaSigning(url: URL): boolean {
  return (
    !url.search &&
    /^\/storage\/v1\/object\/sign\/(?:journey-media|trip-files)(?:\/.+)?$/.test(url.pathname) &&
    isHostedMexicoPreview() &&
    routePlanningPreviewTripId() !== null
  );
}

function allowsTripCoverSigning(url: URL, body?: BodyInit | null): boolean {
  if (url.search || url.pathname !== '/storage/v1/object/sign/trip-files' || typeof body !== 'string') return false;
  try {
    const { expiresIn, paths } = JSON.parse(body);
    return (
      expiresIn === TRIP_COVER_SIGN_SECONDS &&
      Array.isArray(paths) &&
      paths.length > 0 &&
      paths.length <= 100 &&
      paths.every((path: unknown) => typeof path === 'string' && TRIP_COVER_PATH.test(path))
    );
  } catch {
    return false;
  }
}

function allowsNonRpcPost(url: URL, primary: PrimaryCoreMode, body?: BodyInit | null, headers?: HeadersInit): boolean {
  if ((primary === 'write' || primary === 'read') && allowsTripLinkExportSigning(url, body)) return true;
  if (primary === 'write' && (allowsCompleteCostsPost(url, body) || allowsCompleteFilesPost(url, body, headers)))
    return true;
  if (authWriteAllowed(url, primary, body) || allowsMexicoMediaSigning(url)) return true;
  // Cover search carries its query in the request body.
  if (url.pathname === '/functions/v1/search-unsplash')
    return !url.search && (primary === 'write' || isHostedMexicoPreview());
  if (url.pathname === '/functions/v1/verify-new-trip-cover-photo')
    return !url.search && primary === 'write' && allowsNewTripPhotoSelection(body, headers);
  if (url.pathname === '/functions/v1/verify-trip-cover-photo')
    return !url.search && primary === 'write' && allowsTripCoverPhotoSelection(body, headers);
  if (url.pathname === '/functions/v1/save-existing-trip-cover')
    return (
      !url.search &&
      primary === 'write' &&
      (allowsTripMetadataUpload(body, headers) || allowsTripCoverUploadV2(body, headers))
    );
  if (url.pathname === '/functions/v1/save-new-trip-cover')
    return !url.search && primary === 'write' && allowsNewTripUpload(body, headers);
  if (url.pathname === '/functions/v1/save-trip-cover') return !url.search && primary === 'write';
  return (
    (primary === 'write' || primary === 'read') && (allowsAvatarSigning(url, body) || allowsTripCoverSigning(url, body))
  );
}

function assertSdkRequest(
  url: URL,
  method: string,
  taskEnabled: boolean,
  primary: PrimaryCoreMode,
  { body, headers }: { body?: BodyInit | null; headers?: HeadersInit } = {}
): void {
  const readMethod = method === 'GET' || method === 'HEAD';
  if (primary === 'blocked' && (url.origin === import.meta.env.VITE_SUPABASE_URL || !readMethod))
    refused(taskEnabled, primary);
  if (url.origin !== import.meta.env.VITE_SUPABASE_URL) {
    if (!readMethod) refused(taskEnabled, primary);
    return;
  }
  if (
    url.username ||
    url.password ||
    (tripGovernanceFallbackSelected() && url.hash) ||
    url.pathname.includes('/render/image/')
  )
    refused(taskEnabled, primary);
  if (
    [
      '/functions/v1/save-existing-trip-cover',
      '/functions/v1/verify-trip-cover-photo',
      '/functions/v1/verify-new-trip-cover-photo',
      '/functions/v1/save-new-trip-cover',
    ].includes(url.pathname) &&
    method !== 'POST'
  )
    refused(taskEnabled, primary);
  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    if (method !== 'POST' || url.search || url.hash || !allowsRpc(url.pathname, taskEnabled, primary, body))
      refused(taskEnabled, primary);
    return;
  }
  if (tripGovernanceFallbackSelected() && readMethod && !allowsTripGovernanceFallbackGet(url))
    refused(taskEnabled, primary);
  if (method === 'PUT' && allowsRecoveredPasswordUpdate(url, primary, body)) return;
  if (!readMethod && (method !== 'POST' || !allowsNonRpcPost(url, primary, body, headers)))
    refused(taskEnabled, primary);
}
export function coreHttpsPlannerPackingFetch(next: typeof fetch): typeof fetch {
  return (input, init) => {
    const primary = primaryCoreMode();
    if (primary || coreHttpsPlannerPackingProfileEnabled()) {
      const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
      const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
      if (tripGovernanceHostedProfileSelected() && url.pathname === '/functions/v1/public-trip') {
        if (primary !== 'write' || !allowsPublicTripRead(input, init, url)) refused(true, primary);
        return next(input, init);
      }
      assertSdkRequest(url, method, primary !== undefined || coreHttpsCombinedProfileEnabled(), primary, {
        body: init?.body,
        headers: init?.headers ?? (input instanceof Request ? input.headers : undefined),
      });
    }
    return next(input, init);
  };
}

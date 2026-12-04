import { bookingLifecycleProfileEnabled } from './bookingLifecycleProfile';
import { completeBookingProfileEnabled } from './completeBookingProfile';
const lifecycleContexts = new Set(['get_family_booking_lifecycle_context_v2']);
const lifecycleViews = new Set(['get_family_booking_lifecycle_proposals_v2', 'get_family_complete_planner_view_v8']);
const lifecycleCommands = new Set(['save_family_booking_lifecycle_v2', 'review_family_booking_lifecycle_v2']);
const lifecycleOutcomes = new Set([
  'get_family_booking_lifecycle_outcome_v2',
  'get_family_booking_lifecycle_review_outcome_v2',
]);
const versions = [1, 2, 3, 4, 5, 6];
const contexts = new Set(versions.map((v) => `get_family_booking_unit_context_v${v}`));
const views = new Set([
  'get_family_complete_planner_view_v6',
  ...versions.map((v) => `get_family_booking_unit_review_view_v${v}`),
]);
const commands = new Set(
  versions.flatMap((v) => [`save_family_booking_unit_v${v}`, `review_family_booking_unit_v${v}`])
);
const outcomes = new Set([
  ...versions.map((v) => `get_family_booking_unit_outcome_v${v}`),
  'get_family_booking_unit_review_outcome_v2',
  'get_family_booking_unit_review_outcome_v6',
]);
const plain = (p: unknown): p is Record<string, unknown> => p !== null && typeof p === 'object' && !Array.isArray(p);
function allowsLifecycleRpc(name: string | undefined, body: BodyInit | null | undefined): boolean | undefined {
  if (
    !bookingLifecycleProfileEnabled() ||
    !name ||
    ![lifecycleContexts, lifecycleViews, lifecycleCommands, lifecycleOutcomes].some((set) => set.has(name))
  )
    return undefined;
  if (typeof body !== 'string') return false;
  try {
    const p: unknown = JSON.parse(body);
    if (!plain(p)) return false;
    const keys = Object.keys(p).sort().join(',');
    if (lifecycleContexts.has(name))
      return (
        keys === 'p_reservation_id,p_trip_id' &&
        typeof p.p_trip_id === 'string' &&
        typeof p.p_reservation_id === 'string'
      );
    if (lifecycleViews.has(name)) return keys === 'p_trip_id' && typeof p.p_trip_id === 'string';
    if (lifecycleCommands.has(name)) return keys === 'p_command' && plain(p.p_command);
    return keys === 'p_cancel,p_command' && typeof p.p_cancel === 'boolean' && plain(p.p_command);
  } catch {
    return false;
  }
}
/** Protocol adapters validate full originals; this boundary limits complete booking SDK access to exact RPC/body shapes. */
export function allowsCompleteBookingRpc(
  name: string | undefined,
  body: BodyInit | null | undefined
): boolean | undefined {
  const lifecycle = allowsLifecycleRpc(name, body);
  if (lifecycle !== undefined) return lifecycle;
  if (!completeBookingProfileEnabled() || !name || ![contexts, views, commands, outcomes].some((s) => s.has(name)))
    return undefined;
  if (typeof body !== 'string') return false;
  try {
    const p: unknown = JSON.parse(body);
    if (!plain(p)) return false;
    const keys = Object.keys(p).sort().join(',');
    if (contexts.has(name))
      return (
        keys === 'p_action,p_reservation_id,p_trip_id' &&
        ['create', 'update'].includes(String(p.p_action)) &&
        typeof p.p_trip_id === 'string' &&
        typeof p.p_reservation_id === 'string' &&
        (name !== 'get_family_booking_unit_context_v6' || p.p_action === 'update')
      );
    if (views.has(name)) return keys === 'p_trip_id' && typeof p.p_trip_id === 'string';
    if (commands.has(name)) return keys === 'p_command' && plain(p.p_command);
    return keys === 'p_cancel,p_command' && typeof p.p_cancel === 'boolean' && plain(p.p_command);
  } catch {
    return false;
  }
}
export function isCompleteBookingRequest(method: string, pathname: string): boolean {
  return (
    completeBookingProfileEnabled() &&
    method === 'POST' &&
    ((bookingLifecycleProfileEnabled() &&
      /^\/trips\/[^/]+\/family\/booking-lifecycle\/(?:context|proposals|commands|outcome|cancel|reviews|review-outcome|review-cancel)$/.test(
        pathname
      )) ||
      /^\/trips\/[^/]+\/family\/booking-unit\/(?:context|commands|outcome|cancel)$/.test(pathname) ||
      /^\/trips\/[^/]+\/family\/booking-unit-review\/(?:view|commands|outcome|cancel)$/.test(pathname))
  );
}

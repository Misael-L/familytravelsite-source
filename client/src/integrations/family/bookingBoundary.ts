import { completeBookingProfileEnabled } from './completeBookingProfile';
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
/** Protocol adapters validate full originals; this boundary limits complete booking SDK access to exact RPC/body shapes. */
export function allowsCompleteBookingRpc(
  name: string | undefined,
  body: BodyInit | null | undefined
): boolean | undefined {
  if (
    !completeBookingProfileEnabled() ||
    !name ||
    ![contexts, views, commands, outcomes].some((s) => s.has(name))
  )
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
    (/^\/trips\/[^/]+\/family\/booking-unit\/(?:context|commands|outcome|cancel)$/.test(pathname) ||
      /^\/trips\/[^/]+\/family\/booking-unit-review\/(?:view|commands|outcome|cancel)$/.test(pathname))
  );
}

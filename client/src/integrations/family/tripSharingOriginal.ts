import { offlineSourceOwner } from '../../db/offlineDb';
import { FamilyApiError } from './errors';
import { createOriginalStayIntentQueue, sameOriginalStayRow, type OriginalStayOwner } from './originalStayIntentQueue';
import {
  parseTripSharingCommand,
  parseTripSharingOutcome,
  parseTripSharingScope,
  type TripSharingCommand,
  type TripSharingOutcome,
  type TripSharingScope,
} from './tripSharingCommandContract';
export type TripSharingOriginal = {
  format: 'family.trip-sharing-original.v1';
  source_url: string;
  command: TripSharingCommand;
};
export const tripSharingFailure = () =>
  new FamilyApiError(
    409,
    'trip_sharing_original',
    'The original sharing request or sign-in changed. Its saved request was preserved.'
  );
/** No bearer-token slot exists. Source origin and exact command are immutable evidence. */
export function parseTripSharingOriginal(raw: unknown): TripSharingOriginal {
  try {
    if (
      !raw ||
      typeof raw !== 'object' ||
      Array.isArray(raw) ||
      Object.keys(raw).sort().join(',') !== 'command,format,source_url'
    )
      throw tripSharingFailure();
    const p = raw as TripSharingOriginal;
    if (p.format !== 'family.trip-sharing-original.v1' || typeof p.source_url !== 'string') throw tripSharingFailure();
    const url = new URL(p.source_url);
    if (
      url.origin !== p.source_url ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1'))
    )
      throw tripSharingFailure();
    return { format: p.format, source_url: p.source_url, command: parseTripSharingCommand(p.command) };
  } catch {
    throw tripSharingFailure();
  }
}
export const tripSharingOriginalUrl = (p: TripSharingOriginal) =>
  `/trips/${p.command.scope.trip_id}/family/sharing/${p.command.operation_id}/original`;
const queue = createOriginalStayIntentQueue(parseTripSharingOriginal, tripSharingOriginalUrl, 'Trip sharing');
export const tripSharingQueue = { matches: queue.matches };
export function assertTripSharingOwner(owner: OriginalStayOwner, raw: unknown, native: number) {
  owner.assertCurrent();
  const p = parseTripSharingOriginal(raw),
    db = offlineSourceOwner(),
    s = p.command.scope;
  if (
    !db ||
    !Number.isSafeInteger(native) ||
    native <= 0 ||
    db.source !== p.source_url ||
    db.user_id !== s.user_id ||
    db.family_id !== s.family_id ||
    db.person_id !== s.person_id
  )
    throw tripSharingFailure();
  return p;
}
export function checkedTripSharingOutcome(
  raw: unknown,
  p: TripSharingOriginal,
  current?: TripSharingScope
): TripSharingOutcome {
  try {
    const scope = parseTripSharingScope((raw as { current_scope?: unknown })?.current_scope);
    if (current && !sameOriginalStayRow(scope, current)) throw tripSharingFailure();
    return parseTripSharingOutcome(raw, p.command, scope);
  } catch {
    throw tripSharingFailure();
  }
}
export const sameTripSharingOutcome = (a: TripSharingOutcome, b: TripSharingOutcome) =>
  sameOriginalStayRow(
    { ...a, current_scope: { ...a.current_scope, session_id: null } },
    { ...b, current_scope: { ...b.current_scope, session_id: null } }
  );

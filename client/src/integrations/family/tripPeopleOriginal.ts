import { offlineSourceOwner } from '../../db/offlineDb';
import { FamilyApiError } from './errors';
import { createOriginalStayIntentQueue, sameOriginalStayRow, type OriginalStayOwner } from './originalStayIntentQueue';
import {
  parseTripPeopleCommand,
  parseTripPeopleOutcome,
  type TripPeopleCommand,
  type TripPeopleOutcome,
  type TripPeopleScope,
} from './tripPeopleCommandContract';
export type TripPeopleOriginal = {
  format: 'family.trip-people-original.v1';
  source_url: string;
  command: TripPeopleCommand;
};
export const tripPeopleFailure = () =>
  new FamilyApiError(
    409,
    'trip_people_original',
    'The original Trip action changed or is unavailable. Its saved request was preserved.'
  );
export function parseTripPeopleOriginal(raw: unknown): TripPeopleOriginal {
  try {
    if (
      !raw ||
      typeof raw !== 'object' ||
      Array.isArray(raw) ||
      Object.keys(raw).sort().join(',') !== 'command,format,source_url'
    )
      throw tripPeopleFailure();
    const p = raw as TripPeopleOriginal;
    if (p.format !== 'family.trip-people-original.v1' || typeof p.source_url !== 'string') throw tripPeopleFailure();
    const url = new URL(p.source_url);
    if (
      url.origin !== p.source_url ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1'))
    )
      throw tripPeopleFailure();
    return { format: p.format, source_url: p.source_url, command: parseTripPeopleCommand(p.command) };
  } catch {
    throw tripPeopleFailure();
  }
}
export const tripPeopleOriginalUrl = (p: TripPeopleOriginal) =>
  `/trips/${p.command.scope.trip_id}/family/people/${p.command.operation_id}/original`;
const queue = createOriginalStayIntentQueue(parseTripPeopleOriginal, tripPeopleOriginalUrl, 'Trip lifecycle');
// Terminal proof is required; the queue's unproved acknowledge path is not exposed.
export const tripPeopleQueue = { matches: queue.matches };
export function assertTripPeopleOwner(owner: OriginalStayOwner, raw: unknown, native: number) {
  owner.assertCurrent();
  const p = parseTripPeopleOriginal(raw),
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
    throw tripPeopleFailure();
  return p;
}
export function checkedTripPeopleOutcome(
  raw: unknown,
  original: TripPeopleOriginal,
  current?: TripPeopleScope
): TripPeopleOutcome {
  try {
    const p = parseTripPeopleOutcome(raw, original.command);
    if (current && !sameOriginalStayRow(p.current_scope, current)) throw tripPeopleFailure();
    return p;
  } catch {
    throw tripPeopleFailure();
  }
}
export const sameTripPeopleOutcome = (a: TripPeopleOutcome, b: TripPeopleOutcome) =>
  sameOriginalStayRow(
    { ...a, current_scope: { ...a.current_scope, session_id: null } },
    { ...b, current_scope: { ...b.current_scope, session_id: null } }
  );

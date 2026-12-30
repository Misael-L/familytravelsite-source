import {
  parseTripLifecycleCommand,
  parseTripLifecycleOutcome,
  type TripLifecycleCommand,
  type TripLifecycleOutcome,
  type TripLifecycleScope,
} from '@family/backend/lib/trips/lifecycle';
import { offlineSourceOwner } from '../../db/offlineDb';
import { FamilyApiError } from './errors';
import { createOriginalStayIntentQueue, sameOriginalStayRow, type OriginalStayOwner } from './originalStayIntentQueue';
export type TripLifecycleOriginal = {
  format: 'family.trip-lifecycle-original.v1';
  source_url: string;
  command: TripLifecycleCommand;
};
export const tripLifecycleFailure = () =>
  new FamilyApiError(
    409,
    'trip_lifecycle_original',
    'The original Trip action changed or is unavailable. Its saved request was preserved.'
  );
export function parseTripLifecycleOriginal(raw: unknown): TripLifecycleOriginal {
  try {
    if (
      !raw ||
      typeof raw !== 'object' ||
      Array.isArray(raw) ||
      Object.keys(raw).sort().join(',') !== 'command,format,source_url'
    )
      throw tripLifecycleFailure();
    const p = raw as TripLifecycleOriginal;
    if (p.format !== 'family.trip-lifecycle-original.v1' || typeof p.source_url !== 'string')
      throw tripLifecycleFailure();
    const url = new URL(p.source_url);
    if (
      url.origin !== p.source_url ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1'))
    )
      throw tripLifecycleFailure();
    return { format: p.format, source_url: p.source_url, command: parseTripLifecycleCommand(p.command) };
  } catch {
    throw tripLifecycleFailure();
  }
}
export const tripLifecycleOriginalUrl = (p: TripLifecycleOriginal) =>
  `/trips/${p.command.scope.trip_id}/family/lifecycle/${p.command.operation_id}/original`;
const queue = createOriginalStayIntentQueue(parseTripLifecycleOriginal, tripLifecycleOriginalUrl, 'Trip lifecycle');
// Terminal proof is required; the queue's unproved acknowledge path is not exposed.
export const tripLifecycleQueue = { matches: queue.matches };
export function assertTripLifecycleOwner(owner: OriginalStayOwner, raw: unknown, native: number) {
  owner.assertCurrent();
  const p = parseTripLifecycleOriginal(raw),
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
    throw tripLifecycleFailure();
  return p;
}
export function checkedTripLifecycleOutcome(
  raw: unknown,
  original: TripLifecycleOriginal,
  current?: TripLifecycleScope
): TripLifecycleOutcome {
  try {
    const p = parseTripLifecycleOutcome(raw, original.command);
    if (current && !sameOriginalStayRow(p.current_scope, current)) throw tripLifecycleFailure();
    return p;
  } catch {
    throw tripLifecycleFailure();
  }
}
export const sameTripLifecycleOutcome = (a: TripLifecycleOutcome, b: TripLifecycleOutcome) =>
  sameOriginalStayRow(
    { ...a, current_scope: { ...a.current_scope, session_id: null } },
    { ...b, current_scope: { ...b.current_scope, session_id: null } }
  );

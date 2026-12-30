import { offlineSourceOwner } from '../../db/offlineDb';
import { createOriginalStayIntentQueue, type OriginalStayOwner } from './originalStayIntentQueue';
import { parseTripCoverCommandV2, type TripCoverCommandV2 } from './tripCoverCommandContract';
import {
  metadataCommandFailure,
  parseTripMetadataCommand,
  type TripMetadataCommand,
} from './tripMetadataCommandContract';
export type TripMetadataOriginal = {
  format: 'family.trip-metadata-original.v1';
  source_url: string;
  command: TripMetadataCommand;
};
export type TripCoverOriginalV2 = {
  format: 'family.trip-metadata-original.v2';
  source_url: string;
  command: TripCoverCommandV2;
};
export type RetainedTripMetadataOriginal = TripMetadataOriginal | TripCoverOriginalV2;
export const tripMetadataFailure = metadataCommandFailure;
export function parseTripMetadataOriginal(raw: unknown): TripMetadataOriginal {
  if (
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    Object.keys(raw).sort().join(',') !== 'command,format,source_url'
  )
    throw tripMetadataFailure();
  const p = raw as TripMetadataOriginal;
  if (p.format !== 'family.trip-metadata-original.v1' || typeof p.source_url !== 'string') throw tripMetadataFailure();
  const u = new URL(p.source_url);
  if (
    u.origin !== p.source_url ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    !(u.protocol === 'https:' || (u.protocol === 'http:' && u.hostname === '127.0.0.1'))
  )
    throw tripMetadataFailure();
  return { format: p.format, source_url: p.source_url, command: parseTripMetadataCommand(p.command) };
}
export function parseTripCoverOriginalV2(raw: unknown): TripCoverOriginalV2 {
  if (
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    Object.keys(raw).sort().join(',') !== 'command,format,source_url'
  )
    throw tripMetadataFailure();
  const p = raw as TripCoverOriginalV2;
  if (p.format !== 'family.trip-metadata-original.v2') throw tripMetadataFailure();
  // Reuse the exact established source-origin grammar without adapting the original command.
  const u = typeof p.source_url === 'string' ? new URL(p.source_url) : null;
  if (
    !u ||
    u.origin !== p.source_url ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    !(u.protocol === 'https:' || (u.protocol === 'http:' && u.hostname === '127.0.0.1'))
  )
    throw tripMetadataFailure();
  return { format: p.format, source_url: p.source_url, command: parseTripCoverCommandV2(p.command) };
}
export function parseRetainedTripMetadataOriginal(raw: unknown): RetainedTripMetadataOriginal {
  return (raw as { format?: unknown } | null)?.format === 'family.trip-metadata-original.v2'
    ? parseTripCoverOriginalV2(raw)
    : parseTripMetadataOriginal(raw);
}
export const tripMetadataOriginalUrl = (p: RetainedTripMetadataOriginal) =>
  `/trips/${p.command.scope.trip_id}/family/metadata/${p.command.operation_id}/original`;
const q = createOriginalStayIntentQueue(parseRetainedTripMetadataOriginal, tripMetadataOriginalUrl, 'Trip metadata');
export const tripMetadataQueue = { matches: q.matches };
export function assertTripMetadataOwner(owner: OriginalStayOwner, raw: unknown, native: number) {
  owner.assertCurrent();
  const p = parseRetainedTripMetadataOriginal(raw),
    o = offlineSourceOwner(),
    s = p.command.scope;
  if (
    !o ||
    !Number.isSafeInteger(native) ||
    native <= 0 ||
    o.source !== p.source_url ||
    o.user_id !== s.user_id ||
    o.family_id !== s.family_id ||
    o.person_id !== s.person_id
  )
    throw tripMetadataFailure();
  return p;
}

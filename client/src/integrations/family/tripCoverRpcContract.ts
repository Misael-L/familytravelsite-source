import { parseTripCoverCommandV2 } from './tripCoverCommandContract';
import { metadataCommandFailure } from './tripMetadataCommandContract';
export const tripCoverRpcNamesV2 = [
  'get_family_trip_cover_context_v2',
  'save_family_trip_cover_v2',
  'get_family_trip_cover_outcome_v2',
] as const;
export const isTripCoverRpcV2 = (name: string | undefined) => tripCoverRpcNamesV2.some((n) => n === name);
export function tripCoverRpcRequestV2(name: string, raw: unknown) {
  const mode = tripCoverRpcNamesV2.findIndex((n) => n === name);
  if (mode < 0 || !raw || typeof raw !== 'object' || Array.isArray(raw)) throw metadataCommandFailure();
  const p = raw as Record<string, unknown>;
  if (mode === 0) {
    if (
      Object.keys(p).join(',') !== 'p_trip_id' ||
      typeof p.p_trip_id !== 'string' ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(p.p_trip_id)
    )
      throw metadataCommandFailure();
    return { mode, command: undefined, args: { p_trip_id: p.p_trip_id } };
  }
  if (
    Object.keys(p).sort().join(',') !== (mode === 2 ? 'p_cancel,p_command' : 'p_command') ||
    (mode === 2 && typeof p.p_cancel !== 'boolean')
  )
    throw metadataCommandFailure();
  const command = parseTripCoverCommandV2(p.p_command);
  if (mode === 1 && command.desired.kind === 'upload') throw metadataCommandFailure();
  return { mode, command, args: { p_command: command, ...(mode === 2 ? { p_cancel: p.p_cancel as boolean } : {}) } };
}

import { parseTripLifecycleCommand } from '@family/backend/lib/trips/lifecycle';
import { tripLifecycleCommandsQualified, tripLifecycleControlsSelected } from './tripLifecycleQualification';
export const tripLifecycleRpcNames = [
  'get_family_trip_lifecycle_context_v1',
  'save_family_trip_lifecycle_v1',
  'get_family_trip_lifecycle_outcome_v1',
] as const;
/** Explicit names and exact arguments only. Current SQL scope remains authoritative. */
export function allowsTripLifecycleRpc(name: string | undefined, raw: unknown): boolean {
  if (!tripLifecycleControlsSelected() || !raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const p = raw as Record<string, unknown>,
    fields = Object.keys(p).sort().join(',');
  if (name === 'get_family_trip_lifecycle_context_v1')
    return (
      fields === 'p_trip_id' &&
      typeof p.p_trip_id === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(p.p_trip_id)
    );
  const save = name === 'save_family_trip_lifecycle_v1',
    outcome = name === 'get_family_trip_lifecycle_outcome_v1';
  if (
    (!save && !outcome) ||
    fields !== (save ? 'p_command' : 'p_cancel,p_command') ||
    (outcome && typeof p.p_cancel !== 'boolean')
  )
    return false;
  try {
    parseTripLifecycleCommand(p.p_command);
  } catch {
    return false;
  }
  return save || p.p_cancel ? tripLifecycleCommandsQualified() : true;
}

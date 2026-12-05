import { captureFamilyOperation } from '@family/backend/supabase/operationContext';
import {
  bindFileLifecycleReceipt,
  fileLifecycleCommand,
  fileLifecycleContext,
  fileLifecycleOutcome,
  fileLifecycleView,
  type FileLifecycleCommand,
} from './fileLifecycleContract';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
/** Closed protocol foundation only. No port, generic replay or bootstrap admission. */
export async function readFileLifecycle(trip: string, file: string) {
  const operation = captureFamilyOperation();
  const { data, error } = await operation.perform(() =>
    getSupabaseBrowserClient().rpc('get_family_trip_file_lifecycle_v1', { p_trip_id: trip, p_file_id: file })
  );
  if (error) throw error;
  const c = fileLifecycleContext.parse(data);
  if (c.scope.trip_id !== trip || c.file_id !== file)
    throw Error('File lifecycle belongs to a different Trip or file.');
  return c;
}
export async function readFileLifecycleView(trip: string, trash = false) {
  if (typeof trash !== 'boolean') throw Error('Explicit file Trash choice required.');
  const operation = captureFamilyOperation();
  const { data, error } = await operation.perform(() =>
    getSupabaseBrowserClient().rpc('get_family_trip_files_lifecycle_view_v1', { p_trip_id: trip, p_trash: trash })
  );
  if (error) throw error;
  const c = fileLifecycleView.parse(data);
  if (c.scope.trip_id !== trip || c.trash !== trash) throw Error('Another file lifecycle view was returned.');
  return c;
}
export async function executeFileLifecycle(original: FileLifecycleCommand) {
  const p = fileLifecycleCommand.parse(original),
    operation = captureFamilyOperation();
  const { data, error } = await operation.perform(() =>
    getSupabaseBrowserClient().rpc('execute_family_trip_file_lifecycle_v1', { p_command: p })
  );
  if (error) throw error;
  return bindFileLifecycleReceipt(data, p);
}
export async function readFileLifecycleOutcome(original: FileLifecycleCommand, cancel = false) {
  const p = fileLifecycleCommand.parse(original),
    operation = captureFamilyOperation();
  if (typeof cancel !== 'boolean') throw Error('Explicit lifecycle cancellation required.');
  const { data, error } = await operation.perform(() =>
    getSupabaseBrowserClient().rpc('get_family_trip_file_lifecycle_outcome_v1', { p_command: p, p_cancel: cancel })
  );
  if (error) throw error;
  const r = fileLifecycleOutcome.parse(data);
  return r.status === 'committed' ? { ...r, acknowledgement: bindFileLifecycleReceipt(r.acknowledgement, p) } : r;
}

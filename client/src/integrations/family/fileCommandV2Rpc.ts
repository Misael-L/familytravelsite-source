import { captureFamilyOperation } from '@family/backend/supabase/operationContext';
import {
  bindFileReceipt,
  fileCommand,
  fileCommandContext,
  fileCommandOutcome,
  fileListView,
  type FileCommand,
} from './fileCommandV2Contract';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';

/** Closed backend foundation only. These calls do not install or enable native write controls. */
export async function readFileCommandContext(trip: string, file: string) {
  const operation = captureFamilyOperation();
  const { data, error } = await operation.perform(async () =>
    getSupabaseBrowserClient().rpc('get_family_trip_file_context_v2', { p_trip_id: trip, p_file_id: file })
  );
  if (error) throw error;
  const result = fileCommandContext.parse(data);
  if (result.scope.trip_id !== trip || result.file_id !== file)
    throw Error('File context belongs to another Trip or file.');
  return result;
}
export async function executeFileCommand(original: FileCommand) {
  const p = fileCommand.parse(original),
    operation = captureFamilyOperation();
  const { data, error } = await operation.perform(async () =>
    getSupabaseBrowserClient().rpc('execute_family_trip_file_command_v2', { p_command: p })
  );
  if (error) throw error;
  return bindFileReceipt(data, p);
}
export async function readFileCommandOutcome(original: FileCommand, cancel = false) {
  const p = fileCommand.parse(original),
    operation = captureFamilyOperation();
  if (typeof cancel !== 'boolean') throw Error('Explicit file outcome/cancellation choice required.');
  const { data, error } = await operation.perform(async () =>
    getSupabaseBrowserClient().rpc('get_family_trip_file_command_outcome_v2', { p_command: p, p_cancel: cancel })
  );
  if (error) throw error;
  const result = fileCommandOutcome.parse(data);
  if (result.status === 'committed') return { ...result, acknowledgement: bindFileReceipt(result.acknowledgement, p) };
  return result;
}

export async function readFileListView(trip: string) {
  const operation = captureFamilyOperation();
  const { data, error } = await operation.perform(async () =>
    getSupabaseBrowserClient().rpc('get_family_trip_files_view_v2', { p_trip_id: trip })
  );
  if (error) throw error;
  const result = fileListView.parse(data);
  if (result.scope.trip_id !== trip) throw Error('Another file Trip was returned.');
  return result;
}

import { captureFamilyOperation } from '@family/backend/supabase/operationContext';
import {
  bindFileSelectionReceipt,
  fileSelectionCommand,
  fileSelectionCurrent,
  fileSelectionOutcome,
  type FileSelectionCommand,
} from './fileSelectionContract';
import { fileRecovery, fileWorkspace } from './fileWorkspaceContract';
import { getSupabaseBrowserClient } from './legacy/data/supabase/client';
async function rpc(fn: string, args: Record<string, unknown>) {
  const operation = captureFamilyOperation();
  const { data, error } = await operation.perform(() => getSupabaseBrowserClient().rpc(fn, args));
  if (error) throw error;
  return data;
}
export async function readFileWorkspace(trip: string) {
  const v = fileWorkspace.parse(await rpc('get_family_trip_files_workspace_v1', { p_trip_id: trip }));
  if (v.scope.trip_id !== trip) throw Error('Another file workspace returned.');
  return v;
}
export async function readFileRecovery(trip: string, file: string) {
  const v = fileRecovery.parse(await rpc('get_family_trip_file_recovery_v1', { p_trip_id: trip, p_file_id: file }));
  if (v.lifecycle.scope.trip_id !== trip || v.lifecycle.file_id !== file)
    throw Error('Another file recovery returned.');
  return v;
}
export async function executeFileSelection(original: FileSelectionCommand) {
  const p = fileSelectionCommand.parse(original);
  return bindFileSelectionReceipt(await rpc('execute_family_trip_file_selection_v1', { p_command: p }), p);
}
export async function readFileSelectionOutcome(original: FileSelectionCommand, cancel = false) {
  const p = fileSelectionCommand.parse(original);
  if (typeof cancel !== 'boolean') throw Error('Explicit selection outcome choice required.');
  const v = fileSelectionOutcome.parse(
    await rpc('get_family_trip_file_selection_outcome_v1', { p_command: p, p_cancel: cancel })
  );
  return v.status === 'committed' ? { ...v, acknowledgement: bindFileSelectionReceipt(v.acknowledgement, p) } : v;
}
export async function readFileSelectionCurrent(original: FileSelectionCommand) {
  const p = fileSelectionCommand.parse(original),
    v = fileSelectionCurrent.parse(await rpc('get_family_trip_file_selection_current_v1', { p_command: p }));
  if (
    v.workspace.scope.trip_id !== p.scope.trip_id ||
    JSON.stringify(v.selected.map((f) => f.file_id)) !== JSON.stringify(p.files.map((f) => f.file_id))
  )
    throw Error('Selected current view belongs to another original.');
  return v;
}

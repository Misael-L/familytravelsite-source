import { TRIP_FILE_ACCEPT, TRIP_FILE_MAX_BYTES } from '@family/backend/supabase/tripFiles';
import { completeFilesProfileEnabled } from './completeFilesProfile';
import { receiptRecoveryQualificationEnabled } from './expenseReadQualification';

const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const uploadPath = new RegExp(`^${uuid}/${uuid}/${uuid}_[A-Za-z0-9._-]{1,80}$`);
const savedPath = new RegExp(`^${uuid}/${uuid}/[A-Za-z0-9._-]{1,180}$`);
const id = new RegExp(`^${uuid}$`);
const isId = (v: unknown): v is string => typeof v === 'string' && id.test(v);
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const contexts = new Set([
  'get_family_trip_file_context_v1',
  'get_family_trip_file_context_v2',
  'get_family_trip_file_lifecycle_v1',
  'get_family_trip_file_recovery_v1',
]);
const views = new Set([
  'get_family_trip_files_view_v2',
  'get_family_trip_files_workspace_v1',
  'can_mutate_trip',
  'list_trip_action_outcomes',
]);
const commands = new Set([
  'execute_family_trip_file_command_v1',
  'execute_family_trip_file_command_v2',
  'execute_family_trip_file_lifecycle_v1',
  'execute_family_trip_file_selection_v1',
  'get_family_trip_file_selection_current_v1',
]);
const outcomes = new Set([
  'get_family_trip_file_command_outcome_v1',
  'get_family_trip_file_command_outcome_v2',
  'get_family_trip_file_lifecycle_outcome_v1',
  'get_family_trip_file_selection_outcome_v1',
]);

/** Protocol adapters validate originals. This boundary restricts SDK route and argument dialects. */
export function allowsCompleteFilesRpc(name: string | undefined, body?: BodyInit | null): boolean | undefined {
  const receiptRetention = name === 'get_family_trip_file_retention_v1';
  if (receiptRetention && !receiptRecoveryQualificationEnabled()) return false;
  if ((!completeFilesProfileEnabled() && !receiptRetention) || !name) return undefined;
  const lifecycle = name === 'get_family_trip_files_lifecycle_view_v1';
  if (!receiptRetention && !lifecycle && ![contexts, views, commands, outcomes].some((set) => set.has(name)))
    return undefined;
  return allowsFilesRpcArguments(name, body);
}

function allowsFilesRpcArguments(name: string, body: BodyInit | null | undefined): boolean {
  if (typeof body !== 'string') return false;
  try {
    const p: unknown = JSON.parse(body);
    if (!plain(p)) return false;
    const keys = Object.keys(p).sort().join(',');
    if (name === 'get_family_trip_file_retention_v1' || contexts.has(name))
      return keys === 'p_file_id,p_trip_id' && isId(p.p_trip_id) && isId(p.p_file_id);
    if (views.has(name)) return keys === 'p_trip_id' && isId(p.p_trip_id);
    if (name === 'get_family_trip_files_lifecycle_view_v1')
      return keys === 'p_trash,p_trip_id' && isId(p.p_trip_id) && typeof p.p_trash === 'boolean';
    if (commands.has(name)) return keys === 'p_command' && plain(p.p_command);
    return keys === 'p_cancel,p_command' && plain(p.p_command) && typeof p.p_cancel === 'boolean';
  } catch {
    return false;
  }
}

function allowsUpload(path: string, body: BodyInit | null | undefined, headers?: HeadersInit) {
  if (!uploadPath.test(path) || !(body instanceof FormData) || new Headers(headers).get('x-upsert') !== 'false')
    return false;
  if ([...body.keys()].sort().join(',') !== ',cacheControl' || body.get('cacheControl') !== '3600') return false;
  const file = body.get('');
  return (
    file instanceof Blob && file.size > 0 && file.size <= TRIP_FILE_MAX_BYTES && TRIP_FILE_ACCEPT.includes(file.type)
  );
}
function allowsFinalization(p: Record<string, unknown>) {
  return (
    Object.keys(p).sort().join(',') === 'kind,original_name,path,trip_id' &&
    p.kind === 'trip_file' &&
    typeof p.path === 'string' &&
    uploadPath.test(p.path) &&
    p.trip_id === p.path.split('/')[1] &&
    typeof p.original_name === 'string' &&
    p.original_name.trim().length > 0 &&
    p.original_name.length <= 180
  );
}
/** Write-once upload plus finalization; never overwrite, raw metadata mutation or Storage deletion. */
export function allowsCompleteFilesPost(url: URL, body?: BodyInit | null, headers?: HeadersInit): boolean {
  if (!completeFilesProfileEnabled() || url.search) return false;
  const upload = '/storage/v1/object/trip-files/';
  if (url.pathname.startsWith(upload)) return allowsUpload(url.pathname.slice(upload.length), body, headers);
  if (typeof body !== 'string') return false;
  try {
    const p: unknown = JSON.parse(body);
    if (!plain(p)) return false;
    if (url.pathname === '/functions/v1/finalize-private-upload') return allowsFinalization(p);
    const signing = '/storage/v1/object/sign/trip-files/';
    return (
      url.pathname.startsWith(signing) &&
      savedPath.test(url.pathname.slice(signing.length)) &&
      Object.keys(p).join(',') === 'expiresIn' &&
      p.expiresIn === 120
    );
  } catch {
    return false;
  }
}

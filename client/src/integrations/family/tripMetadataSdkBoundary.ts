import { tripMetadataCommandsQualified } from './tripMetadataCommandQualification';
import { tripMetadataRpcRequest } from './tripMetadataRpcContract';
import { METADATA_COVER_UPLOAD_TYPE, parseTripMetadataUploadFrame } from './tripMetadataUploadFrame';
export function allowsTripMetadataRpc(name: string | undefined, body: BodyInit | null | undefined, canWrite = false) {
  if (!tripMetadataCommandsQualified() || !name || typeof body !== 'string') return false;
  try {
    const p = tripMetadataRpcRequest(name, JSON.parse(body));
    return p.mode === 0 || (p.mode === 2 && 'p_cancel' in p.args && p.args.p_cancel === false) || canWrite;
  } catch {
    return false;
  }
}
export function allowsTripMetadataUpload(body?: BodyInit | null, headers?: HeadersInit) {
  if (!tripMetadataCommandsQualified()) return false;
  try {
    if (new Headers(headers).get('content-type') !== METADATA_COVER_UPLOAD_TYPE) return false;
    parseTripMetadataUploadFrame(body);
    return true;
  } catch {
    return false;
  }
}

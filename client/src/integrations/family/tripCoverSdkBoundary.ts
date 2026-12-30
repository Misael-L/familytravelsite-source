import { tripCoverCommandsV2Qualified, tripCoverUploadsV2Qualified } from './tripCoverCommandQualification';
import { tripCoverRpcRequestV2 } from './tripCoverRpcContract';
import { COVER_UPLOAD_TYPE_V2, parseTripCoverUploadFrameV2 } from './tripCoverUploadFrame';
/** Only named context, typed non-upload save and explicit outcome/cancel. */
export function allowsTripCoverRpcV2(name: string | undefined, body: BodyInit | null | undefined, canWrite = false) {
  if (
    !tripCoverCommandsV2Qualified() ||
    !name ||
    typeof body !== 'string' ||
    new TextEncoder().encode(body).length > 65536
  )
    return false;
  try {
    const p = tripCoverRpcRequestV2(name, JSON.parse(body));
    return p.mode === 0 || (p.mode === 2 && 'p_cancel' in p.args && p.args.p_cancel === false) || canWrite;
  } catch {
    return false;
  }
}

/** The bounded frame grammar is synchronous here; transport hashes the copied bytes
 * and the Edge independently inspects magic, length, digest and live SQL authority. */
export function allowsTripCoverUploadV2(body?: BodyInit | null, headers?: HeadersInit) {
  if (!tripCoverUploadsV2Qualified()) return false;
  try {
    if (new Headers(headers).get('content-type') !== COVER_UPLOAD_TYPE_V2) return false;
    parseTripCoverUploadFrameV2(body);
    return true;
  } catch {
    return false;
  }
}

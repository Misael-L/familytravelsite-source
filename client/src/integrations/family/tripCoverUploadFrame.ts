import { parseTripCoverAckV2, parseTripCoverCommandV2, type TripCoverCommandV2 } from './tripCoverCommandContract';
import { metadataBytesDigest, metadataCommandFailure } from './tripMetadataCommandContract';
export const COVER_UPLOAD_TYPE_V2 = 'application/vnd.family.trip-cover-upload.v2';
/** Brand-check retained buffers across realms, then copy into this realm without
 * invoking a caller's slice/species hooks. IndexedDB may return another realm's buffer. */
export function copyTripCoverUploadBytesV2(input: unknown): ArrayBuffer {
  try {
    const getLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength')?.get;
    if (!getLength) throw metadataCommandFailure();
    const n = getLength.call(input);
    if (!Number.isSafeInteger(n) || n < 1 || n > 8388608) throw metadataCommandFailure();
    const bytes = new ArrayBuffer(n);
    new Uint8Array(bytes).set(new Uint8Array(input as ArrayBuffer));
    return bytes;
  } catch {
    throw metadataCommandFailure();
  }
}
export async function tripCoverUploadFrameV2(raw: TripCoverCommandV2, input: ArrayBuffer): Promise<ArrayBuffer> {
  const c = parseTripCoverCommandV2(raw),
    bytes = copyTripCoverUploadBytesV2(input);
  if (
    c.format !== 'family.trip-cover-command.v2' ||
    c.desired.kind !== 'upload' ||
    bytes.byteLength !== c.desired.byte_size ||
    (await metadataBytesDigest(bytes)) !== c.desired.sha256
  )
    throw metadataCommandFailure();
  const command = new TextEncoder().encode(JSON.stringify(c));
  if (!command.length || command.length > 32768) throw metadataCommandFailure();
  const body = new ArrayBuffer(4 + command.length + bytes.byteLength);
  new DataView(body).setUint32(0, command.length, false);
  const out = new Uint8Array(body);
  out.set(command, 4);
  out.set(new Uint8Array(bytes), 4 + command.length);
  return body;
}
/** Synchronous SDK grammar/size gate. The transport hashes reviewed bytes;
 * the version-matched Edge independently checks digest, MIME magic and current SQL authority. */
export function parseTripCoverUploadFrameV2(body: unknown) {
  if (!(body instanceof ArrayBuffer) || body.byteLength < 6 || body.byteLength > 4 + 32768 + 8388608)
    throw metadataCommandFailure();
  const n = new DataView(body).getUint32(0, false);
  if (!n || n > 32768 || 4 + n >= body.byteLength) throw metadataCommandFailure();
  const c = parseTripCoverCommandV2(
    JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(body, 4, n)))
  );
  if (
    c.format !== 'family.trip-cover-command.v2' ||
    c.desired.kind !== 'upload' ||
    body.byteLength !== 4 + n + c.desired.byte_size
  )
    throw metadataCommandFailure();
  return c;
}

/** Success must bind the exact v2 original, including a null provider fact on upload. */
export async function parseTripCoverUploadReceiptV2(raw: unknown, original: TripCoverCommandV2) {
  const c = parseTripCoverCommandV2(original);
  if (c.desired.kind !== 'upload' || !raw || typeof raw !== 'object' || Array.isArray(raw))
    throw metadataCommandFailure();
  const p = raw as Record<string, unknown>;
  if (
    Object.keys(p).sort().join(',') !== 'acknowledgement,format,read_current_required,status' ||
    p.format !== 'family.trip-cover-upload-response.v2' ||
    p.status !== 'committed' ||
    p.read_current_required !== true
  )
    throw metadataCommandFailure();
  const ack = await parseTripCoverAckV2(p.acknowledgement, c);
  if (ack.status !== 'committed') throw metadataCommandFailure();
  return ack;
}

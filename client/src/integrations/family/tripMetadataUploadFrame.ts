import {
  metadataBytesDigest,
  metadataCommandFailure,
  parseTripMetadataCommand,
  type TripMetadataCommand,
} from './tripMetadataCommandContract';
export const METADATA_COVER_UPLOAD_TYPE = 'application/vnd.family.trip-cover-upload.v1';
export async function tripMetadataUploadFrame(raw: TripMetadataCommand, input: ArrayBuffer): Promise<ArrayBuffer> {
  const c = parseTripMetadataCommand(raw),
    bytes = input.slice(0);
  if (
    c.format !== 'family.trip-cover-command.v1' ||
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
 * the unchanged Edge independently checks digest, MIME magic and current SQL authority. */
export function parseTripMetadataUploadFrame(body: unknown) {
  if (!(body instanceof ArrayBuffer) || body.byteLength < 6 || body.byteLength > 4 + 32768 + 8388608)
    throw metadataCommandFailure();
  const n = new DataView(body).getUint32(0, false);
  if (!n || n > 32768 || 4 + n >= body.byteLength) throw metadataCommandFailure();
  const c = parseTripMetadataCommand(
    JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(body, 4, n)))
  );
  if (
    c.format !== 'family.trip-cover-command.v1' ||
    c.desired.kind !== 'upload' ||
    body.byteLength !== 4 + n + c.desired.byte_size
  )
    throw metadataCommandFailure();
  return c;
}

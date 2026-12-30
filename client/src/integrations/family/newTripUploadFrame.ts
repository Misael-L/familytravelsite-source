import {
  exactNewTrip,
  NEW_TRIP_FRAME_MAX_BYTES,
  parseNewTripCoverAck,
  parseNewTripUploadEnvelope,
  requireNewTrip,
  type NewTripAck,
  type NewTripCommand,
} from './newTripCommandContract';
import { copyTripCoverUploadBytesV2 } from './tripCoverUploadFrame';
import { metadataBytesDigest } from './tripMetadataCommandContract';
export async function newTripUploadFrame(command: NewTripCommand, creation: NewTripAck, input: ArrayBuffer) {
  const original = parseNewTripUploadEnvelope({
      format: 'family.new-trip-cover-upload.v1',
      command,
      creation_acknowledgement: creation,
    }),
    bytes = copyTripCoverUploadBytesV2(input);
  requireNewTrip(original.command.cover.kind === 'upload');
  const c = original.command.cover;
  requireNewTrip(bytes.byteLength === c.byte_size && (await metadataBytesDigest(bytes)) === c.sha256);
  const metadata = new TextEncoder().encode(JSON.stringify(original));
  requireNewTrip(metadata.length > 0 && metadata.length <= NEW_TRIP_FRAME_MAX_BYTES);
  const frame = new ArrayBuffer(4 + metadata.length + bytes.byteLength);
  new DataView(frame).setUint32(0, metadata.length, false);
  const out = new Uint8Array(frame);
  out.set(metadata, 4);
  out.set(new Uint8Array(bytes), 4 + metadata.length);
  return frame;
}
export function parseNewTripUploadFrame(raw: unknown) {
  requireNewTrip(
    raw instanceof ArrayBuffer && raw.byteLength >= 6 && raw.byteLength <= 4 + NEW_TRIP_FRAME_MAX_BYTES + 8388608
  );
  const n = new DataView(raw).getUint32(0, false);
  requireNewTrip(n > 0 && n <= NEW_TRIP_FRAME_MAX_BYTES && 4 + n < raw.byteLength);
  const original = parseNewTripUploadEnvelope(
    JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(raw, 4, n)))
  );
  requireNewTrip(
    original.command.cover.kind === 'upload' && raw.byteLength === 4 + n + original.command.cover.byte_size
  );
  return original;
}
export function parseNewTripUploadResponse(raw: unknown, c: NewTripCommand, parent: NewTripAck) {
  requireNewTrip(
    exactNewTrip(raw, ['format', 'status', 'acknowledgement', 'read_current_required']) &&
      raw.format === 'family.new-trip-cover-upload-response.v1' &&
      raw.status === 'applied' &&
      raw.read_current_required === true
  );
  const ack = parseNewTripCoverAck(raw.acknowledgement, c, parent);
  requireNewTrip(ack.status === 'applied');
  return ack;
}

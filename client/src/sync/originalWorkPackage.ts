import { NEW_TRIP_DRAFT_IMAGE_MAX_BYTES } from '../db/newTripDraftRows';
import { TRIP_METADATA_IMAGE_MAX_BYTES } from '../db/tripMetadataImageRows';
import { encodeOriginalWork, ORIGINAL_WORK_MAX_BYTES, OriginalWorkExportError } from './originalWorkArchive';
import { checkedOriginalBinary } from './originalWorkBinary';

export const ORIGINAL_WORK_PACKAGE_MAGIC = 'FAMILY-ORIGINAL-WORK-V6\n';
// Full retained uploads/imports plus separately bounded cover recovery bytes.
export const ORIGINAL_WORK_PACKAGE_MAX_BINARY_BYTES =
  272 * 1024 * 1024 + TRIP_METADATA_IMAGE_MAX_BYTES + NEW_TRIP_DRAFT_IMAGE_MAX_BYTES;
export const ORIGINAL_WORK_PACKAGE_MAX_BYTES = ORIGINAL_WORK_PACKAGE_MAX_BINARY_BYTES + ORIGINAL_WORK_MAX_BYTES + 64;

/** Preservation container, never a restore/replay instruction.
 * UTF-8 magic, uint32 BE manifest length, UTF-8 JSON manifest, then raw segments.
 * The hashed payload binds each ordered segment's size and SHA-256 through its graph node.
 */
export async function packageOriginalWork(data: unknown, metadata: Record<string, unknown>, assertCurrent: () => void) {
  const parts: Blob[] = [];
  const graph = await encodeOriginalWork(data, assertCurrent, {
    maxBytes: ORIGINAL_WORK_PACKAGE_MAX_BINARY_BYTES,
    write: async (blob) => {
      const digest = await checkedOriginalBinary(blob, assertCurrent),
        segment = parts.length;
      parts.push(blob);
      return { segment, sha256: digest };
    },
  });
  assertCurrent();
  const payload = JSON.stringify({ ...metadata, automatic_replay: false, binary_encoding: 'segments.v1', graph });
  const encoded = new TextEncoder().encode(payload);
  if (encoded.length > ORIGINAL_WORK_MAX_BYTES)
    throw new OriginalWorkExportError('The original-work metadata exceeds its bound. Nothing was removed.');
  const sha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', encoded)), (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
  assertCurrent();
  const manifest = new TextEncoder().encode(JSON.stringify({ format: 'family.original-work.v6', sha256, payload }));
  if (manifest.length > ORIGINAL_WORK_MAX_BYTES)
    throw new OriginalWorkExportError('The original-work metadata exceeds its bound. Nothing was removed.');
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, manifest.length, false);
  const blob = new Blob([ORIGINAL_WORK_PACKAGE_MAGIC, length, manifest, ...parts], {
    type: 'application/octet-stream',
  });
  if (blob.size > ORIGINAL_WORK_PACKAGE_MAX_BYTES)
    throw new OriginalWorkExportError('The original-work export exceeds its bound. Nothing was removed.');
  assertCurrent();
  return { blob, filename: 'family-original-work-v6.ftwork' };
}

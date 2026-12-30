/** Rebuild only static WebP raster chunks. Ancillary/profile/EXIF/XMP bytes,
 * including their padding, are never published. The Storage renderer performs
 * decoding, orientation and resizing; this parser is not an image decoder.
 */
import { PUBLIC_IMAGE_MAX } from "./projection.ts";
const tag = (b: Uint8Array, at: number) =>
  String.fromCharCode(...b.subarray(at, at + 4));
const u24 = (b: Uint8Array, at: number) =>
  b[at] + b[at + 1] * 256 + b[at + 2] * 65536;
const validSize = (w: number, h: number) =>
  w > 0 && h > 0 && w <= 1200 && h <= 1200;
function dimensions(b: Uint8Array, kind: string): [number, number] | null {
  if (
    kind === "VP8 " &&
    b.length >= 10 &&
    b[0] % 2 === 0 &&
    b[3] === 0x9d &&
    b[4] === 1 &&
    b[5] === 0x2a
  )
    return [(b[6] + b[7] * 256) & 16383, (b[8] + b[9] * 256) & 16383];
  if (kind === "VP8L" && b.length >= 5 && b[0] === 0x2f && (b[4] & 224) === 0) {
    const n = b[1] + b[2] * 256 + b[3] * 65536 + b[4] * 16777216;
    return [(n & 16383) + 1, (Math.floor(n / 16384) & 16383) + 1];
  }
  return null;
}
export function sanitizePublicWebp(bytes: Uint8Array): Uint8Array {
  const bad = () => Error("Unsupported public image");
  if (
    bytes.length < 20 ||
    bytes.length > PUBLIC_IMAGE_MAX ||
    tag(bytes, 0) !== "RIFF" ||
    tag(bytes, 8) !== "WEBP"
  )
    throw bad();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(4, true) + 8 !== bytes.length) throw bad();
  const chunks: { kind: string; data: Uint8Array }[] = [];
  let pos = 12,
    image: [number, number] | null = null,
    canvas: [number, number] | null = null,
    alpha = false;
  const seen = new Set<string>();
  while (pos < bytes.length) {
    if (pos + 8 > bytes.length) throw bad();
    const kind = tag(bytes, pos),
      n = view.getUint32(pos + 4, true),
      end = pos + 8 + n;
    if (end + (n % 2) > bytes.length || seen.has(kind)) throw bad();
    seen.add(kind);
    const data = bytes.slice(pos + 8, end);
    if (kind === "VP8X") {
      if (
        pos !== 12 ||
        n !== 10 ||
        (data[0] & 0xc3) !== 0 ||
        data[1] ||
        data[2] ||
        data[3]
      )
        throw bad();
      canvas = [u24(data, 4) + 1, u24(data, 7) + 1];
      // Keep only alpha; animation and unknown extension bits are refused.
      data[0] &= 0x10;
      chunks.push({ kind, data });
    } else if (kind === "VP8 " || kind === "VP8L") {
      if (image) throw bad();
      image = dimensions(data, kind);
      if (!image || !validSize(...image)) throw bad();
      chunks.push({ kind, data });
    } else if (kind === "ALPH") {
      if (!canvas || image || !n) throw bad();
      alpha = true;
      chunks.push({ kind, data });
    } else if (!["ICCP", "EXIF", "XMP "].includes(kind)) throw bad();
    pos = end + (n % 2);
  }
  if (
    !image ||
    (canvas &&
      (canvas[0] !== image[0] ||
        canvas[1] !== image[1] ||
        !validSize(...canvas)))
  )
    throw bad();
  if (alpha && seen.has("VP8L")) throw bad();
  const size =
    12 +
    chunks.reduce((sum, c) => sum + 8 + c.data.length + (c.data.length % 2), 0);
  const out = new Uint8Array(size),
    dv = new DataView(out.buffer);
  out.set([82, 73, 70, 70], 0);
  dv.setUint32(4, size - 8, true);
  out.set([87, 69, 66, 80], 8);
  pos = 12;
  for (const { kind, data } of chunks) {
    out.set(
      [...kind].map((c) => c.charCodeAt(0)),
      pos,
    );
    dv.setUint32(pos + 4, data.length, true);
    out.set(data, pos + 8);
    pos += 8 + data.length + (data.length % 2);
  }
  return out;
}

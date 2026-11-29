// Generated terrain only; no downloaded provider data.
import { crc32, deflateSync } from 'node:zlib';

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([size, body, crc]);
};
const header = Buffer.alloc(13);
header.writeUInt32BE(256, 0);
header.writeUInt32BE(256, 4);
header[8] = 8;
header[9] = 2;
const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(256).fill([132, 210, 0]).flat())]);
export const dem = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(Buffer.concat(Array(256).fill(row)))),
  chunk('IEND', Buffer.alloc(0)),
]);
// A continuous, non-flat synthetic surface. Same world position at every zoom.
export function probeDem(z, tileX, tileY, ridge = false) {
  const pixels = Buffer.alloc(256 * (1 + 256 * 3));
  const ridgeY = (1 - Math.asinh(Math.tan(((48.8566 + 0.002) * Math.PI) / 180)) / Math.PI) / 2;
  const width = 0.0005 / (360 * Math.cos((48.8566 * Math.PI) / 180));
  for (let row = 0; row < 256; row++) {
    for (let column = 0; column < 256; column++) {
      const worldX = (tileX + (column + 0.5) / 256) / 2 ** z;
      const height = 1234 + 80 * Math.sin(((worldX - (2.3522 + 180) / 360) * 2 ** 14 * 256) / 100);
      const worldY = (tileY + (row + 0.5) / 256) / 2 ** z;
      const altitude = ridge ? 1234 + 1200 * Math.exp(-(((worldY - ridgeY) / width) ** 2)) : height;
      const encoded = Math.round((altitude + 32768) * 256);
      const offset = row * (1 + 256 * 3) + 1 + column * 3;
      pixels[offset] = (encoded >>> 16) & 255;
      pixels[offset + 1] = (encoded >>> 8) & 255;
      pixels[offset + 2] = encoded & 255;
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

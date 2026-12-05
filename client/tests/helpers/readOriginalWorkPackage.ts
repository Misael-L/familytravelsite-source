import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

type Value = [string, unknown?];
type Node = {
  kind: string;
  prototype?: string;
  length?: number;
  milliseconds?: Value;
  entries?: Array<[string, Value]>;
  segment?: number;
  size?: number;
  sha256?: string;
  type?: string;
  name?: string;
  lastModified?: number;
};
async function digest(blob: Blob) {
  const h = createHash('sha256');
  for (let p = 0; p < blob.size; p += 65536) h.update(new Uint8Array(await blob.slice(p, p + 65536).arrayBuffer()));
  return h.digest('hex');
}
/** Independent preservation reader. Never imports a production encoder, opens IDB, or replays work. */
export async function readOriginalWorkPackage(blob: Blob) {
  const magic = 'FAMILY-ORIGINAL-WORK-V6\n',
    start = magic.length;
  assert.equal(await blob.slice(0, start).text(), magic);
  const length = new DataView(await blob.slice(start, start + 4).arrayBuffer()).getUint32(0, false);
  assert.ok(length > 0 && length <= 32 * 1024 * 1024);
  let offset = start + 4 + length;
  const manifest = JSON.parse(await blob.slice(start + 4, offset).text());
  assert.equal(manifest.format, 'family.original-work.v6');
  assert.equal(createHash('sha256').update(manifest.payload).digest('hex'), manifest.sha256);
  const payload = JSON.parse(manifest.payload);
  assert.equal(payload.automatic_replay, false);
  assert.equal(payload.binary_encoding, 'segments.v1');
  const nodes: Node[] = payload.graph.nodes,
    objects: unknown[] = [];
  const value = (v: Value): unknown => {
    if (v[0] === 'null') return null;
    if (v[0] === 'undefined') return undefined;
    if (v[0] === 'ref') {
      assert.ok(Number.isInteger(v[1]) && Number(v[1]) >= 0 && Number(v[1]) < nodes.length);
      return objects[Number(v[1])];
    }
    if (v[0] === 'boolean' || v[0] === 'string') return v[1];
    if (v[0] === 'number') return v[1] === '-0' ? -0 : Number(v[1]);
    if (v[0] === 'bigint') return BigInt(String(v[1]));
    throw Error('Unknown graph value');
  };
  let segment = 0,
    binaryBytes = 0;
  for (const node of nodes) {
    if (node.kind === 'object') objects.push(Object.create(node.prototype === 'null' ? null : Object.prototype));
    else if (node.kind === 'array') objects.push(new Array(node.length));
    else if (node.kind === 'date') {
      assert.ok(node.milliseconds);
      objects.push(new Date(Number(value(node.milliseconds))));
    } else if (['blob', 'file', 'array-buffer'].includes(node.kind)) {
      assert.equal(node.segment, segment++);
      assert.ok(
        typeof node.size === 'number' &&
          Number.isSafeInteger(node.size) &&
          node.size >= 0 &&
          offset + node.size <= blob.size
      );
      assert.ok(!('bytes' in node));
      const raw = blob.slice(offset, offset + node.size, node.type);
      assert.equal(await digest(raw), node.sha256);
      offset += node.size;
      binaryBytes += node.size;
      if (node.kind === 'array-buffer') objects.push(await raw.arrayBuffer());
      else if (node.kind === 'file') {
        assert.ok(typeof node.name === 'string');
        objects.push(new File([raw], node.name, { type: node.type, lastModified: node.lastModified }));
      } else objects.push(raw);
    } else throw Error('Unknown graph node');
  }
  assert.equal(offset, blob.size);
  assert.equal(binaryBytes, payload.graph.binary_bytes);
  nodes.forEach((node, i) => {
    for (const [key, v] of node.entries ?? [])
      Object.defineProperty(objects[i], key, { value: value(v), enumerable: true, configurable: true, writable: true });
  });
  return { payload, data: value(payload.graph.root), segmentCount: segment, binaryBytes };
}

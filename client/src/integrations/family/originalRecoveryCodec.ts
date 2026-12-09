import { encodeOriginalWork } from '../../sync/originalWorkArchive';
import { dependencyIdentity } from './packingBagDependencyContract';
const MAX_BYTES = 32 * 1024 * 1024;
/** Version-specific, credential-screened preservation bytes. No transport or replay. */
export function originalRecoveryCodec(format: string, refuse: () => never) {
  function keys(raw: unknown, fields: string): Record<string, unknown> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).sort().join(',') !== fields) refuse();
    return raw as Record<string, unknown>;
  }
  const sha = async (s: string) =>
    Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))), (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');
  // Inverse of the existing lossless dependency framing, bounded before and during
  // parsing. Define own properties so data named __proto__ cannot alter prototypes.
  function scalarFrame(tag: string, value: unknown): unknown {
    if (tag === 'string') {
      if (typeof value !== 'string') refuse();
      return value;
    }
    if (tag === 'boolean') {
      if (typeof value !== 'boolean') refuse();
      return value;
    }
    if (tag === 'number') {
      if (value === '-0') return -0;
      if (typeof value !== 'number' || !Number.isFinite(value)) refuse();
      return value;
    }
    return refuse();
  }
  function decode(text: string) {
    let nodes = 0;
    const readObject = (value: unknown, depth: number) => {
      if (!Array.isArray(value)) refuse();
      const obj: Record<string, unknown> = {},
        seen = new Set<string>();
      for (const e of value) {
        if (!Array.isArray(e) || e.length !== 2 || typeof e[0] !== 'string' || seen.has(e[0])) refuse();
        seen.add(e[0]);
        Object.defineProperty(obj, e[0], {
          value: read(e[1], depth + 1),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return obj;
    };
    const read = (raw: unknown, depth = 0): unknown => {
      if (++nodes > 100000 || depth > 100 || !Array.isArray(raw) || typeof raw[0] !== 'string') refuse();
      const [tag, value] = raw;
      if (raw.length === 1) {
        if (tag === 'null') return null;
        if (tag === 'undefined') return undefined;
        refuse();
      }
      if (raw.length !== 2) refuse();
      if (tag === 'array') {
        if (!Array.isArray(value)) refuse();
        return value.map((v) => read(v, depth + 1));
      }
      if (tag === 'object') return readObject(value, depth);
      return scalarFrame(tag, value);
    };
    return read(JSON.parse(text));
  }

  const bounded = (text: unknown): text is string =>
    typeof text === 'string' && new TextEncoder().encode(text).length <= MAX_BYTES;
  return {
    keys,
    async encode(data: unknown, assertCurrent: () => void) {
      await encodeOriginalWork(data, assertCurrent);
      assertCurrent();
      const payload = dependencyIdentity(data, true);
      if (!bounded(payload)) refuse();
      const text = JSON.stringify({ format, sha256: await sha(payload), payload });
      assertCurrent();
      if (!bounded(text)) refuse();
      return { text, assertCurrent };
    },
    async read(text: string, assertCurrent: () => void) {
      if (!bounded(text)) refuse();
      const outer = keys(JSON.parse(text), 'format,payload,sha256');
      if (
        outer.format !== format ||
        typeof outer.payload !== 'string' ||
        typeof outer.sha256 !== 'string' ||
        !/^[a-f0-9]{64}$/.test(outer.sha256) ||
        (await sha(outer.payload)) !== outer.sha256
      )
        refuse();
      assertCurrent();
      return decode(outer.payload);
    },
  };
}

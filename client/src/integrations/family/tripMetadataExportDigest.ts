type Row = Record<string, unknown>;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Invalid export digest grammar');
}
function object(v: unknown): Row {
  check(v && typeof v === 'object' && !Array.isArray(v));
  return v as Row;
}
/** Only the validated command grammar (ASCII object keys and safe integers)
 * reaches this serializer. PostgreSQL jsonb text orders object keys by byte
 * length, then byte order, and separates values with a space. Golden service
 * captures independently bind these digests; no export/command is rewritten. */
function jsonb(v: unknown): string {
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'number') {
    check(Number.isSafeInteger(v));
    return JSON.stringify(v);
  }
  if (Array.isArray(v)) return '[' + v.map(jsonb).join(', ') + ']';
  const r = object(v),
    keys = Object.keys(r);
  check(keys.every((k) => /^[a-z_][a-z_0-9]*$/.test(k)));
  keys.sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
  return '{' + keys.map((k) => JSON.stringify(k) + ': ' + jsonb(r[k])).join(', ') + '}';
}
export async function metadataExportValueDigest(v: unknown) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(jsonb(v)));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

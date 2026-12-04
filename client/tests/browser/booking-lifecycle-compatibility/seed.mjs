// Synthetic compatibility fixtures only. Never loaded by the product or used as a writer.
import { createHash } from 'node:crypto';

const hash = (v) => createHash('sha256').update(v).digest('hex');
export function originalHash(value) {
  const encode = (v) => {
    if (v === undefined) return ['undefined'];
    if (v === null) return ['null'];
    if (typeof v === 'number') return ['number', Object.is(v, -0) ? '-0' : v];
    if (typeof v === 'string' || typeof v === 'boolean') return [typeof v, v];
    if (Array.isArray(v)) return ['array', v.map(encode)];
    return [
      'object',
      Object.entries(v)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, x]) => [k, encode(x)]),
    ];
  };
  return hash(JSON.stringify(encode(value)));
}
export function lifecycleRow(command, source, native, proposal) {
  const review = command.format === 'family.booking-lifecycle-review.v1';
  return {
    id: command.operation_id,
    tripId: native,
    method: 'POST',
    url: `/trips/${command.scope.trip_id}/family/booking-lifecycle/${review ? 'reviews' : 'commands'}`,
    body: {
      format: review ? 'family.booking-lifecycle-review-intent.v1' : 'family.booking-lifecycle-intent.v1',
      source_url: source,
      command,
      ...(review ? { proposal } : {}),
    },
    createdAt: Date.now(),
    status: 'pending',
    attempts: 0,
    lastError: null,
    retentionPolicy: 'family-original-v1',
    schemaVersion: 19,
    buildVersion: '5.1.4',
  };
}
export function lifecycleJournal(row, state, proof) {
  return {
    tripId: -4,
    status: 'idle',
    lastSyncedAt: null,
    tilesBbox: null,
    filesCachedCount: 0,
    familyBookingCreationArchive: {
      format: 'family.original-command-archive.v10',
      booking_creation: [],
      transport_route: [],
      transport_document: [],
      transport_conversion: [],
      stay_management: [],
      booking_units: [],
      booking_unit_reviews: [],
      booking_lifecycle: [{ id: row.id, row, row_sha256: originalHash(row), state, proof }],
    },
  };
}

/** Only the plain-data subset used by these synthetic fixtures; never a product importer. */
export function decodeFixtureGraph(graph) {
  if (!Array.isArray(graph.nodes) || graph.nodes.length > 1000) throw Error('Bounded fixture graph required');
  const objects = graph.nodes.map((node) => {
    if (node.kind === 'object' && node.prototype === 'object') return {};
    if (node.kind === 'array' && Number.isSafeInteger(node.length) && node.length >= 0 && node.length < 5000)
      return Array(node.length);
    throw Error('Only plain fixture objects and arrays are expected');
  });
  const value = (v) => {
    if (!Array.isArray(v)) throw Error('Typed fixture value required');
    if (v[0] === 'ref' && Number.isSafeInteger(v[1]) && v[1] >= 0 && v[1] < objects.length) return objects[v[1]];
    if (v[0] === 'null') return null;
    if (v[0] === 'undefined') return undefined;
    if (v[0] === 'number' && typeof v[1] === 'number' && Number.isFinite(v[1])) return v[1];
    if (v[0] === 'string' && typeof v[1] === 'string') return v[1];
    if (v[0] === 'boolean' && typeof v[1] === 'boolean') return v[1];
    throw Error('Unsupported fixture value');
  };
  graph.nodes.forEach((node, i) => {
    for (const [key, item] of node.entries) {
      if (typeof key !== 'string' || Object.hasOwn(objects[i], key)) throw Error('Unique fixture field required');
      Object.defineProperty(objects[i], key, {
        value: value(item),
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
  });
  return value(graph.root);
}

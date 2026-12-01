import { describe, expect, it } from 'vitest';
import {
  transportRouteCommand,
  transportRouteContext,
  transportRouteOutcome,
  transportRouteReceipt,
  type TransportRouteCommand,
  type TransportRouteContext,
  type TransportRouteOutcome,
  type TransportRouteReceipt,
} from './transportRouteContract';

const id = (n: number) => `f02c0000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const scope: TransportRouteCommand['scope'] = {
  version: 1,
  layer: 'published',
  trip_id: id(1),
  family_id: id(2),
  user_id: id(3),
  person_id: id(4),
  session_id: id(5),
};
const textFields = ['carrier_name', 'service_number', 'platform', 'seat'] as const;
const jsonBytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;
function command(count = 3): TransportRouteCommand {
  return {
    format: 'family.transport-route.v1',
    operation_id: id(6),
    reservation_id: id(7),
    scope: { ...scope },
    observation: { trip_revision: 1, state_sha256: 'ab01'.repeat(16) },
    route: {
      endpoints: Array.from({ length: count }, (_, sequence) => ({
        id: id(100 + sequence),
        sequence,
        role: sequence === 0 ? 'from' : sequence === count - 1 ? 'to' : 'stop',
        name: ` Station ${sequence} `,
        code: null,
        latitude: null,
        longitude: null,
      })),
      legs: Array.from({ length: Math.max(0, count - 1) }, (_, sequence) => ({
        id: id(200 + sequence),
        sequence,
        from_endpoint_id: id(100 + sequence),
        to_endpoint_id: id(101 + sequence),
        carrier_name: null,
        service_number: null,
        platform: null,
        seat: null,
      })),
    },
  };
}
function context(): TransportRouteContext {
  const c = command();
  return {
    format: 'family.transport-route-context.v1',
    reservation_id: c.reservation_id,
    scope: c.scope,
    observation: c.observation,
    admission: { save: true },
    native_controls: false,
  };
}
function receipt(changed = true): TransportRouteReceipt {
  return {
    format: 'family.transport-route-receipt.v1',
    state: 'published',
    operation_id: id(6),
    trip_id: id(1),
    reservation_id: id(7),
    changed,
    read_current_required: true,
  };
}
function outcome(): TransportRouteOutcome {
  return {
    format: 'family.transport-route-outcome.v1',
    operation_id: id(6),
    reservation_id: id(7),
    trip_id: id(1),
    current_scope: { ...scope },
    status: 'unknown',
    acknowledgement: null,
  };
}

describe('transport route command', () => {
  it.each([2, 3, 64])('preserves a complete %i-endpoint route, including explicit nulls and text', (count) => {
    const c = command(count);
    expect(transportRouteCommand.parse(c)).toEqual(c);
  });
  it('keeps endpoint and leg identities stable when stops are reordered and the chain is relinked', () => {
    const original = command(4),
      c = structuredClone(original);
    const [from, first, second, to] = c.route.endpoints;
    c.route.endpoints = [from, second, first, to].map((e, sequence) => ({ ...e, sequence }));
    c.route.legs = c.route.legs.map((l, sequence) => ({
      ...l,
      from_endpoint_id: c.route.endpoints[sequence].id,
      to_endpoint_id: c.route.endpoints[sequence + 1].id,
    }));
    const parsed = transportRouteCommand.parse(c);
    expect(parsed).toEqual(c);
    expect(parsed.route.endpoints.map((e) => e.id)).toEqual([id(100), id(102), id(101), id(103)]);
    expect(parsed.route.legs.map((l) => l.id)).toEqual(original.route.legs.map((l) => l.id));
    expect(original.route.endpoints[1].id).toBe(id(101));
  });
  it.each([0, 1, 65])('refuses %i endpoints', (count) => {
    expect(transportRouteCommand.safeParse(command(count)).success).toBe(false);
  });
  it.each(['missing', 'extra', 'duplicate_sequence', 'gap', 'reversed_order'] as const)(
    'refuses a %s leg chain',
    (kind) => {
      const c = command(),
        legs = c.route.legs;
      if (kind === 'missing') legs.pop();
      if (kind === 'extra') legs.push({ ...legs[0], id: id(300), sequence: 2 });
      if (kind === 'duplicate_sequence') legs[1].sequence = 0;
      if (kind === 'gap') legs[1].sequence = 2;
      if (kind === 'reversed_order') legs.reverse();
      expect(transportRouteCommand.safeParse(c).success).toBe(false);
    }
  );
  it.each(['duplicate_sequence', 'gap', 'reversed_order', 'wrong_from', 'wrong_stop', 'wrong_to'] as const)(
    'refuses %s endpoints',
    (kind) => {
      const c = command(),
        endpoints = c.route.endpoints;
      if (kind === 'duplicate_sequence') endpoints[1].sequence = 0;
      if (kind === 'gap') endpoints[1].sequence = 2;
      if (kind === 'reversed_order') endpoints.reverse();
      if (kind === 'wrong_from') endpoints[0].role = 'stop';
      if (kind === 'wrong_stop') endpoints[1].role = 'from';
      if (kind === 'wrong_to') endpoints[2].role = 'stop';
      expect(transportRouteCommand.safeParse(c).success).toBe(false);
    }
  );
  it.each(['endpoint', 'leg'] as const)('refuses noninteger, negative or unsafe %s sequences', (part) => {
    for (const sequence of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity]) {
      const c = command();
      (part === 'endpoint' ? c.route.endpoints : c.route.legs)[0].sequence = sequence;
      expect(transportRouteCommand.safeParse(c).success).toBe(false);
    }
  });
  it.each(['foreign_from', 'foreign_to', 'skip', 'reverse', 'self_link'] as const)(
    'refuses a %s endpoint link',
    (kind) => {
      const c = command(),
        l = c.route.legs[0];
      if (kind === 'foreign_from') l.from_endpoint_id = id(900);
      if (kind === 'foreign_to') l.to_endpoint_id = id(900);
      if (kind === 'skip') l.to_endpoint_id = c.route.endpoints[2].id;
      if (kind === 'reverse') [l.from_endpoint_id, l.to_endpoint_id] = [l.to_endpoint_id, l.from_endpoint_id];
      if (kind === 'self_link') l.to_endpoint_id = l.from_endpoint_id;
      expect(transportRouteCommand.safeParse(c).success).toBe(false);
    }
  );
  it('compares UUID references case-insensitively while preserving their wire spelling', () => {
    const c = command();
    c.route.legs[0].from_endpoint_id = c.route.endpoints[0].id.toUpperCase();
    c.route.legs[0].to_endpoint_id = c.route.endpoints[1].id.toUpperCase();
    expect(transportRouteCommand.parse(c)).toEqual(c);
  });
  it('rejects every pairwise collision across operation, reservation, endpoint and leg UUIDs, including case variants', () => {
    const identities = ['operation', 'reservation', 'endpoint0', 'endpoint1', 'endpoint2', 'leg0', 'leg1'] as const;
    const identity = (c: TransportRouteCommand, key: (typeof identities)[number]) => {
      if (key === 'operation')
        return {
          get: () => c.operation_id,
          set: (v: string) => {
            c.operation_id = v;
          },
        };
      if (key === 'reservation')
        return {
          get: () => c.reservation_id,
          set: (v: string) => {
            c.reservation_id = v;
          },
        };
      const row = key.startsWith('endpoint')
        ? c.route.endpoints[Number(key.slice(-1))]
        : c.route.legs[Number(key.slice(-1))];
      return {
        get: () => row.id,
        set: (v: string) => {
          row.id = v;
        },
      };
    };
    for (let a = 0; a < identities.length; a++) {
      for (let b = a + 1; b < identities.length; b++) {
        for (const uppercase of [false, true]) {
          const c = command(),
            source = identity(c, identities[a]).get(),
            target = identity(c, identities[b]);
          const previous = target.get(),
            duplicate = uppercase ? source.toUpperCase() : source;
          target.set(duplicate);
          // Keep the chain otherwise valid so identity collisions are the only defect.
          for (const l of c.route.legs) {
            if (l.from_endpoint_id === previous) l.from_endpoint_id = duplicate;
            if (l.to_endpoint_id === previous) l.to_endpoint_id = duplicate;
          }
          expect(transportRouteCommand.safeParse(c).success, `${identities[a]} / ${identities[b]}`).toBe(false);
        }
      }
    }
  });
  it.each(['operation_id', 'reservation_id', 'endpoint_id', 'leg_id', 'link_id'] as const)(
    'requires a UUID for %s',
    (field) => {
      const c = command();
      if (field === 'operation_id' || field === 'reservation_id') c[field] = '123';
      if (field === 'endpoint_id') c.route.endpoints[0].id = '123';
      if (field === 'leg_id') c.route.legs[0].id = '123';
      if (field === 'link_id') c.route.legs[0].from_endpoint_id = '123';
      expect(transportRouteCommand.safeParse(c).success).toBe(false);
    }
  );
  it.each(['', ' ', '\n\t', '\u2003'])('refuses a blank endpoint name %j', (name) => {
    const c = command();
    c.route.endpoints[0].name = name;
    expect(transportRouteCommand.safeParse(c).success).toBe(false);
  });
  it.each(['name', 'code', ...textFields])('enforces the exact UTF-8 byte bound for %s', (field) => {
    const c = command(),
      bound = field === 'code' ? 128 : 4096;
    const row = field === 'name' || field === 'code' ? c.route.endpoints[0] : c.route.legs[0];
    const text = 'あ'.repeat(Math.floor(bound / 3)) + 'x'.repeat(bound % 3);
    Object.assign(row, { [field]: text });
    expect(transportRouteCommand.parse(c)).toEqual(c);
    Object.assign(row, { [field]: text + 'x' });
    expect(transportRouteCommand.safeParse(c).success).toBe(false);
  });
  it('allows empty optional text while requiring explicit nullable fields', () => {
    const c = command();
    c.route.endpoints[0].code = '';
    for (const field of textFields) c.route.legs[0][field] = '';
    expect(transportRouteCommand.parse(c)).toEqual(c);
    for (const field of ['code', 'latitude', 'longitude']) {
      const missing = structuredClone(c);
      Reflect.deleteProperty(missing.route.endpoints[0], field);
      expect(transportRouteCommand.safeParse(missing).success).toBe(false);
    }
    for (const field of textFields) {
      const missing = structuredClone(c);
      Reflect.deleteProperty(missing.route.legs[0], field);
      expect(transportRouteCommand.safeParse(missing).success).toBe(false);
    }
  });
  it.each([
    [-90, -180],
    [90, 180],
    [0, 0],
    [null, null],
  ])('accepts paired coordinates %s / %s', (latitude, longitude) => {
    const c = command();
    Object.assign(c.route.endpoints[0], { latitude, longitude });
    expect(transportRouteCommand.parse(c)).toEqual(c);
  });
  it.each([
    [null, 0],
    [0, null],
    [-90.01, 0],
    [90.01, 0],
    [0, -180.01],
    [0, 180.01],
    [NaN, 0],
    [0, Infinity],
    [-Infinity, 0],
  ])('refuses unpaired, nonfinite or out-of-range coordinates %s / %s', (latitude, longitude) => {
    const c = command();
    Object.assign(c.route.endpoints[0], { latitude, longitude });
    expect(transportRouteCommand.safeParse(c).success).toBe(false);
  });
  it('enforces the exact 262144-byte serialized command limit across otherwise valid fields', () => {
    const c = command(32);
    let remaining = 262144 - jsonBytes(c);
    for (const l of c.route.legs) {
      for (const field of textFields) {
        if (remaining === 0) break;
        l[field] = 'x'.repeat(Math.min(4096, remaining + 2));
        remaining = 262144 - jsonBytes(c);
      }
    }
    expect(jsonBytes(c)).toBe(262144);
    expect(transportRouteCommand.parse(c)).toEqual(c);
    c.route.endpoints[0].name += 'x';
    expect(jsonBytes(c)).toBe(262145);
    expect(transportRouteCommand.safeParse(c).success).toBe(false);
  });
  it('counts JSON escaping in the command budget even when every raw field fits its UTF-8 limit', () => {
    const c = command(20),
      text = '\\'.repeat(4096);
    for (const e of c.route.endpoints) e.name = text;
    for (const l of c.route.legs) l.carrier_name = text;
    expect((c.route.endpoints.length + c.route.legs.length) * 4096).toBeLessThan(262144);
    expect(jsonBytes(c)).toBeGreaterThan(262144);
    expect(transportRouteCommand.safeParse(c).success).toBe(false);
  });
  it.each(['root', 'scope', 'observation', 'route', 'endpoint', 'leg'] as const)(
    'rejects unknown clocks, catalog links, costs and travelers at %s',
    (level) => {
      for (const field of [
        'clocks',
        'starts_at',
        'local_date',
        'time_zone',
        'place_id',
        'catalog',
        'cost',
        'travelers',
      ]) {
        const c = command();
        const row =
          level === 'root'
            ? c
            : level === 'scope'
              ? c.scope
              : level === 'observation'
                ? c.observation
                : level === 'route'
                  ? c.route
                  : level === 'endpoint'
                    ? c.route.endpoints[0]
                    : c.route.legs[0];
        Object.assign(row, { [field]: null });
        expect(transportRouteCommand.safeParse(c).success, `${level}.${field}`).toBe(false);
      }
    }
  );
});

describe('transport route scope and observation', () => {
  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity, '1', null, undefined])(
    'refuses an invalid observed revision %s in commands and contexts',
    (trip_revision) => {
      for (const [schema, value] of [
        [transportRouteCommand, command()],
        [transportRouteContext, context()],
      ] as const) {
        expect(schema.safeParse({ ...value, observation: { ...value.observation, trip_revision } }).success).toBe(
          false
        );
      }
    }
  );
  it('accepts the largest safe observed revision', () => {
    const c = command();
    c.observation.trip_revision = Number.MAX_SAFE_INTEGER;
    expect(transportRouteCommand.parse(c)).toEqual(c);
  });
  it.each(['a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'g'.repeat(64), 'a'.repeat(64) + '\n', '', null, undefined])(
    'requires exactly 64 lowercase hexadecimal hash characters: %j',
    (state_sha256) => {
      for (const [schema, value] of [
        [transportRouteCommand, command()],
        [transportRouteContext, context()],
      ] as const) {
        expect(schema.safeParse({ ...value, observation: { ...value.observation, state_sha256 } }).success).toBe(false);
      }
    }
  );
  it('requires the original published session scope in commands, contexts and outcomes', () => {
    for (const [schema, value, key] of [
      [transportRouteCommand, command(), 'scope'],
      [transportRouteContext, context(), 'scope'],
      [transportRouteOutcome, outcome(), 'current_scope'],
    ] as const) {
      for (const invalidScope of [
        { ...scope, layer: 'myDraft' },
        { ...scope, session_id: undefined },
        { ...scope, session_id: 'invalid' },
        { ...scope, trip_id: undefined },
        { ...scope, extra: true },
        { ...scope, version: 2 },
      ])
        expect(schema.safeParse({ ...value, [key]: invalidScope }).success).toBe(false);
    }
  });
});

describe('transport route context, receipt and outcome', () => {
  it.each([true, false])('preserves save admission %s with native controls disabled', (save) => {
    const c = context();
    c.admission.save = save;
    expect(transportRouteContext.parse(c)).toEqual(c);
  });
  it('rejects native activation and nonboolean or unknown admission facts', () => {
    const c = context();
    for (const native_controls of [true, 'false', null, undefined])
      expect(transportRouteContext.safeParse({ ...c, native_controls }).success).toBe(false);
    for (const admission of [{ save: 'true' }, {}, { save: true, create: true }, null])
      expect(transportRouteContext.safeParse({ ...c, admission }).success).toBe(false);
    expect(transportRouteContext.safeParse({ ...c, reservation_id: undefined }).success).toBe(false);
    expect(transportRouteContext.safeParse({ ...c, reservation_id: 'invalid' }).success).toBe(false);
    expect(transportRouteContext.safeParse({ ...c, observation: { ...c.observation, clocks: null } }).success).toBe(
      false
    );
  });
  it.each([true, false])('accepts a published receipt with changed=%s and a required current read', (changed) => {
    const r = receipt(changed);
    expect(transportRouteReceipt.parse(r)).toEqual(r);
    expect(
      transportRouteOutcome.parse({ ...outcome(), status: 'committed', acknowledgement: r }).acknowledgement
    ).toEqual(r);
  });
  it('requires published receipts, boolean changed and an explicit current read', () => {
    const r = receipt();
    for (const bad of [
      { ...r, state: 'draft' },
      { ...r, changed: undefined },
      { ...r, changed: 'true' },
      { ...r, read_current_required: false },
      { ...r, read_current_required: undefined },
    ])
      expect(transportRouteReceipt.safeParse(bad).success).toBe(false);
  });
  it.each(['unknown', 'cancelled'] as const)('accepts %s only without an acknowledgement', (status) => {
    const o = { ...outcome(), status };
    expect(transportRouteOutcome.parse(o)).toEqual(o);
    expect(transportRouteOutcome.safeParse({ ...o, acknowledgement: receipt() }).success).toBe(false);
    expect(transportRouteOutcome.safeParse({ ...o, acknowledgement: undefined }).success).toBe(false);
  });
  it('requires a receipt for committed and rejects invented terminal states', () => {
    for (const status of ['committed', 'published', 'failed', 'pending', 'canceled'])
      expect(transportRouteOutcome.safeParse({ ...outcome(), status }).success).toBe(false);
  });
  it.each(['operation_id', 'reservation_id', 'trip_id'] as const)(
    'refuses a committed receipt with a foreign %s',
    (field) => {
      const acknowledgement = { ...receipt(), [field]: id(900) };
      expect(transportRouteOutcome.safeParse({ ...outcome(), status: 'committed', acknowledgement }).success).toBe(
        false
      );
      expect(
        transportRouteOutcome.safeParse({
          ...outcome(),
          [field]: id(900),
          status: 'committed',
          acknowledgement: receipt(),
        }).success
      ).toBe(false);
    }
  );
  it.each(['unknown', 'committed', 'cancelled'] as const)('requires trip scope consistency even for %s', (status) => {
    const o = { ...outcome(), status, acknowledgement: status === 'committed' ? receipt() : null };
    expect(transportRouteOutcome.safeParse({ ...o, current_scope: { ...scope, trip_id: id(900) } }).success).toBe(
      false
    );
  });
  it('matches outcome UUIDs case-insensitively without rewriting original IDs', () => {
    const o = { ...outcome(), status: 'committed', acknowledgement: receipt() };
    o.current_scope.trip_id = o.current_scope.trip_id.toUpperCase();
    for (const field of ['operation_id', 'reservation_id', 'trip_id'] as const)
      o.acknowledgement[field] = o.acknowledgement[field].toUpperCase();
    expect(transportRouteOutcome.parse(o)).toEqual(o);
  });
  it('rejects unknown fields and wrong format tags on every exported envelope', () => {
    for (const [schema, value] of [
      [transportRouteCommand, command()],
      [transportRouteContext, context()],
      [transportRouteReceipt, receipt()],
      [transportRouteOutcome, outcome()],
    ] as const) {
      expect(schema.safeParse({ ...value, extra: null }).success).toBe(false);
      expect(schema.safeParse({ ...value, format: 'family.booking-create.v1' }).success).toBe(false);
    }
    const o = outcome();
    expect(
      transportRouteOutcome.safeParse({
        ...o,
        status: 'committed',
        acknowledgement: { ...receipt(), clocks: null },
      }).success
    ).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import fixture from '../../../tests/fixtures/transport-document-v1.json';
import { TRANSPORT_MANUAL_TYPES, isTransportType } from './legacy/data/supabase/tripReservations';
import { manualTransportTypes, transportDocument, transportDocumentState } from './transportDocumentContract';

const fresh = () => transportDocument.parse(structuredClone(fixture));
const reference = <K extends 'airport' | 'place' | 'airline'>(kind: K) => ({
  kind,
  id: crypto.randomUUID(),
  observed_sha256: 'a'.repeat(64),
});

describe('complete manual transport document grammar', () => {
  it.each(manualTransportTypes)('retains %s header, route, codes and independent clocks', (type) => {
    const d = fresh();
    d.header.type = type;
    expect(transportDocument.parse(d)).toEqual(d);
    expect(isTransportType(type)).toBe(true);
  });
  it('matches the Family manual type set including cable cars', () => {
    expect([...manualTransportTypes].sort()).toEqual([...TRANSPORT_MANUAL_TYPES].sort());
  });
  it('retains explicit airport and place identities without inferring them from labels', () => {
    const d = fresh();
    d.route.endpoints[0].source = reference('airport');
    d.route.endpoints[1].source = reference('place');
    expect(transportDocument.parse(d)).toEqual(d);
  });
  it('retains a selected catalog airline on a flight', () => {
    const d = fresh();
    d.header.type = 'flight';
    d.route.legs[0].carrier = reference('airline');
    expect(transportDocument.parse(d)).toEqual(d);
  });
  it('rejects an airline on a non-flight or without a chosen display name', () => {
    const d = fresh();
    d.route.legs[0].carrier = reference('airline');
    expect(transportDocument.safeParse(d).success).toBe(false);
    d.header.type = 'flight';
    d.route.legs[0].carrier_name = null;
    expect(transportDocument.safeParse(d).success).toBe(false);
  });
  it('keeps header and per-leg booking references separate', () => {
    const d = fresh();
    expect(d.header.confirmation_code).toBe('HEADER-REF');
    expect(d.route.legs[0].confirmation_code).toBe('LEG-REF');
  });
  it.each(['transit', 'hotel', 'other', 'plane'])('refuses unsupported manual type %s', (type) => {
    expect(transportDocument.safeParse({ ...fresh(), header: { ...fresh().header, type } }).success).toBe(false);
  });
  it.each(['metadata', 'starts_at', 'dates', 'time_zone', 'hotel_id', 'price'])(
    'refuses unrepresented header companion %s',
    (field) => {
      const d = fresh();
      Object.assign(d.header, { [field]: 'Unrepresented' });
      expect(transportDocument.safeParse(d).success).toBe(false);
    }
  );
  it.each(['files', 'travelers', 'create_budget_entry', 'operation_id'])(
    'refuses unrepresented document companion %s',
    (field) => {
      expect(transportDocument.safeParse({ ...fresh(), [field]: [] }).success).toBe(false);
    }
  );
  it('refuses a missing field instead of silently supplying a cleared value', () => {
    const d = structuredClone(fixture);
    const { notes: _notes, ...header } = d.header;
    expect(transportDocument.safeParse({ ...d, header }).success).toBe(false);
  });
  it('requires source UUIDs and complete observations for catalog picks', () => {
    const d = fresh();
    Object.assign(d.route.endpoints[0], { source: { kind: 'airport', id: crypto.randomUUID() } });
    expect(transportDocument.safeParse(d).success).toBe(false);
  });
  it('never adds a catalog identity to a manual source', () => {
    const d = fresh();
    Object.assign(d.route.endpoints[0].source, { id: crypto.randomUUID() });
    expect(transportDocument.safeParse(d).success).toBe(false);
  });
  it('preserves route and coordinate checks when extending the original route schema', () => {
    const d = fresh();
    d.route.endpoints[0].latitude = 1;
    expect(transportDocument.safeParse(d).success).toBe(false);
    d.route.endpoints[0].longitude = 2;
    d.route.legs[0].to_endpoint_id = crypto.randomUUID();
    expect(transportDocument.safeParse(d).success).toBe(false);
  });
  it('requires distinct root and child UUIDs', () => {
    const d = fresh();
    d.reservation_id = d.route.endpoints[0].id;
    expect(transportDocument.safeParse(d).success).toBe(false);
  });
  it('requires timing for the same logical legs in the same order', () => {
    const d = fresh();
    d.schedule.legs[0].leg_id = crypto.randomUUID();
    expect(transportDocument.safeParse(d).success).toBe(false);
  });
  it('keeps date/time unknown rather than projecting today or a header clock', () => {
    const d = fresh();
    d.schedule.legs[0].arrival.local_time = '12:00';
    expect(transportDocument.parse(d)).toEqual(d);
  });
  it.each(['javascript:alert(1)', 'https://user:secret@example.invalid/ticket', 'https://example.invalid/a b'])(
    'refuses unsafe link %s',
    (url) => {
      const d = fresh();
      d.header.url = url;
      expect(transportDocument.safeParse(d).success).toBe(false);
    }
  );
  it('applies UTF-8 field bounds', () => {
    const d = fresh();
    d.header.title = '旅'.repeat(1400);
    expect(transportDocument.safeParse(d).success).toBe(false);
    d.header.title = 'Valid';
    d.route.legs[0].confirmation_code = 'x'.repeat(4097);
    expect(transportDocument.safeParse(d).success).toBe(false);
  });
  it('requires an exact scoped state shape with bounded revisions', () => {
    const state = {
      format: 'family.transport-document-state.v1',
      trip_id: crypto.randomUUID(),
      trip_revision: 1,
      schedule_revision: 3,
      document: fresh(),
    };
    expect(transportDocumentState.parse(state)).toEqual(state);
    expect(transportDocumentState.safeParse({ ...state, schedule_revision: 0 }).success).toBe(false);
    expect(transportDocumentState.safeParse({ ...state, hidden: true }).success).toBe(false);
  });
});

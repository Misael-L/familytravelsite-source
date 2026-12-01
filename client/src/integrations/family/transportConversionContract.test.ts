import { describe, expect, it } from 'vitest';
import { transportFixture, transportRow } from '../../../tests/helpers/familyTransportDocuments';
import {
  transportConversionObservation,
  transportConversionState,
  transportLegacySnapshot,
} from './transportConversionContract';
const trip = '10000000-0000-4000-8000-000000000001';
function fixture() {
  const d = transportFixture(),
    row = transportRow(d, trip);
  const original = {
    format: 'family.transport-legacy-snapshot.v1',
    trip_id: trip,
    reservation: {
      ...row.record,
      timing_kind: null,
      metadata: { vendor: { original: [1, null, 'raw'] } },
      future_fact: 'keep',
    },
    endpoints: row.endpoints.map((e) => ({
      ...e,
      local_date: '2027-04-01',
      local_time: '12:30:00.123456',
      time_zone: 'Asia/Kathmandu',
      future: { keep: true },
    })),
    legs: row.legs,
    calendar: null,
    file_links: [],
    expenses: [],
    stay_links: [],
  };
  return {
    format: 'family.transport-conversion-state.v1',
    trip_id: trip,
    reservation_id: d.reservation_id,
    original_sha256: 'a'.repeat(64),
    original_json: JSON.stringify(original),
    original,
    resolution_note: 'Explicit schedule; retain all earlier clock facts.',
    initial_document: d,
    state: {
      format: 'family.transport-document-state.v1',
      trip_id: trip,
      trip_revision: 3,
      schedule_revision: 1,
      document: d,
    },
  };
}
describe('private transport conversion provenance', () => {
  it('preserves exact opaque numbers in PostgreSQL text beyond JavaScript integer precision', () => {
    const raw = fixture();
    raw.original_json = raw.original_json.replace('"future_fact":"keep"', '"future_fact":9007199254740993');
    const original = JSON.parse(raw.original_json);
    const parsed = transportConversionState.parse({ ...raw, original });
    expect(parsed.original_json).toContain('9007199254740993');
  });
  it('refuses corrupted preserved text', () => {
    expect(transportConversionState.safeParse({ ...fixture(), original_json: '{' }).success).toBe(false);
  });
  it('refuses a preserved text/view mismatch', () => {
    const raw = fixture();
    raw.original_json = raw.original_json.replace('"future_fact":"keep"', '"future_fact":"other"');
    expect(transportConversionState.safeParse(raw).success).toBe(false);
  });
  it('preserves every unknown legacy row/metadata field without interpreting civil clocks', () => {
    const raw = fixture();
    expect(transportConversionState.parse(raw)).toEqual(raw);
    expect(transportLegacySnapshot.parse(raw.original)).toEqual(raw.original);
  });
  it('retains the original after deletion of the live booking', () => {
    const raw = { ...fixture(), state: null };
    expect(transportConversionState.parse(raw)).toEqual(raw);
  });
  it('keeps the initial interpretation separate from later legitimate live edits', () => {
    const raw = fixture();
    raw.state.document = structuredClone(raw.initial_document);
    raw.state.document.header.title = 'Later edit';
    expect(transportConversionState.parse(raw)).toEqual(raw);
  });
  for (const key of ['trip_id', 'reservation_id'] as const)
    it(`refuses a changed outer ${key}`, () => {
      const raw = fixture();
      raw[key] = '10000000-0000-4000-8000-000000000002';
      expect(transportConversionState.safeParse(raw).success).toBe(false);
    });
  it('refuses a foreign raw route child', () => {
    const raw = fixture();
    raw.original.endpoints[0].reservation_id = trip;
    expect(transportConversionState.safeParse(raw).success).toBe(false);
  });
  for (const key of ['file_links', 'expenses', 'stay_links'] as const)
    it(`refuses foreign ${key}`, () => {
      const raw = fixture();
      const changed = { ...raw, original: { ...raw.original, [key]: [{ reservation_id: trip, trip_id: trip }] } };
      expect(transportConversionState.safeParse(changed).success).toBe(false);
    });
  it('refuses a foreign calendar', () => {
    const raw = fixture();
    expect(
      transportConversionState.safeParse({
        ...raw,
        original: { ...raw.original, calendar: { trip_id: trip, reservation_id: trip } },
      }).success
    ).toBe(false);
  });
  for (const key of ['title', 'notes', 'status', 'confirmation_code', 'url'] as const)
    it(`refuses an initial ${key} edit disguised as conversion`, () => {
      const raw = fixture();
      raw.initial_document = structuredClone(raw.initial_document);
      (raw.initial_document.header as Record<string, unknown>)[key] =
        key === 'url'
          ? 'https://example.test/new'
          : key === 'status'
            ? raw.original.reservation.status === 'confirmed'
              ? 'pending'
              : 'confirmed'
            : 'Changed';
      expect(transportConversionState.safeParse(raw).success).toBe(false);
    });
  it('refuses dropping an original route child', () => {
    const raw = fixture();
    raw.original.endpoints.pop();
    expect(transportConversionState.safeParse(raw).success).toBe(false);
  });
  it('refuses changed endpoint snapshots', () => {
    const raw = fixture();
    raw.original.endpoints[0].name = 'Other';
    expect(transportConversionState.safeParse(raw).success).toBe(false);
  });
  it('refuses changed leg references', () => {
    const raw = fixture();
    raw.original.legs[0].confirmation_code = 'Other';
    expect(transportConversionState.safeParse(raw).success).toBe(false);
  });
  it('refuses silently dropping a catalog identity', () => {
    const raw = fixture();
    raw.original.endpoints[0].airport_id = trip;
    expect(transportConversionState.safeParse(raw).success).toBe(false);
  });
  for (const resolution_note of ['', ' ', 'é'.repeat(2049)])
    it('requires a bounded explicit interpretation note', () => {
      expect(transportConversionState.safeParse({ ...fixture(), resolution_note }).success).toBe(false);
    });
  it('requires a full digest and exact observation keys', () => {
    expect(transportConversionObservation.parse({ trip_revision: 1, state_sha256: 'a'.repeat(64) })).toEqual({
      trip_revision: 1,
      state_sha256: 'a'.repeat(64),
    });
    expect(transportConversionObservation.safeParse({ trip_revision: 1, state_sha256: 'a' }).success).toBe(false);
    expect(
      transportConversionObservation.safeParse({ trip_revision: 1, state_sha256: 'a'.repeat(64), assume_date: true })
        .success
    ).toBe(false);
  });
});

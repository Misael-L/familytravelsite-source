import { transportDocument, type TransportDocument } from '../../src/integrations/family/transportDocumentContract';
import type { TransportFormDay } from '../../src/integrations/family/transportFormDraft';
import base from '../fixtures/transport-document-v1.json';
export const transportFormDays: TransportFormDay[] = [
  { id: '90000000-0000-4000-8000-000000000001', day_index: 1, civil_day: null },
  { id: '90000000-0000-4000-8000-000000000002', day_index: 2, civil_day: '2028-04-01' },
];
/** Synthetic display/grammar input only; these catalog digests grant no backend authority. */
export function richTransportFormDocument(): TransportDocument {
  const d = transportDocument.parse(structuredClone(base)),
    ep = d.route.endpoints[0],
    leg = d.route.legs[0];
  d.header.type = 'flight';
  d.header.notes = '';
  d.header.confirmation_code = 'HEADER-CODE';
  d.route.endpoints = [0, 1, 2, 3].map((n) => ({
    ...ep,
    id: `20000000-0000-4000-8000-00000000000${n}`,
    sequence: n,
    role: n === 0 ? 'from' : n === 3 ? 'to' : 'stop',
    name: `Synthetic stop ${n + 1}`,
    code: n ? null : 'SYN',
    latitude: n ? null : 40.1234567890123,
    longitude: n ? null : -73.9876543210987,
    source:
      n === 0
        ? { kind: 'airport', id: '70000000-0000-4000-8000-000000000001', observed_sha256: 'a'.repeat(64) }
        : n === 1
          ? { kind: 'place', id: '70000000-0000-4000-8000-000000000002', observed_sha256: 'b'.repeat(64) }
          : { kind: 'manual' },
  }));
  d.route.legs = [0, 1, 2].map((n) => ({
    ...leg,
    id: `30000000-0000-4000-8000-00000000000${n}`,
    sequence: n,
    from_endpoint_id: d.route.endpoints[n].id,
    to_endpoint_id: d.route.endpoints[n + 1].id,
    carrier_name: `Synthetic carrier ${n + 1}`,
    service_number: `S${n + 1}`,
    confirmation_code: `LEG-${n + 1}`,
    carrier:
      n === 0
        ? { kind: 'airline', id: '70000000-0000-4000-8000-000000000003', observed_sha256: 'c'.repeat(64) }
        : { kind: 'manual' },
  }));
  const empty = () => ({
    date: { kind: 'unspecified' as const },
    local_time: null,
    time_zone: null,
    utc_offset_seconds: null,
  });
  d.schedule.legs = d.route.legs.map((l) => ({ leg_id: l.id, departure: empty(), arrival: empty() }));
  d.schedule.legs[0].departure = {
    date: { kind: 'civil', value: '2027-11-07' },
    local_time: '01:30:00.123456',
    time_zone: 'America/New_York',
    utc_offset_seconds: -14400,
  };
  d.schedule.legs[0].arrival = {
    date: { kind: 'civil', value: '2027-11-07' },
    local_time: '01:45:00.999999',
    time_zone: 'America/New_York',
    utc_offset_seconds: -18000,
  };
  d.schedule.legs[1].departure = {
    date: { kind: 'day', day_id: transportFormDays[0].id, observed_civil_day: null },
    local_time: '23:59:59.9',
    time_zone: 'Asia/Tokyo',
    utc_offset_seconds: null,
  };
  d.schedule.legs[1].arrival = {
    date: { kind: 'day', day_id: transportFormDays[1].id, observed_civil_day: '2028-04-01' },
    local_time: '12:34:56',
    time_zone: 'UTC',
    utc_offset_seconds: 0,
  };
  return transportDocument.parse(d);
}

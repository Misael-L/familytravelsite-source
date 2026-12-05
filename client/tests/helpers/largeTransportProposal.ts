import { transportDocument } from '../../src/integrations/family/transportDocumentContract';
import wire from './fixtures/transportProposalUnits.json';

/** A bounded complete document larger than the old ordinary request limit. */
export function largeTransportProposalDocument(reservation: string) {
  const d = transportDocument.parse(structuredClone(wire.create_command.document));
  d.reservation_id = reservation;
  const endpoint = d.route.endpoints[0],
    leg = d.route.legs[0];
  d.route.endpoints = Array.from({ length: 32 }, (_, i) => ({
    ...endpoint,
    id: crypto.randomUUID(),
    sequence: i,
    role: i === 0 ? 'from' : i === 31 ? 'to' : 'stop',
    name: 'E'.repeat(4096),
  }));
  d.route.legs = Array.from({ length: 31 }, (_, i) => ({
    ...leg,
    id: crypto.randomUUID(),
    sequence: i,
    from_endpoint_id: d.route.endpoints[i].id,
    to_endpoint_id: d.route.endpoints[i + 1].id,
    carrier_name: 'C'.repeat(4096),
  }));
  const clock = { date: { kind: 'unspecified' as const }, local_time: null, time_zone: null, utc_offset_seconds: null };
  d.schedule.legs = d.route.legs.map((l) => ({
    leg_id: l.id,
    departure: structuredClone(clock),
    arrival: structuredClone(clock),
  }));
  d.header.notes = 'N'.repeat(65536);
  return transportDocument.parse(d);
}

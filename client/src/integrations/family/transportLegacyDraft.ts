import { locationId } from './planLocationContract';
import type { TransportConversionContext } from './transportConversionOperations';
import { transportDocument, type TransportDocument } from './transportDocumentContract';
import { familyTransportDocumentRepo } from './transportDocumentTransport';
import { emptyTransportClock, transportFormDraft, type TransportFormDraft } from './transportFormDraft';

/** Conversion preserves the observed header/route. Clocks are chosen explicitly, never inferred from metadata. */
export async function legacyTransportDraft(
  context: TransportConversionContext,
  fence: () => Promise<void>
): Promise<TransportFormDraft> {
  const original = context.original,
    r = original.reservation;
  const source = async (kind: 'airport' | 'place' | 'airline', id: unknown) => {
    await fence();
    const result = await familyTransportDocumentRepo.catalog(context.scope.trip_id, kind, locationId.parse(id));
    await fence();
    if (result.kind === 'manual' || result.kind !== kind || result.id !== id)
      throw new Error('The original catalog link changed. Reopen the booking.');
    return result;
  };
  const endpoints = await Promise.all(
    original.endpoints.map(async (e) => ({
      id: e.id,
      sequence: e.sequence,
      role: e.role,
      name: e.name,
      code: e.code,
      latitude: e.latitude,
      longitude: e.longitude,
      source: e.airport_id
        ? await source('airport', e.airport_id)
        : e.place_id
          ? await source('place', e.place_id)
          : { kind: 'manual' },
    }))
  );
  const legs = await Promise.all(
    original.legs.map(async (l) => ({
      id: l.id,
      sequence: l.sequence,
      from_endpoint_id: l.from_endpoint_id,
      to_endpoint_id: l.to_endpoint_id,
      carrier_name: l.carrier_name,
      service_number: l.service_number,
      platform: l.platform,
      seat: l.seat,
      confirmation_code: l.confirmation_code ?? null,
      carrier: l.airline_id ? await source('airline', l.airline_id) : { kind: 'manual' },
    }))
  );
  const clocks = legs.map((l) => ({ leg_id: l.id, departure: emptyTransportClock(), arrival: emptyTransportClock() }));
  // Parse the complete draft below via a document with deliberately unspecified clocks.
  const document = transportDocument.parse({
    format: 'family.transport-document.v1',
    reservation_id: r.id,
    header: {
      type: r.type,
      status: r.status,
      title: r.title,
      notes: r.notes,
      confirmation_code: r.confirmation_code,
      url: r.url,
    },
    route: { endpoints, legs },
    schedule: {
      format: 'family.transport-schedule.v1',
      legs: legs.map((l) => ({
        leg_id: l.id,
        departure: { date: { kind: 'unspecified' }, local_time: null, time_zone: null, utc_offset_seconds: null },
        arrival: { date: { kind: 'unspecified' }, local_time: null, time_zone: null, utc_offset_seconds: null },
      })),
    },
  });
  return { ...transportFormDraft(document), schedule: { format: 'family.transport-schedule.v1', legs: clocks } };
}
export function assertConversionFacts(original: TransportFormDraft, document: TransportDocument) {
  const candidate = transportFormDraft(document);
  if (
    candidate.reservation_id !== original.reservation_id ||
    JSON.stringify(candidate.header) !== JSON.stringify(original.header) ||
    JSON.stringify(candidate.route) !== JSON.stringify(original.route)
  )
    throw new Error(
      'Convert the original booking and chosen clocks first. Reopen it afterward to change booking or route details.'
    );
}

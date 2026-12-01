import { transportDocument, type TransportDocument } from './transportDocumentContract';
import type { TransportClock } from './transportScheduleContract';

export type TransportFormDay = { id: string; day_index: number; civil_day: string | null };
export type TransportClockDraft = Omit<TransportClock, 'utc_offset_seconds'> & { utc_offset: string | null };
export type TransportEndpointDraft = Omit<TransportDocument['route']['endpoints'][number], 'latitude' | 'longitude'> & {
  latitude: string | null;
  longitude: string | null;
};
export type TransportFormDraft = Omit<TransportDocument, 'route' | 'schedule'> & {
  route: { endpoints: TransportEndpointDraft[]; legs: TransportDocument['route']['legs'] };
  schedule: {
    format: 'family.transport-schedule.v1';
    legs: {
      leg_id: string;
      departure: TransportClockDraft;
      arrival: TransportClockDraft;
    }[];
  };
};
const clockDraft = (raw: TransportClock): TransportClockDraft => {
  const { utc_offset_seconds, ...c } = structuredClone(raw);
  return { ...c, utc_offset: transportOffsetText(utc_offset_seconds) };
};
export const emptyTransportClock = (): TransportClockDraft => ({
  date: { kind: 'unspecified' },
  local_time: null,
  time_zone: null,
  utc_offset: null,
});
export const emptyTransportEndpoint = (): TransportEndpointDraft => ({
  id: crypto.randomUUID(),
  sequence: 0,
  role: 'stop',
  name: '',
  code: null,
  latitude: null,
  longitude: null,
  source: { kind: 'manual' },
});
export function emptyTransportLeg(from: string, to: string, sequence: number) {
  return {
    id: crypto.randomUUID(),
    sequence,
    from_endpoint_id: from,
    to_endpoint_id: to,
    carrier_name: null,
    service_number: null,
    platform: null,
    seat: null,
    carrier: { kind: 'manual' as const },
    confirmation_code: null,
  };
}
/** Parse first: unsupported fields must be refused, never silently dropped on opening. */
export function transportFormDraft(raw: unknown): TransportFormDraft {
  const d = transportDocument.parse(raw);
  return {
    ...structuredClone(d),
    route: {
      ...structuredClone(d.route),
      endpoints: d.route.endpoints.map((e) => ({
        ...structuredClone(e),
        latitude: e.latitude === null ? null : String(e.latitude),
        longitude: e.longitude === null ? null : String(e.longitude),
      })),
    },
    schedule: {
      ...d.schedule,
      legs: d.schedule.legs.map((l) => ({
        leg_id: l.leg_id,
        departure: clockDraft(l.departure),
        arrival: clockDraft(l.arrival),
      })),
    },
  };
}
export function newTransportFormDraft(): TransportFormDraft {
  const from = { ...emptyTransportEndpoint(), role: 'from' as const },
    to = { ...emptyTransportEndpoint(), role: 'to' as const, sequence: 1 },
    leg = emptyTransportLeg(from.id, to.id, 0);
  return {
    format: 'family.transport-document.v1',
    reservation_id: crypto.randomUUID(),
    header: { type: 'flight', status: 'pending', title: '', notes: null, confirmation_code: null, url: null },
    route: { endpoints: [from, to], legs: [leg] },
    schedule: {
      format: 'family.transport-schedule.v1',
      legs: [
        {
          leg_id: leg.id,
          departure: emptyTransportClock(),
          arrival: emptyTransportClock(),
        },
      ],
    },
  };
}
function numeric(value: string | null, label: string): number | null {
  if (value === null) return null;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) throw new Error(`${label} must be a decimal number.`);
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`${label} must be finite.`);
  return n;
}
function clockValue(c: TransportClockDraft, days: readonly TransportFormDay[]): TransportClock {
  if (c.date.kind === 'day') {
    const selected = c.date,
      observed = days.find((d) => d.id === selected.day_id);
    if (!observed || observed.civil_day !== selected.observed_civil_day)
      throw new Error('A selected Trip day changed. Reopen the transport form before saving.');
  }
  const { utc_offset, ...clock } = structuredClone(c);
  return { ...clock, utc_offset_seconds: transportOffsetSeconds(utc_offset) };
}
/** Clocks, dates, sources and optional text remain separate; nothing is inferred from today. */
export function transportFormDocument(d: TransportFormDraft, days: readonly TransportFormDay[]): TransportDocument {
  return transportDocument.parse({
    ...structuredClone(d),
    route: {
      ...structuredClone(d.route),
      endpoints: d.route.endpoints.map((e) => ({
        ...structuredClone(e),
        latitude: numeric(e.latitude, 'Latitude'),
        longitude: numeric(e.longitude, 'Longitude'),
      })),
    },
    schedule: {
      ...d.schedule,
      legs: d.schedule.legs.map((l) => ({
        leg_id: l.leg_id,
        departure: clockValue(l.departure, days),
        arrival: clockValue(l.arrival, days),
      })),
    },
  });
}
export const transportNullableInput = (value: string) => (value === '' ? null : value);
export function transportOffsetText(value: number | null): string | null {
  if (value === null) return null;
  const seconds = Math.abs(value),
    pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${value < 0 ? '-' : '+'}${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}` +
    (seconds % 60 ? `:${pad(seconds % 60)}` : '')
  );
}
export function transportOffsetSeconds(text: string | null): number | null {
  if (text === null) return null;
  const match = /^([+-])([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(text);
  if (!match) throw new Error('Use a signed UTC offset such as +02:00 or -05:00.');
  const n = Number(match[2]) * 3600 + Number(match[3]) * 60 + Number(match[4] ?? 0);
  return match[1] === '-' && n ? -n : n;
}

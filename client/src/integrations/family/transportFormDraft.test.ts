import { expect, it } from 'vitest';
import clockVectors from '../../../tests/fixtures/transport-clock-v1.json';
import base from '../../../tests/fixtures/transport-document-v1.json';
import { richTransportFormDocument, transportFormDays } from '../../../tests/helpers/transportForm';
import { manualTransportTypes, transportDocument } from './transportDocumentContract';
import { chooseTransportCarrier, chooseTransportEndpoint } from './transportFormCatalog';
import {
  newTransportFormDraft,
  transportFormDocument,
  transportFormDraft,
  transportOffsetSeconds,
  transportOffsetText,
} from './transportFormDraft';
import { transportClock } from './transportScheduleContract';
it('round-trips a complete saved document including independent sources, geometry, codes and microseconds', () => {
  const d = richTransportFormDocument();
  expect(transportFormDocument(transportFormDraft(d), transportFormDays)).toEqual(d);
  const draft = transportFormDraft(d);
  draft.header.title = 'Changed title';
  expect(transportFormDocument(draft, transportFormDays)).toEqual({
    ...d,
    header: { ...d.header, title: 'Changed title' },
  });
  expect(d.header.title).toBe('Synthetic manual journey');
});
it.each(manualTransportTypes)('preserves the complete manual %s document', (type) => {
  const d = transportDocument.parse(base);
  d.header.type = type;
  expect(transportFormDocument(transportFormDraft(d), [])).toEqual(d);
});
it.each(clockVectors.cases.filter((c) => c.client))('preserves the existing clock contract vector: $name', (vector) => {
  const d = transportDocument.parse(base),
    clock = transportClock.parse(vector.clock);
  d.schedule.legs[0].departure = clock;
  const days =
    clock.date.kind === 'day'
      ? [{ id: clock.date.day_id, day_index: 1, civil_day: clock.date.observed_civil_day }]
      : [];
  expect(transportFormDocument(transportFormDraft(d), days).schedule.legs[0].departure).toEqual(clock);
});
it.each([null, -86399, -19800, -18000, -14400, -1, 0, 1, 19800, 86399])(
  'retains the exact offset %s without minute truncation',
  (n) => {
    expect(transportOffsetSeconds(transportOffsetText(n))).toBe(n);
  }
);
it.each(['02:00', '+24:00', '+00:60', '+00:00:60', '  ', '0', '+02:00:00.1'])(
  'refuses ambiguous or invalid offset %s',
  (text) => {
    expect(() => transportOffsetSeconds(text)).toThrow();
  }
);
it('keeps incomplete drafts editable while refusing invalid data at the save boundary', () => {
  const d = newTransportFormDraft();
  expect(d.schedule.legs[0].departure.date.kind).toBe('unspecified');
  expect(() => transportFormDocument(d, [])).toThrow();
  d.header.title = 'New trip';
  d.route.endpoints[0].name = 'From';
  d.route.endpoints[1].name = 'To';
  expect(transportFormDocument(d, []).schedule.legs[0].departure.date).toEqual({ kind: 'unspecified' });
});
it('refuses a changed or unavailable observed Trip day instead of using the current date', () => {
  const draft = transportFormDraft(richTransportFormDocument());
  expect(() => transportFormDocument(draft, [])).toThrow('selected Trip day changed');
  expect(() =>
    transportFormDocument(
      draft,
      transportFormDays.map((d) => ({ ...d, civil_day: null }))
    )
  ).toThrow('selected Trip day changed');
});
it('requires paired finite coordinates and refuses blank-to-zero and partial numeric coercion', () => {
  const d = transportFormDraft(base);
  d.route.endpoints[0].latitude = ' ';
  expect(() => transportFormDocument(d, [])).toThrow('decimal');
  d.route.endpoints[0].latitude = '1suffix';
  expect(() => transportFormDocument(d, [])).toThrow('decimal');
  d.route.endpoints[0].latitude = '1.25';
  expect(() => transportFormDocument(d, [])).toThrow();
  d.route.endpoints[0].longitude = '-2.5';
  expect(transportFormDocument(d, []).route.endpoints[0].latitude).toBe(1.25);
});
it('retains null and empty optional strings without normalizing unrelated fields', () => {
  const d = transportDocument.parse(base);
  d.header.notes = '';
  d.route.legs[0].seat = '';
  expect(transportFormDocument(transportFormDraft(d), [])).toEqual(d);
});
it('refuses unrepresented saved fields rather than dropping them while seeding', () => {
  expect(() => transportFormDraft({ ...base, companion: 'must not vanish' })).toThrow();
  expect(() => transportFormDraft({ ...base, header: { ...base.header, legacy_metadata: {} } })).toThrow();
});
it('keeps a selected source observation exact without guessing it from the name', () => {
  const d = transportFormDraft(richTransportFormDocument()),
    before = structuredClone(d.route.endpoints[0]);
  const picked = chooseTransportEndpoint(before, {
    name: 'Chosen place',
    code: 'P',
    latitude: null,
    longitude: null,
    source: { kind: 'place', id: crypto.randomUUID(), observed_sha256: 'd'.repeat(64) },
  });
  expect(picked.id).toBe(before.id);
  expect(picked.source.kind).toBe('place');
  expect(before).toEqual(d.route.endpoints[0]);
  expect(() =>
    chooseTransportEndpoint(before, {
      ...picked,
      code: picked.code ?? null,
      latitude: null,
      longitude: null,
      source: { kind: 'place', id: crypto.randomUUID() } as never,
    })
  ).toThrow();
});
it('requires an explicit manual carrier choice when moving away from flight type', () => {
  const d = richTransportFormDocument(),
    leg = d.route.legs[0];
  expect(() => chooseTransportCarrier(leg, { name: 'Airline', source: leg.carrier }, 'train')).toThrow(
    'manual carrier'
  );
  expect(chooseTransportCarrier(leg, { name: 'Train operator', source: { kind: 'manual' } }, 'train')).toMatchObject({
    id: leg.id,
    carrier: { kind: 'manual' },
  });
});

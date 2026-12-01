import { expect, it } from 'vitest';
import { richTransportFormDocument, transportFormDays } from '../../../tests/helpers/transportForm';
import { emptyTransportEndpoint, transportFormDocument, transportFormDraft } from './transportFormDraft';
import { applyTransportRoute, previewTransportRoute } from './transportFormRouteDraft';
const fresh = () => transportFormDraft(richTransportFormDocument());
it('keeps every fact and identity for a no-op route preview', () => {
  const d = fresh(),
    preview = previewTransportRoute(d, d.route.endpoints);
  expect(preview.removed).toEqual([]);
  expect(applyTransportRoute(d, preview, false)).toEqual(d);
});
it('splits a logical connection only after explicit confirmation, preserving unrelated legs and clocks', () => {
  const d = fresh(),
    stop = { ...emptyTransportEndpoint(), name: 'New stop' };
  const preview = previewTransportRoute(d, [...d.route.endpoints.slice(0, 1), stop, ...d.route.endpoints.slice(1)]);
  expect(preview.removed).toEqual([{ leg: d.route.legs[0], timing: d.schedule.legs[0] }]);
  expect(() => applyTransportRoute(d, preview, false)).toThrow('Confirm');
  const next = applyTransportRoute(d, preview, true);
  expect(next.route.legs.slice(2)).toEqual(d.route.legs.slice(1).map((l, i) => ({ ...l, sequence: i + 2 })));
  expect(next.schedule.legs.slice(2)).toEqual(d.schedule.legs.slice(1));
  expect(next.schedule.legs[0].departure.date.kind).toBe('unspecified');
  expect(new Set(next.route.legs.map((l) => l.id)).size).toBe(4);
  expect(next.route.legs[0].id).not.toBe(d.route.legs[0].id);
  expect(transportFormDocument(next, transportFormDays).route.legs).toHaveLength(4);
});
it('removes a stop with new leg identities and explicitly lists both removed connections', () => {
  const d = fresh(),
    p = previewTransportRoute(
      d,
      d.route.endpoints.filter((_, i) => i !== 1)
    );
  expect(p.removed.map((x) => x.leg.id)).toEqual(d.route.legs.slice(0, 2).map((l) => l.id));
  const next = applyTransportRoute(d, p, true);
  expect(next.route.legs[1].id).toBe(d.route.legs[2].id);
  expect(next.schedule.legs[1]).toEqual(d.schedule.legs[2]);
});
it('reorders stops without silently attaching old carrier facts or clocks to different connections', () => {
  const d = fresh(),
    [a, b, c, e] = d.route.endpoints,
    p = previewTransportRoute(d, [a, c, b, e]);
  expect(p.removed).toHaveLength(3);
  expect(p.after.route.legs.every((l) => !d.route.legs.some((old) => old.id === l.id))).toBe(true);
  expect(p.after.schedule.legs.every((l) => l.departure.utc_offset === null && l.arrival.local_time === null)).toBe(
    true
  );
});
it('refuses applying a preview to later edits, so confirmation cannot erase newer work', () => {
  const d = fresh(),
    p = previewTransportRoute(d, d.route.endpoints.slice(1));
  d.header.notes = 'Later note';
  expect(() => applyTransportRoute(d, p, true)).toThrow('form changed');
  expect(d.header.notes).toBe('Later note');
});
it('never changes the original while preparing or applying a route preview', () => {
  const d = fresh(),
    original = structuredClone(d),
    p = previewTransportRoute(d, d.route.endpoints.slice(1));
  const next = applyTransportRoute(d, p, true);
  next.header.title = 'Another form';
  expect(d).toEqual(original);
  expect(p.after.header.title).toBe(original.header.title);
});
it('refuses duplicate stops, missing timing and unsupported route sizes', () => {
  const d = fresh();
  expect(() => previewTransportRoute(d, [d.route.endpoints[0]])).toThrow();
  expect(() => previewTransportRoute(d, [d.route.endpoints[0], d.route.endpoints[0]])).toThrow();
  d.schedule.legs = [];
  expect(() => previewTransportRoute(d, d.route.endpoints)).toThrow('timing is missing');
});

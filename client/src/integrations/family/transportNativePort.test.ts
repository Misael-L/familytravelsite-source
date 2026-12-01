import { beforeEach, expect, it, vi } from 'vitest';
import { buildReservation, buildTrip } from '../../../tests/helpers/factories';
import { conversionProtocolFixture, conversionScope as scope } from '../../../tests/helpers/familyTransportConversion';
import { transportFixture, transportSnapshot } from '../../../tests/helpers/familyTransportDocuments';
import { resetAllStores } from '../../../tests/helpers/store';
import { useTripStore } from '../../store/tripStore';
import type { PlannerCohortBookings } from './plannerCohortBookings';
import type { createPlannerViewReader } from './plannerView';
import type { FamilyFrontendRepository } from './repository';
import { transportFormDocument } from './transportFormDraft';
import { createTransportNativePort } from './transportNativePort';
const boundary = vi.hoisted(() => ({ read: vi.fn(), lease: vi.fn() }));
vi.mock('../../sync/readSession', () => ({ captureReadSession: () => ({ assertCurrent: boundary.lease }) }));
vi.mock('./plannerBookings', () => ({ createPlannerBookingReader: vi.fn(() => ({ read: boundary.read })) }));
vi.mock('./plannerCommandRecovery', () => ({
  createPlannerCommandRecovery: () => ({ inspect: vi.fn(async () => null), export: vi.fn() }),
}));
vi.mock('./legacy/data/supabase/env', () => ({ getSupabaseUrl: () => 'https://fixture.supabase.invalid' }));
let source: string, layer: string, actor: { userId: string; familyId: string; personId: string }, revision: number;
let repo: FamilyFrontendRepository,
  reader: ReturnType<typeof createPlannerViewReader>,
  bookings: Pick<PlannerCohortBookings, 'openTransportDocument' | 'openTransportConversion'>;
let packet: ReturnType<typeof transportSnapshot>['booking_view'];
const read = vi.fn(),
  save = vi.fn(),
  close = vi.fn(),
  refresh = vi.fn();
const doc = () => transportFixture();
const context = (edit: boolean) => ({
  format: 'family.transport-document-context.v1',
  mode: edit ? 'edit' : 'create',
  reservation_id: edit ? doc().reservation_id : null,
  scope,
  observation: { trip_revision: 3, state_sha256: edit ? 'a'.repeat(64) : null },
  state: edit ? transportSnapshot(doc(), scope, 3).documents[0] : null,
  admission: { save: true },
  native_controls: false,
});
beforeEach(async () => {
  resetAllStores();
  source = 'https://fixture.supabase.invalid';
  layer = 'published';
  revision = 3;
  actor = { userId: scope.user_id, familyId: scope.family_id, personId: scope.person_id };
  for (const f of [save, close, read, refresh, boundary.read, boundary.lease]) f.mockReset();
  useTripStore.setState({ trip: buildTrip({ id: 21 }), reservations: [] });
  const ids = {
    register: (kind: string) => (kind === 'trip' ? 21 : 42),
    uuid: (_kind: string, value: unknown) => (value === 42 || value === '42' ? doc().reservation_id : value),
  };
  repo = {
    session: vi.fn(async () => actor),
    tripUuid: vi.fn(async () => scope.trip_id),
    views: vi.fn(async () => ({ ids })),
    getLayer: () => layer,
    captureContext: () => ({ assertCurrent: () => {} }),
    invalidate: vi.fn(),
  } as unknown as FamilyFrontendRepository;
  read.mockImplementation(async () => ({ scope: { ...scope, layer }, state: { trip_revision: revision, days: [] } }));
  reader = { read } as unknown as ReturnType<typeof createPlannerViewReader>;
  packet = transportSnapshot(doc(), scope, 3).booking_view;
  boundary.read.mockImplementation(async () => ({
    packet,
    reservations: [
      buildReservation({ id: 42, family_transport_document: transportSnapshot(doc(), scope, 3).documents[0] } as never),
    ],
    fence: async () => {},
  }));
  save.mockImplementation(async (document) => {
    useTripStore.setState({
      reservations: [
        buildReservation({
          id: 42,
          family_transport_document: { ...transportSnapshot(document, scope, 3).documents[0] },
        } as never),
      ],
    });
  });
  bookings = {
    openTransportDocument: vi.fn(async (request) => ({ context: context(!!request.reservationId), save, close })),
    openTransportConversion: vi.fn(async () => ({ context: (await conversionProtocolFixture()).context, save, close })),
  } as unknown as typeof bookings;
});
const port = (qualified = true) =>
  createTransportNativePort(repo, reader, bookings, { qualified, source: () => source, refresh });
it('defaults to held and refuses imports/automated requests before a read or writer opens', async () => {
  await expect(port(false).open({ tripId: 21 })).rejects.toThrow('Manual transport');
  await expect(port().open({ tripId: 21, importing: true })).rejects.toThrow('Manual transport');
  await expect(port().open({ tripId: 21, automated: true })).rejects.toThrow('Manual transport');
  expect(read).not.toHaveBeenCalled();
});
it('seeds a normalized editor from matching complete reads and returns only the refreshed native booking', async () => {
  const s = await port().open({ tripId: 21, reservationId: 42 });
  expect(transportFormDocument(s.initial, s.days)).toEqual(doc());
  const result = await s.save(s.initial, '', false);
  expect(result.id).toBe(42);
  expect(save).toHaveBeenCalledWith(doc());
  expect(bookings.openTransportConversion).not.toHaveBeenCalled();
});
it('creates a stable empty undated draft and uses the complete create port', async () => {
  const s = await port().open({ tripId: 21 });
  expect(s.initial.schedule.legs[0].departure.date.kind).toBe('unspecified');
  s.initial.header.title = 'New';
  s.initial.route.endpoints[0].name = 'From';
  s.initial.route.endpoints[1].name = 'To';
  await s.save(s.initial, '', false);
  expect(bookings.openTransportDocument).toHaveBeenCalledWith({ tripId: scope.trip_id });
});
it.each(['revision', 'scope', 'day'])('refuses mixed %s snapshots before opening a writer', async (kind) => {
  if (kind === 'revision') revision = 4;
  if (kind === 'scope') packet = { ...packet, user_id: crypto.randomUUID() };
  if (kind === 'day')
    packet = { ...packet, days: [{ id: crypto.randomUUID(), day_index: 1, civil_day: null } as never] };
  await expect(port().open({ tripId: 21 })).rejects.toThrow('choices loaded');
  expect(bookings.openTransportDocument).not.toHaveBeenCalled();
});
it('closes a writer if its observed context changed while opening', async () => {
  vi.mocked(bookings.openTransportDocument).mockResolvedValue({
    context: { ...context(false), observation: { trip_revision: 4, state_sha256: null } },
    save,
    close,
  } as never);
  await expect(port().open({ tripId: 21 })).rejects.toThrow('form opened');
  expect(close).toHaveBeenCalled();
});
it('never falls back to conversion after a denied normalized editor', async () => {
  vi.mocked(bookings.openTransportDocument).mockRejectedValue(new Error('Denied'));
  await expect(port().open({ tripId: 21, reservationId: 42 })).rejects.toThrow('Denied');
  expect(bookings.openTransportConversion).not.toHaveBeenCalled();
});
it('retains an exact desired document across a failed save and refuses changed retries', async () => {
  const s = await port().open({ tripId: 21, reservationId: 42 });
  save.mockRejectedValueOnce(new Error('Lost reply'));
  await expect(s.save(s.initial, '', false)).rejects.toThrow('Lost reply');
  const changed = structuredClone(s.initial);
  changed.header.title = 'Different';
  await expect(s.save(changed, '', false)).rejects.toThrow('original transport save');
  expect(save).toHaveBeenCalledTimes(1);
  await s.save(s.initial, '', false);
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
});
it('requires a reviewed explanation for conversion and preserves every header/route fact', async () => {
  boundary.read.mockImplementation(async () => ({
    packet,
    reservations: [buildReservation({ id: 42 })],
    fence: async () => {},
  }));
  const s = await port().open({ tripId: 21, reservationId: 42 });
  expect(s.conversion).not.toBeNull();
  await expect(s.save(s.initial, '', false)).rejects.toThrow('explain');
  const changed = structuredClone(s.initial);
  changed.header.title = 'Rewritten';
  await expect(s.save(changed, 'Reason', true)).rejects.toThrow('Convert the original');
  await s.save(s.initial, 'Clocks intentionally undecided', true);
  expect(save).toHaveBeenCalledWith(doc(), 'Clocks intentionally undecided');
});
it.each(['source', 'actor', 'layer', 'lease', 'trip', 'reset', 'close'])(
  'retires %s changes before another save can execute',
  async (kind) => {
    const p = port(),
      s = await p.open({ tripId: 21, reservationId: 42 });
    if (kind === 'source') source += '/changed';
    if (kind === 'actor') actor = { ...actor, userId: crypto.randomUUID() };
    if (kind === 'layer') layer = 'myDraft';
    if (kind === 'lease')
      boundary.lease.mockImplementation(() => {
        throw new Error('Session ended');
      });
    if (kind === 'trip') useTripStore.setState({ trip: buildTrip({ id: 22 }) });
    if (kind === 'reset') p.reset();
    if (kind === 'close') s.close();
    await expect(s.save(s.initial, '', false)).rejects.toThrow();
    expect(save).not.toHaveBeenCalled();
  }
);
it('recovery refresh invalidates and hydrates the complete planner before returning', async () => {
  const s = await port().open({ tripId: 21 });
  await s.refresh();
  expect(repo.invalidate).toHaveBeenCalledWith(scope.trip_id);
  expect(refresh).toHaveBeenCalledWith(scope.trip_id);
});
it('refuses success if a lower writer cannot provide the refreshed booking', async () => {
  const s = await port().open({ tripId: 21, reservationId: 42 });
  save.mockResolvedValue(undefined);
  await expect(s.save(s.initial, '', false)).rejects.toThrow('complete planner refresh');
});

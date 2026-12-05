import { extractBookingFiles } from '@family/backend/booking-import';
import api from '../../src/api/client';
import { offlineDb } from '../../src/db/offlineDb';
import { familyImportPreview } from '../../src/integrations/family/bookingImportPreview';
import { openFamilyImportStore } from '../../src/integrations/family/bookingImportRetention';
import { importSourceFields } from '../../src/integrations/family/bookingImportSourceReview';
import { nativeLifecyclePlannerView } from '../../src/integrations/family/bookingLifecycleReadContract';
import { bookingUnitOriginal } from '../../src/integrations/family/bookingUnitDispatch';
import { createBookingUnitHandler } from '../../src/integrations/family/bookingUnitHandler';
import type { ImportNativeContext } from '../../src/integrations/family/importNativeDraftContract';
import { createImportNativeEditorPort } from '../../src/integrations/family/importNativeEditorPort';
import { createImportSourceReviewPort } from '../../src/integrations/family/importSourceReviewPort';
import { NOT_HANDLED } from '../../src/integrations/family/listHandler';
import {
  ordinaryBookingTimingArithmetic,
  type OrdinaryBookingTiming,
} from '../../src/integrations/family/ordinaryBookingTimingContract';
import { createFamilyPlannerCohort } from '../../src/integrations/family/plannerCohort';
import { createFamilyAxiosAdapter } from '../../src/integrations/family/transport';
import { handleFamilyTransportDocument } from '../../src/integrations/family/transportDocumentHandler';
import { transportDocumentIntent } from '../../src/integrations/family/transportDocumentOperations';
import { useTripStore } from '../../src/store/tripStore';
import { installFamilyCommandRetention } from '../../src/sync/retainedCommand';
import type { familyImportFixture } from './familyImport';
import { importOwner, importTrip } from './familyImportIdentity';
import { canonicalPackingList } from './familyPacking';
import { canonicalTaskScope } from './familyTasks';
import { transportRow } from './familyTransportDocuments';
import captured from './fixtures/bookingLifecycleApi.json';
import hotelWire from './fixtures/hotelBookingForms.json';
import transportWire from './fixtures/transportWorkspaces.json';

type Kind = ImportNativeContext['kind'];
const initial = captured.examples.complete_trashed;
/** Real repository, source-owned IndexedDB, native writers, full v8 reader and cohort publisher. Only RPC/Auth are fixtures. */
export async function createImportNativeEditorSimulation(
  base: Awaited<ReturnType<typeof familyImportFixture>>,
  options: { transportProposals?: boolean } = {}
) {
  const repo = base.repo,
    sid: string = crypto.randomUUID(),
    old = api.defaults.adapter;
  const s = {
    kind: 'ordinary' as Kind,
    sid,
    source: importOwner.source,
    direct: true,
    contextRoster: [importOwner.person_id],
    failRead: false,
    skipRefresh: false,
    refreshErrors: [] as unknown[],
    loseSave: false,
    failOutcome: false,
    closed: false,
    beforeReply: async (_name: string) => {},
    calls: [] as string[],
  };
  const scope = () => ({
    version: 1 as const,
    layer: 'published' as const,
    trip_id: importTrip,
    user_id: importOwner.user_id,
    family_id: importOwner.family_id,
    person_id: importOwner.person_id,
    session_id: s.sid,
  });
  const replaced = JSON.parse(
    JSON.stringify(initial)
      .split(initial.scope.trip_id)
      .join(importTrip)
      .split(initial.scope.family_id)
      .join(importOwner.family_id)
      .split(initial.scope.person_id)
      .join(importOwner.person_id)
      .split(initial.scope.user_id)
      .join(importOwner.user_id)
  );
  const packet = nativeLifecyclePlannerView.parse({
      ...replaced,
      format: 'family.complete-planner-view.v8',
      native_controls: true,
    }),
    v = packet.complete;
  packet.scope = scope();
  v.scope = scope();
  v.planner.scope = {
    layer: 'published',
    trip_id: importTrip,
    user_id: importOwner.user_id,
    family_id: importOwner.family_id,
    person_id: importOwner.person_id,
  };
  v.lodgings.scope = scope();
  Object.assign(v.planner.state, {
    locations: [],
    visits: [],
    notes: [],
    days: [1, 2, 3].map((n) => ({
      id: `e1200000-0000-4000-8000-${String(n).padStart(12, '0')}`,
      trip_id: importTrip,
      day_index: n,
      civil_day: null,
      title: null,
      revision: 1,
      updated_at: '2026-12-04T00:00:00Z',
    })),
  });
  Object.assign(v.transport, { documents: [], conversions: [], copy_origins: [] });
  v.transport.booking_view.bookings = [];
  v.transport.booking_view.days = v.planner.state.days.map(({ id, day_index, civil_day, title, revision }) => ({
    id,
    day_index,
    civil_day,
    title,
    revision,
  }));
  Object.assign(v, {
    booking_allocations: [],
    booking_venues: [],
    booking_timings: [],
    booking_conversion_provenance: [],
    booking_conversion_provenance_count: 0,
    stay_links: [],
    booking_references: { locations: [], visits: [] },
    booking_roster: [{ person_id: importOwner.person_id, display_name: 'Trip owner', active: true, is_guest: false }],
  });
  v.lodgings.stays = [];
  packet.lifecycle = [];
  const ids = (await repo.views()).ids,
    native = ids.register('trip', importTrip),
    originals = new Map<
      string,
      ReturnType<typeof bookingUnitOriginal.parse> | ReturnType<typeof transportDocumentIntent.parse>
    >(),
    statuses = new Map<string, string>();
  const sync = () => {
    const revision = v.revision;
    packet.scope = scope();
    v.scope = scope();
    v.lodgings.scope = scope();
    packet.revision =
      v.lodgings.revision =
      v.planner.state.trip_revision =
      v.transport.booking_view.trip_revision =
        revision;
  };
  sync();
  const context = (reservation: string) => {
    if (s.kind === 'transport_proposal')
      return {
        ...structuredClone(transportWire.create.context),
        scope: scope(),
        reservation_id: reservation,
        observation: { ...transportWire.create.context.observation, trip_revision: v.revision },
        roster: [...s.contextRoster],
        days: v.planner.state.days.map(({ id, day_index, civil_day, trip_id }) => ({
          id,
          day_index,
          civil_day,
          trip_id,
        })),
        admission: { direct: s.direct, propose: true },
      };
    if (s.kind === 'transport')
      return {
        format: 'family.transport-document-context.v1',
        scope: scope(),
        mode: 'create',
        reservation_id: null,
        state: null,
        native_controls: false,
        observation: { trip_revision: v.revision, state_sha256: null },
        admission: { save: true },
      };
    const common = {
      scope: scope(),
      reservation_id: reservation,
      action: 'create',
      state: null,
      native_controls: true,
      roster: [...s.contextRoster],
      days: v.planner.state.days.map(({ id, day_index, civil_day, trip_id }) => ({
        id,
        day_index,
        civil_day,
        trip_id,
      })),
      references: structuredClone(v.booking_references),
      admission: { direct: s.direct, propose: true },
    };
    if (s.kind === 'hotel')
      return {
        ...structuredClone(hotelWire.new_context),
        ...common,
        hotel_venue: null,
        linked_stay: null,
        stays: structuredClone(v.lodgings.stays),
        location_impacts: [],
        stay_admission: { direct: s.direct, propose: true },
        location_admission: { direct: s.direct, propose: true },
        observation: { ...hotelWire.new_context.observation, trip_revision: v.revision },
      };
    return {
      ...common,
      format: 'family.booking-unit-context.v3',
      observation: {
        trip_revision: v.revision,
        state_sha256: 'a'.repeat(64),
        roster_sha256: 'b'.repeat(64),
        references_sha256: 'c'.repeat(64),
        days_sha256: 'd'.repeat(64),
      },
    };
  };
  const stamp = '2026-12-04T00:00:00Z';
  function apply(p: ReturnType<typeof bookingUnitOriginal.parse> | ReturnType<typeof transportDocumentIntent.parse>) {
    const c = p.command,
      bid = 'document' in c ? c.document.reservation_id : c.reservation_id;
    const template = structuredClone(initial.complete.transport.booking_view.bookings[0]);
    let row = template;
    if ('document' in c) {
      row = {
        ...transportRow(c.document, importTrip),
        record: {
          ...transportRow(c.document, importTrip).record,
          updated_at: stamp,
          conversion_original_sha256: null,
          copy_origin_retained: false,
          booking_conversion_history_count: 0,
          booking_conversion_copy_retained: false,
        },
      } as typeof template;
    } else {
      const b = c.booking as {
        title: string;
        type: string;
        status: string;
        confirmation_code: string | null;
        notes: string | null;
        url: string | null;
        dates: { start_date: string | null; end_date: string | null };
        timing?: { intent: OrdinaryBookingTiming };
        venue: { location_id: string | null; address_text: string | null };
        visit_id?: string | null;
      };
      row.record = {
        ...template.record,
        id: bid,
        trip_id: importTrip,
        type: b.type,
        title: b.title,
        status: b.status,
        confirmation_code: b.confirmation_code,
        notes: b.notes,
        url: b.url,
        created_at: stamp,
        updated_at: stamp,
      } as typeof row.record;
      row.dates = { ...template.dates, trip_id: importTrip, reservation_id: bid, ...b.dates };
      row.endpoints = [];
      row.legs = [];
      if (b.timing) {
        const derived = ordinaryBookingTimingArithmetic(b.timing.intent);
        Object.assign(row.record, { timing_kind: derived.timing_kind, time_zone: derived.time_zone });
        v.booking_timings.push({
          reservation_id: bid,
          legacy_original_retained: false,
          timing: {
            format: 'family.ordinary-booking-timing-state.v1',
            trip_id: importTrip,
            reservation_id: bid,
            revision: 1,
            intent: b.timing.intent,
            derived,
          },
        });
      } else v.booking_timings.push({ reservation_id: bid, timing: null, legacy_original_retained: false });
      v.booking_venues.push({ reservation_id: bid, venue: b.venue });
      v.booking_allocations.push({ reservation_id: bid, person_ids: 'travelers' in c ? c.travelers : [] });
    }
    if ('document' in c) {
      v.transport.documents.push({
        format: 'family.transport-document-state.v1',
        trip_id: importTrip,
        trip_revision: v.revision + 1,
        schedule_revision: 1,
        document: c.document,
      });
      v.booking_timings.push({ reservation_id: bid, timing: null, legacy_original_retained: false });
      v.booking_venues.push({ reservation_id: bid, venue: { location_id: null, address_text: null } });
      v.booking_allocations.push({ reservation_id: bid, person_ids: 'travelers' in c ? c.travelers : [] });
    }
    v.transport.booking_view.bookings.push(row as never);
    v.booking_conversion_provenance.push({ reservation_id: bid, state: 'active', events: [], copy_origin: null });
    v.booking_conversion_provenance.sort((a, b) => a.reservation_id.localeCompare(b.reservation_id));
    v.booking_conversion_provenance_count++;
    packet.lifecycle.push({
      format: 'family.booking-lifecycle-state.v1',
      trip_id: importTrip,
      reservation_id: bid,
      revision: 0,
      trashed_at: null,
      trashed_by_person_id: null,
    });
    packet.lifecycle.sort((a, b) => a.reservation_id.localeCompare(b.reservation_id));
    v.revision++;
    sync();
    for (const d of v.transport.documents) d.trip_revision = v.revision;
  }
  const reservation = (
    p: ReturnType<typeof bookingUnitOriginal.parse> | ReturnType<typeof transportDocumentIntent.parse>
  ) => ('document' in p.command ? p.command.document.reservation_id : p.command.reservation_id);
  const ack = (p: ReturnType<typeof bookingUnitOriginal.parse> | ReturnType<typeof transportDocumentIntent.parse>) =>
    p.format === 'family.transport-document-intent.v1'
      ? {
          format: 'family.transport-document-receipt.v1',
          state: 'published',
          operation_id: p.command.operation_id,
          trip_id: importTrip,
          reservation_id: reservation(p),
          mode: 'create',
          changed: true,
          read_current_required: true,
        }
      : {
          format: 'family.booking-unit-receipt.v1',
          operation_id: p.command.operation_id,
          trip_id: importTrip,
          reservation_id: reservation(p),
          action: 'create',
          status: statuses.get(p.command.operation_id),
          changed: statuses.get(p.command.operation_id) === 'committed',
          read_current_required: true,
        };
  const rpc = async (name: string, args: Record<string, unknown>) => {
    s.calls.push(name);
    let data: unknown;
    if (name === 'get_family_complete_planner_view_v8') {
      if (s.failRead) throw Error('Complete read unavailable');
      sync();
      data = structuredClone(packet);
    } else if (name === 'get_family_transport_form_workspace_v1')
      data = {
        format: 'family.transport-form-workspace.v1',
        scope: scope(),
        revision: v.revision,
        native_controls: false,
        context: context(String(args.p_reservation_id)),
        days: v.planner.state.days.map(({ id, trip_id, day_index, civil_day, title }) => ({
          id,
          trip_id,
          day_index,
          civil_day,
          title,
        })),
        people: v.booking_roster.map((p) => ({ ...p, available: true, on_trip: true })),
      };
    else if (name === 'get_family_trip_tasks_v1')
      data = {
        version: 1,
        scope: canonicalTaskScope({
          trip_id: importTrip,
          family_id: importOwner.family_id,
          user_id: importOwner.user_id,
          person_id: importOwner.person_id,
        }),
        collection_revision: 1,
        tasks: [],
        trash_count: 0,
      };
    else if (name === 'get_family_trip_packing_v1')
      data = canonicalPackingList(
        {
          trip_id: importTrip,
          family_id: importOwner.family_id,
          user_id: importOwner.user_id,
          person_id: importOwner.person_id,
        },
        true
      );
    else if (name.startsWith('get_family_booking_unit_context') || name === 'get_family_transport_document_context_v1')
      data = context(String(args.p_reservation_id));
    else {
      const p = name.includes('transport_document')
        ? transportDocumentIntent.parse({
            format: 'family.transport-document-intent.v1',
            source_url: s.source,
            command: args.p_command,
          })
        : bookingUnitOriginal.parse({
            format:
              s.kind === 'transport_proposal'
                ? 'family.booking-unit-intent.v7'
                : s.kind === 'hotel'
                  ? 'family.booking-unit-intent.v5'
                  : 'family.booking-unit-intent.v3',
            source_url: s.source,
            command: args.p_command,
          });
      const id = p.command.operation_id;
      if (name.includes('outcome')) {
        if (s.failOutcome) throw Error('Outcome unavailable');
        if (args.p_cancel && (!statuses.has(id) || statuses.get(id) === 'proposed')) statuses.set(id, 'cancelled');
        const status = statuses.get(id) ?? 'unknown';
        data = {
          format:
            p.format === 'family.transport-document-intent.v1'
              ? 'family.transport-document-outcome.v1'
              : s.kind === 'transport_proposal'
                ? 'family.booking-unit-outcome.v7'
                : s.kind === 'hotel'
                  ? 'family.booking-unit-outcome.v5'
                  : 'family.booking-unit-outcome.v3',
          ...(p.format === 'family.transport-document-intent.v1' ? { mode: 'create' } : {}),
          operation_id: id,
          trip_id: importTrip,
          reservation_id: reservation(p),
          current_scope: scope(),
          status,
          acknowledgement: ['committed', 'proposed', 'rejected'].includes(status) ? ack(p) : null,
        };
      } else if (name.startsWith('save_family_')) {
        if (!(await offlineDb.mutationQueue.get(id))) throw Error('Original was not retained before dispatch');
        if (!originals.has(id)) {
          originals.set(id, p);
          const status = 'publication' in p.command && p.command.publication === 'propose' ? 'proposed' : 'committed';
          statuses.set(id, status);
          if (status === 'committed') apply(p);
        }
        if (s.loseSave) {
          s.loseSave = false;
          throw Error('Committed reply lost');
        }
        data = ack(p);
      } else throw Error('Unexpected import editor RPC ' + name);
    }
    await s.beforeReply(name);
    return { data, error: null };
  };
  repo.tripHeader = async () => ({
    id: importTrip,
    family_id: importOwner.family_id,
    title: 'Import editor Trip',
    start_date: null,
    end_date: null,
    description: null,
    cover_image: null,
    is_archived: 0,
    currency: 'EUR',
    reminder_days: 0,
    status: 'planned',
  });
  repo.categories = async () => ({ categories: [] });
  installFamilyCommandRetention();
  const bookingHandler = createBookingUnitHandler(repo, {
    source: () => s.source,
    auth: async () => ({ user_id: importOwner.user_id, session_id: s.sid }),
    rpc: async (name, args) => (await rpc(name, args)).data,
  });
  const cohort = createFamilyPlannerCohort(repo, {
    completePlanner: true,
    bookingAllocations: true,
    bookingUnits: true,
    bookingReview: true,
    ordinaryBookings: true,
    timedBookingRead: true,
    timedBookings: true,
    hotelBookingRead: true,
    hotelBookings: true,
    bookingConversions: true,
    bookingLifecycle: true,
    bookingLifecycleControls: true,
    nativeBookingControls: true,
    nativeLifecycle: true,
    transportForms: true,
    source: () => s.source,
    reportError: (error) => s.refreshErrors.push(error),
    application: async (r) => {
      for (const handler of [
        bookingHandler,
        (r: Parameters<typeof bookingHandler>[0]) => handleFamilyTransportDocument(repo, r),
      ]) {
        const value = await handler(r);
        if (value !== NOT_HANDLED) return value;
      }
      if (r.pathname.endsWith('/budget')) return { items: [] };
      if (r.pathname.endsWith('/files')) return { files: [] };
      if (r.pathname.endsWith('/members')) return { members: [] };
      if (r.pathname === '/tags') return { tags: [] };
      throw Error('Unexpected import fixture read ' + r.pathname);
    },
  });
  const auth = async () => ({ user_id: importOwner.user_id, session_id: s.sid });
  const editor = createImportNativeEditorPort(repo, {
      qualified: true,
      transportProposals: options.transportProposals,
      requireNativeControls: false,
      source: () => s.source,
      disposed: () => s.closed,
      auth,
      refresh: async (trip) => {
        try {
          if (!s.skipRefresh) await cohort.refreshPlanner(trip);
        } catch (e) {
          s.refreshErrors.push(e);
          throw e;
        }
      },
    }),
    source = createImportSourceReviewPort(repo, { qualified: true, source: () => s.source, disposed: () => s.closed });
  const boot = async () => {
    api.defaults.adapter = createFamilyAxiosAdapter(cohort.handle);
    await cohort.loadTrip(native);
  };
  const review = async (kind: Kind = 'ordinary') => {
    s.kind = kind;
    const type =
      kind === 'hotel'
        ? 'LodgingReservation'
        : kind === 'transport' || kind === 'transport_proposal'
          ? 'FlightReservation'
          : 'EventReservation';
    const node = {
      '@type': type,
      reservationNumber: 'BOOK123',
      reservationFor: {
        '@type': kind === 'transport' || kind === 'transport_proposal' ? 'Flight' : 'Event',
        name: 'Imported source booking',
        ...(kind === 'transport' || kind === 'transport_proposal'
          ? {
              departureAirport: { name: 'Departure', iataCode: 'AAA' },
              arrivalAirport: { name: 'Arrival', iataCode: 'BBB' },
            }
          : {}),
      },
    };
    const files = [
        new File([`<script type="application/ld+json">${JSON.stringify(node)}</script>`], 'booking.html', {
          type: 'text/html',
        }),
      ],
      store = await openFamilyImportStore(repo, importTrip),
      jobId = `family-local-${crypto.randomUUID()}`;
    await store.create(jobId, files);
    const parsed = await extractBookingFiles(files),
      saved = await store.complete(jobId, { items: parsed.items.map(familyImportPreview), warnings: [] }),
      item = saved.items[0];
    await store.reviewSource(
      jobId,
      item.id,
      0,
      importSourceFields(item.original).map((f) => ({ path: f.path, decision: 'use', note: '' })),
      { attachDocumentIds: [], createExpense: false, createStay: false }
    );
    return { store, ref: { jobId, itemId: item.id, revision: 1 } };
  };
  return {
    base,
    repo,
    s,
    packet,
    cohort,
    editor,
    source,
    rpc,
    auth,
    scope,
    context,
    boot,
    review,
    native,
    originals,
    statuses,
    close: async () => {
      editor.reset();
      cohort.dispose();
      api.defaults.adapter = old;
      await base.close();
      useTripStore.setState({ trip: null, days: [], places: [], reservations: [] });
    },
  };
}
export type ImportNativeEditorSimulation = Awaited<ReturnType<typeof createImportNativeEditorSimulation>>;

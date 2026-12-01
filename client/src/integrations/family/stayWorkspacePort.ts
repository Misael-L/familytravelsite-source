import type { QueuedMutation } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
import { createCompletePlannerReader } from './completePlannerRead';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { createPlannerBookingReader } from './plannerBookings';
import type { createPlannerViewReader } from './plannerView';
import type { FamilyFrontendRepository } from './repository';
import { stayManagementView } from './stayChangeContract';
import { isStayReview, stayOriginalIdentity, stayProtocolFailure } from './stayManagementProtocol';
import { parseStayManagementRow } from './stayManagementQueue';
import { createStayWebsiteSession } from './stayWebsiteSession';
import { clearStayWorkspaceNavigation } from './stayWorkspaceNavigation';

export type StayWorkspaceView = ReturnType<typeof stayManagementView.parse>;
export type StayWorkspaceRow = StayWorkspaceView['stays'][number];
type Lifetime = { qualified?: boolean; completePlanner?: boolean; source?: () => string; disposed?: () => boolean };
type Reader = ReturnType<typeof createPlannerViewReader>;
export type StayWorkspaceChoices = {
  revision: number;
  locations: { id: string; name: string; source: { kind: string; id: string | null }; time_zone: string | null }[];
  days: { id: string; day_index: number; civil_day: string | null; title: string | null }[];
  hotels: { id: string; title: string; hotel_id: string | null; linked_stay_id: string | null }[];
};
export type StayWorkspaceData = {
  view: StayWorkspaceView;
  choices: StayWorkspaceChoices | null;
  retained: QueuedMutation[];
  problem: string;
};
export type StayWorkspacePort = ReturnType<typeof createStayWorkspacePort>;
export type StayWorkspaceSession = Awaited<ReturnType<StayWorkspacePort['open']>>;
const message = (e: unknown) =>
  e instanceof Error ? e.message : 'Lodgings could not be loaded. Reload and try again.';

function checkChoices(
  view: StayWorkspaceView,
  planner: Pick<Awaited<ReturnType<Reader['read']>>, 'state'>,
  bookings: Pick<Awaited<ReturnType<ReturnType<typeof createPlannerBookingReader>['read']>>, 'packet'>
): StayWorkspaceChoices {
  const p = planner.state,
    b = bookings.packet,
    s = view.scope;
  if (
    p.trip_id !== s.trip_id ||
    p.family_id !== s.family_id ||
    p.trip_revision !== view.revision ||
    b.trip_id !== s.trip_id ||
    b.family_id !== s.family_id ||
    b.user_id !== s.user_id ||
    b.person_id !== s.person_id ||
    b.trip_revision !== view.revision
  )
    stayProtocolFailure('The Trip changed while lodging choices loaded. Reload before editing.');
  const links = new Map(
    view.stays.flatMap((row) => (row.booking ? [[row.booking.record.id, row.calendar.stay_id] as const] : []))
  );
  const observedDay = (day: { id: string; day_index: number; civil_day?: string | null }) => ({
    id: day.id,
    day_index: day.day_index,
    civil_day: day.civil_day,
  });
  if (stayOriginalIdentity(p.days.map(observedDay)) !== stayOriginalIdentity(b.days.map(observedDay)))
    stayProtocolFailure('The Trip calendar changed while lodging choices loaded. Reload before editing.');
  return {
    revision: view.revision,
    locations: p.locations
      .filter((l) => !l.deleted_at && !l.source_archived && ['manual', 'hotel'].includes(l.source.kind))
      .map((l) => ({
        id: l.id,
        name: l.name,
        source: { ...l.source, id: l.source.id ?? null },
        time_zone: l.time_zone,
      })),
    days: p.days.map((d) => ({ id: d.id, day_index: d.day_index, civil_day: d.civil_day, title: d.title })),
    hotels: b.bookings
      .filter((row) => row.record.type === 'hotel')
      .map(({ record: r }) => ({
        id: r.id,
        title: r.title,
        hotel_id: r.hotel_id,
        linked_stay_id: links.get(r.id) ?? null,
      })),
  };
}
function selectedRevision(expected: number, observed: number) {
  if (expected !== observed)
    stayProtocolFailure('The lodging or Trip changed while this form was open. Reload before editing.');
}
/** Shared website controls only. Normal startup opts in after complete rollout qualification. */
export function createStayWorkspacePort(
  repo: FamilyFrontendRepository,
  reader: Reader,
  refreshPlanner: (trip: string) => Promise<void>,
  lifetime: Lifetime = {}
) {
  let generation = 0;
  const sessions = new Set<() => void>();
  const port = {
    reset: (): void => {
      generation++;
      clearStayWorkspaceNavigation(port);
      for (const close of sessions) close();
      sessions.clear();
    },
    open: (tripId: number | string) => {
      const epoch = generation;
      return openStayWorkspace({ repo, reader, refreshPlanner, lifetime }, tripId, {
        current: () => epoch === generation,
        add: (close) => {
          sessions.add(close);
        },
        remove: (close) => {
          sessions.delete(close);
        },
      });
    },
  };
  return port;
}
type Registration = { current: () => boolean; add: (close: () => void) => void; remove: (close: () => void) => void };
async function openStayWorkspace(
  dependencies: {
    repo: FamilyFrontendRepository;
    reader: Reader;
    refreshPlanner: (trip: string) => Promise<void>;
    lifetime: Lifetime;
  },
  tripId: number | string,
  registration: Registration
) {
  const { repo, reader, refreshPlanner, lifetime } = dependencies;
  const source = lifetime.source ?? getSupabaseUrl,
    origin = source(),
    openingTrip = useTripStore.getState().trip?.id,
    lease = captureReadSession(),
    initial = repo.captureContext(undefined, { revision: false });
  let closed = false;
  const current = () => {
    try {
      lease.assertCurrent();
      initial.assertCurrent();
      return (
        !closed &&
        registration.current() &&
        lifetime.disposed?.() !== true &&
        source() === origin &&
        openingTrip !== undefined &&
        useTripStore.getState().trip?.id === openingTrip
      );
    } catch {
      return false;
    }
  };
  const manager = await createStayWebsiteSession(repo, tripId, {
    qualified: lifetime.qualified,
    source,
    disposed: () => !current(),
  });
  const close = () => {
    closed = true;
    manager.close();
    registration.remove(close);
  };
  registration.add(close);
  const check = () => {
    if (!current()) stayProtocolFailure('The original lodging view ended. Retained work is preserved.');
  };
  const bookings = createPlannerBookingReader(repo, () => !current(), source);
  const complete = lifetime.completePlanner ? createCompletePlannerReader(repo, () => !current(), source) : null;
  const read = async (): Promise<StayWorkspaceData> => {
    check();
    const view = await manager.view();
    check();
    const retained = await manager.retained();
    check();
    try {
      const combined = complete?.read(view.scope.trip_id);
      const [planner, hotels] = await Promise.all([
        combined?.then((value) => value.planner) ?? reader.read(view.scope.trip_id, 'published'),
        combined?.then((value) => value.booking) ?? bookings.read(view.scope.trip_id),
      ]);
      check();
      await hotels.fence();
      check();
      return { view, choices: checkChoices(view, planner, hotels), retained, problem: '' };
    } catch (e) {
      check();
      return { view, choices: null, retained, problem: message(e) };
    }
  };
  const refresh = async () => {
    check();
    const before = await manager.view();
    check();
    repo.invalidate(before.scope.trip_id);
    await refreshPlanner(before.scope.trip_id);
    check();
    const data = await read();
    check();
    if (!data.choices)
      stayProtocolFailure('The original decision is retained. Reload the current planner before continuing.');
    return data;
  };
  return { close, current, read, refresh, ...workspaceCommands(manager, check, read, refresh) };
}
type Manager = Awaited<ReturnType<typeof createStayWebsiteSession>>;
type DataReader = () => Promise<StayWorkspaceData>;
function workspaceCommands(manager: Manager, check: () => void, read: DataReader, refresh: DataReader) {
  const wrap = <T>(
    form: { close: () => void; submit: (value: T) => Promise<{ status: string }> },
    admission = { direct: true, propose: true }
  ) => ({
    close: form.close,
    admission,
    submit: async (value: T) => {
      check();
      const result = await form.submit(value);
      check();
      return { status: result.status, data: await refresh() };
    },
  });
  return {
    page: async (data: StayWorkspaceData) => {
      check();
      const cursor = data.view.trash.next_cursor;
      if (!cursor) stayProtocolFailure('There are no more retained lodgings in this snapshot.');
      const next = await manager.view({ after: cursor, limit: 25 });
      check();
      selectedRevision(data.view.revision, next.revision);
      const items = [...data.view.trash.items, ...next.trash.items];
      if (new Set(items.map((item) => item.state.calendar.stay_id)).size !== items.length)
        stayProtocolFailure('The lodging Trash snapshot changed. Reload before continuing.');
      return { ...data, view: { ...next, trash: { ...next.trash, items } } };
    },
    create: async (revision: number, location: string, withBooking: boolean) => {
      check();
      const form = await manager.openCreate(location, withBooking);
      check();
      try {
        selectedRevision(revision, form.context.observation.trip_revision);
        return wrap(form, form.context.admission);
      } catch (e) {
        form.close();
        throw e;
      }
    },
    change: async (row: StayWorkspaceRow, selection: unknown) => {
      check();
      const form = await manager.openChange(row.calendar.stay_id, selection);
      check();
      try {
        if (stayOriginalIdentity(form.context.state) !== stayOriginalIdentity(row))
          stayProtocolFailure('The lodging changed while this form was open. Reload before editing.');
        return wrap(form, form.context.admission);
      } catch (e) {
        form.close();
        throw e;
      }
    },
    review: async (kind: 'review_creation' | 'review_change', proposal: { id: string; command_sha256: string }) => {
      check();
      const form = await manager.openReview(kind, proposal.id);
      check();
      if (form.proposal.command_sha256 !== proposal.command_sha256) {
        form.close();
        stayProtocolFailure('The original Family proposal changed. Reload its review.');
      }
      return wrap(form);
    },
    recover: async (row: QueuedMutation, action: 'check' | 'retry' | 'cancel') => {
      check();
      const task = await manager.recover(row);
      check();
      const result = await task[action]();
      check();
      return {
        status:
          result.status === 'cancelled' && isStayReview(parseStayManagementRow(row))
            ? 'review_cancelled'
            : result.status,
        data: result.status === 'unknown' ? await read() : await refresh(),
      };
    },
  };
}

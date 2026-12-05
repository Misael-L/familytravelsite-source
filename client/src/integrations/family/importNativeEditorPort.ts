import type { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { FamilyImportItemRow } from '../../db/familyImportRows';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureReadSession } from '../../sync/readSession';
import { openRetainedImportBookingSave } from './bookingImportNativeSave';
import { openFamilyImportStore, type RetainedFamilyImport } from './bookingImportRetention';
import { importReviewedBooking, type BookingImportSaveReference } from './bookingImportSaveBinding';
import { openRetainedImportTransportSave } from './bookingImportTransportSave';
import { hotelBookingHeaderData } from './hotelBookingDraft';
import {
  checkedNativeImportConfirmation,
  makeNativeImportConfirmation,
  type NativeImportChoices,
  type NativeImportConfirmation,
} from './importNativeConfirmation';
import {
  checkedNativeDraft,
  type ImportNativeContext,
  type ImportNativeDraft,
  type ImportNativePayload,
} from './importNativeDraftContract';
import { changedHotelDraftDays } from './importNativeDraftReferences';
import { assertImportNativeRefresh, createImportNativeReader, importNativeObservedContext } from './importNativeRead';
import { openNativeImportRecovery } from './importNativeRecovery';
import { createNativeImportWriter } from './importNativeSaveBinding';
import { importItemContinued } from './importReviewLineage';
import { openObservedBookingUnit } from './observedBookingUnit';
import { openObservedHotelBookingUnit } from './observedHotelBookingUnit';
import { openObservedTransportDocument } from './observedTransportDocument';
import { openObservedTransportProposal } from './observedTransportProposal';
import type { FamilyFrontendRepository } from './repository';
import { manualTransportTypes } from './transportDocumentContract';
import { transportFormDocument, type TransportFormDraft } from './transportFormDraft';
import { createTransportNativeCatalog } from './transportNativeCatalog';

type Lifetime = {
  qualified?: boolean;
  transportProposals?: boolean;
  requireNativeControls?: boolean;
  source: () => string;
  disposed: () => boolean;
  refresh: (trip: string) => Promise<void>;
  auth?: typeof stayAuthIdentity;
};
type Request = { tripId: string | number; reference: BookingImportSaveReference };
const ended = () => new Error('This import editor session ended. Reopen the current Trip; your original work is kept.');
type Registration = { current: () => boolean; add: (close: () => void) => void; remove: (close: () => void) => void };
/** Private candidate composition. No app entry or import feature flag is installed here. */
export function createImportNativeEditorPort(repo: FamilyFrontendRepository, lifetime: Lifetime) {
  let generation = 0;
  const sessions = new Set<() => void>();
  return {
    reset: () => {
      generation++;
      for (const close of sessions) close();
      sessions.clear();
    },
    open: (request: Request) => {
      const epoch = generation;
      return openImportEditor(repo, lifetime, request, {
        current: () => generation === epoch,
        add: (close) => {
          sessions.add(close);
        },
        remove: (close) => {
          sessions.delete(close);
        },
      });
    },
  };
}
async function captureImportEditor(
  repo: FamilyFrontendRepository,
  lifetime: Lifetime,
  request: Request,
  registration: Registration
) {
  if (lifetime.qualified !== true || !lifetime.refresh)
    throw new Error('The complete import editor is not available in this session.');
  const lease = captureReadSession(),
    origin = lifetime.source(),
    actor = await repo.session(),
    ids = (await repo.views()).ids,
    trip = await repo.tripUuid(request.tripId),
    ref = structuredClone(request.reference),
    store = await openFamilyImportStore(repo, trip),
    owner = repo.captureContext(trip, { revision: false });
  let closed = false,
    retire = () => {};
  const current = () => {
    try {
      lease.assertCurrent();
      owner.assertCurrent();
      store.assertCurrent();
      return (
        !closed &&
        registration.current() &&
        !lifetime.disposed() &&
        lifetime.source() === origin &&
        repo.knownViews()?.ids === ids &&
        repo.getLayer(trip) === 'published' &&
        useTripStore.getState().trip?.id === ids.register('trip', trip) &&
        !isEffectivelyOffline()
      );
    } catch {
      return false;
    }
  };
  const fence = async () => {
    if (!current()) throw ended();
    const now = await repo.session();
    if (!current() || now.userId !== actor.userId || now.familyId !== actor.familyId || now.personId !== actor.personId)
      throw ended();
  };
  const close = () => {
    closed = true;
    retire();
    registration.remove(close);
  };
  registration.add(close);
  const reader = createImportNativeReader(repo, () => !current(), lifetime.source);
  const refresh = async () => {
    await fence();
    await lifetime.refresh(trip);
    await fence();
    await assertImportNativeRefresh(await reader.read(trip));
    await fence();
  };
  return {
    repo,
    lifetime,
    trip,
    ref,
    store,
    ids,
    current,
    fence,
    close,
    reader,
    refresh,
    own: (form: { close: () => void }) => {
      retire = form.close;
    },
  };
}
type EditorOwner = Awaited<ReturnType<typeof captureImportEditor>>;
async function openImportEditor(
  repo: FamilyFrontendRepository,
  lifetime: Lifetime,
  request: Request,
  registration: Registration
) {
  const o = await captureImportEditor(repo, lifetime, request, registration);
  const { trip, ref, store, current, fence, close, refresh } = o;
  try {
    await fence();
    const snapshot = await store.read(ref.jobId),
      item = importReviewedBooking(snapshot, ref, true);
    await fence();
    const shared = { source: lifetime.source, disposed: () => !current(), auth: lifetime.auth, hydrate: refresh };
    if (item.save !== undefined) {
      const format = (item.save as { format?: string }).format;
      const recovery = ['family.import-native-save.v1', 'family.import-native-save.v2'].includes(format)
        ? await openNativeImportRecovery(repo, trip, ref, shared)
        : manualTransportTypes.includes(item.reviewed.type as (typeof manualTransportTypes)[number])
          ? await openRetainedImportTransportSave(repo, trip, ref, shared)
          : await openRetainedImportBookingSave(repo, trip, ref, shared);
      if (!('original' in recovery)) throw new Error('Use the original retained save.');
      o.own(recovery);
      await fence();
      return {
        kind: 'recovery' as const,
        current,
        close,
        original: recovery.original,
        recovery: recovery.recovery,
        mayStartAgain: !importItemContinued(snapshot.job, item.id),
        startAgain: async () => {
          await fence();
          const result = await recovery.recovery.check();
          await fence();
          if (result.status !== 'cancelled' && result.status !== 'rejected')
            throw new Error(
              'Check the original first. Only a confirmed cancelled or rejected save can start another attempt.'
            );
          const next = await store.continuation.afterOriginal(ref, result.status);
          await fence();
          return next.reference;
        },
      };
    }

    return openImportUnbound(o, snapshot, item);
  } catch (error) {
    close();
    throw error;
  }
}
async function openImportUnbound(o: EditorOwner, snapshot: RetainedFamilyImport, item: FamilyImportItemRow) {
  const { repo, lifetime, trip, ref, store, current, fence, close, reader, refresh } = o;
  try {
    let ticket: NativeImportConfirmation | undefined;
    const writer = createNativeImportWriter(repo, trip, ref, {
      confirmation: () => {
        if (!ticket) throw new Error('Confirm all kept details before saving.');
        return ticket;
      },
      calendar: async (raw) => importNativeObservedContext(await reader.read(trip), 'transport', raw),
    });
    const kind =
        item.nativeDraft !== undefined
          ? checkedNativeDraft(item, item.nativeDraft, trip).payload.kind
          : importKind(item.reviewed.type, lifetime.transportProposals === true),
      observed = await reader.read(trip);
    await fence();
    if (kind === 'transport_proposal' && !lifetime.transportProposals)
      throw new Error('The complete transport import editor is not available here. Its kept work remains available.');
    const form =
      kind === 'transport_proposal'
        ? await openObservedTransportProposal(
            repo,
            {
              tripId: trip,
              createReservationId: item.nativeDraft
                ? (
                    checkedNativeDraft(item, item.nativeDraft, trip).payload as Extract<
                      ImportNativePayload,
                      { kind: 'transport_proposal' }
                    >
                  ).document.reservation_id
                : undefined,
            },
            refresh,
            {
              qualified: true,
              source: lifetime.source,
              disposed: () => !current(),
              auth: lifetime.auth,
              workspace: true,
              requireNativeControls: lifetime.requireNativeControls,
              nativeImport: writer,
            }
          )
        : kind === 'transport'
          ? await openObservedTransportDocument(repo, { tripId: trip }, refresh, {
              qualified: true,
              source: lifetime.source,
              disposed: () => !current(),
              nativeImport: writer,
            })
          : await (kind === 'hotel' ? openObservedHotelBookingUnit : openObservedBookingUnit)(
              repo,
              { tripId: trip, original: null, kind, places: [], accommodations: [], withCheckInEnd: true },
              refresh,
              {
                qualified: true,
                ordinary: true,
                timed: true,
                requireNativeControls: true,
                source: lifetime.source,
                disposed: () => !current(),
                auth: lifetime.auth,
                nativeImport: writer,
              }
            );
    o.own(form);
    await fence();
    const raw = 'context' in form ? form.context : kind === 'hotel' ? form.unit?.hotel : form.unit?.timing,
      context = await importNativeObservedContext(observed, kind, raw),
      opening = await store.nativeDraft.open(ref, context);
    const kept = opening.draft;
    await fence();
    return {
      kind: 'editor' as const,
      current,
      close,
      context: structuredClone(context),
      initial: structuredClone(kept),
      contextMatches: opening.contextMatches,
      source: structuredClone(snapshot),
      itemId: item.id,
      people:
        'workspace' in form && form.workspace
          ? form.workspace.people.filter((p) => p.available && p.active && p.on_trip)
          : observed.view.format === 'family.complete-planner-view.v6'
            ? observed.view.booking_roster.filter((p) => p.active)
            : [],
      catalog: createTransportNativeCatalog(trip, fence),
      changedDays: changedHotelDraftDays(kept, context),
      ...nativeEditorActions(o, context, form, (value) => {
        ticket = value;
      }),
    };
  } catch (error) {
    close();
    throw error;
  }
}
function nativeEditorActions(
  o: EditorOwner,
  context: ImportNativeContext,
  form: Parameters<typeof saveNative>[0],
  setTicket: (ticket: NativeImportConfirmation | undefined) => void
) {
  const { fence, store, ref, trip, ids } = o;
  const keep = async (revision: number, payload: ImportNativePayload, revalidate?: readonly string[]) => {
    await fence();
    setTicket(undefined);
    const next = revalidate
      ? await store.nativeDraft.revalidate(ref, revision, payload, context, {
          confirmContext: true,
          acknowledgedDayChanges: revalidate,
        })
      : await store.nativeDraft.keep(ref, revision, payload, context);
    await fence();
    return structuredClone(next);
  };
  return {
    keep: (revision: number, payload: ImportNativePayload) => keep(revision, payload),
    revalidate: (revision: number, payload: ImportNativePayload, days: readonly string[]) =>
      keep(revision, payload, days),
    hasOriginal: async () => {
      await fence();
      const now = await store.read(ref.jobId);
      await fence();
      return importReviewedBooking(now, ref).save !== undefined;
    },
    save: async (revision: number, choices: NativeImportChoices) => {
      await fence();
      const snap = await store.read(ref.jobId),
        row = importReviewedBooking(snap, ref),
        draft = checkedNativeDraft(row, row.nativeDraft, trip);
      if (draft.revision !== revision)
        throw new Error('The kept details changed in another editor. Reopen them before saving.');
      const ticket = await makeNativeImportConfirmation(draft, choices);
      setTicket(ticket);
      await checkedNativeImportConfirmation(row, trip, ticket, context);
      await fence();
      return saveNative(form, context, draft, ids);
    },
  };
}
function importKind(type: string, transportProposals = false): ImportNativeContext['kind'] {
  if (type === 'hotel') return 'hotel';
  if (manualTransportTypes.includes(type as (typeof manualTransportTypes)[number]))
    return transportProposals ? 'transport_proposal' : 'transport';
  if (['restaurant', 'event', 'tour', 'parking', 'other'].includes(type)) return 'ordinary';
  throw new Error('This source item needs a supported native booking type.');
}
async function saveNative(
  form:
    | Awaited<ReturnType<typeof openObservedBookingUnit>>
    | Awaited<ReturnType<typeof openObservedTransportDocument>>
    | Awaited<ReturnType<typeof openObservedTransportProposal>>,
  context: ImportNativeContext,
  draft: ImportNativeDraft,
  ids: Awaited<ReturnType<FamilyFrontendRepository['views']>>['ids']
) {
  const p = draft.payload;
  if (p.kind === 'transport_proposal' && context.kind === 'transport_proposal' && 'validate' in form)
    return form.save({
      publication: p.publication,
      travelers: [...p.travelers].sort(),
      document: transportFormDocument(
        p.document as TransportFormDraft,
        context.context.days.map((d) => ({ ...d, civil_day: d.civil_day ?? null }))
      ),
    });
  if (p.kind === 'transport' && context.kind === 'transport' && 'context' in form && !('validate' in form)) {
    await form.save(
      transportFormDocument(
        p.document as TransportFormDraft,
        context.days.map((d) => ({ ...d, civil_day: d.civil_day ?? null }))
      )
    );
    return { status: 'committed' as const };
  }
  if (p.kind === 'transport' || p.kind === 'transport_proposal' || !('unit' in form) || !form.unit)
    throw new Error('Use the matching complete native editor.');
  const data =
    p.kind === 'hotel'
      ? { ...hotelBookingHeaderData(p.header), family_hotel: p.hotel }
      : {
          ...p.header,
          reservation_time: null,
          reservation_end_time: null,
          location: p.venue.address,
          place_id: p.venue.location_id ? ids.register('place', p.venue.location_id) : null,
          assignment_id: p.venue.visit_id ? ids.register('assignment', p.venue.visit_id) : null,
          accommodation_id: null,
          metadata: {},
          endpoints: [],
          needs_review: false,
          family_timing: p.timing,
        };
  return form.unit.save(
    data,
    [],
    p.travelers.map((id) => ids.register('person', id))
  );
}
export type ImportNativeEditorPort = ReturnType<typeof createImportNativeEditorPort>;
export type ImportNativeEditorSession = Awaited<ReturnType<ImportNativeEditorPort['open']>>;
export type ImportNativeEditingSession = Extract<ImportNativeEditorSession, { kind: 'editor' }>;

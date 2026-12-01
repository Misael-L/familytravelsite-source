import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { useTripStore } from '../../store/tripStore';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import { stayChangeContext, stayChangeIntent } from './stayChangeContract';
import { createStayCommandFence } from './stayCommandFence';
import { stayCreationContext, stayCreationIntent } from './stayCreationContract';
import {
  stayManagementOriginal,
  stayOriginalIdentity,
  stayProtocolFailure,
  type StayManagementOriginal,
} from './stayManagementProtocol';
import { parseStayManagementRow, retainStayManagement, stayManagementArchiveSnapshot } from './stayManagementQueue';
import { createStayManagementRecovery } from './stayManagementRecovery';
import { familyStayManagementRepo } from './stayManagementTransport';

type Lifetime = {
  qualified?: boolean;
  source?: () => string;
  disposed?: () => boolean;
  auth?: typeof stayAuthIdentity;
};
async function captureStayWebsiteSession(repo: FamilyFrontendRepository, tripId: number | string, lifetime: Lifetime) {
  if (lifetime.qualified !== true)
    stayProtocolFailure('Lodging management is not available in this planner session yet.');
  const base = captureWriteSession(),
    source = lifetime.source ?? getSupabaseUrl,
    origin = source(),
    initial = repo.captureContext(undefined, { revision: false });
  let closed = false;
  const checkInitial = () => {
    base.assertCurrent();
    initial.assertCurrent();
    if (closed || lifetime.disposed?.() || source() !== origin || isEffectivelyOffline())
      stayProtocolFailure('The original lodging form ended. Original work remains retained.');
  };
  checkInitial();
  const actor = await repo.session();
  checkInitial();
  const trip = await repo.tripUuid(tripId);
  checkInitial();
  const ids = (await repo.views()).ids;
  checkInitial();
  const contextOwner = repo.captureContext(trip, { revision: false }),
    native = ids.register('trip', trip);
  const check = () => {
    checkInitial();
    contextOwner.assertCurrent();
    if (
      ids !== repo.knownViews()?.ids ||
      repo.getLayer(trip) !== 'published' ||
      String(useTripStore.getState().trip?.id) !== String(native)
    )
      stayProtocolFailure('The original lodging account or itinerary view changed.');
  };
  const auth = lifetime.auth ?? stayAuthIdentity;
  check();
  const identity = await auth();
  check();
  const originalScope = {
    version: 1 as const,
    layer: 'published' as const,
    trip_id: trip,
    user_id: actor.userId,
    family_id: actor.familyId,
    person_id: actor.personId,
    session_id: identity.session_id,
  };
  const fence = createStayCommandFence(
    originalScope,
    repo,
    auth,
    check,
    () =>
      new FamilyApiError(409, 'stay_website_session', 'The original lodging sign-in ended. Reopen its recovery view.')
  );
  const owner = { ...base, assertCurrent: check };
  const current = async (page?: unknown) => {
    await fence();
    const view = await familyStayManagementRepo.view(trip, page);
    await fence();
    if (stayOriginalIdentity(view.scope) !== stayOriginalIdentity(originalScope))
      stayProtocolFailure('The current lodging view belongs to another Trip or sign-in.');
    return structuredClone(view);
  };
  const recovery = async (row: QueuedMutation, disposed?: () => boolean) => {
    await fence();
    const task = await createStayManagementRecovery(repo, row, {
      owner,
      source,
      auth,
      disposed: () => closed || lifetime.disposed?.() === true || disposed?.() === true,
    });
    await fence();
    return task;
  };
  return {
    trip,
    origin,
    actor,
    owner,
    fence,
    native,
    current,
    recovery,
    close: () => {
      closed = true;
    },
  };
}
type WebsiteSession = Awaited<ReturnType<typeof captureStayWebsiteSession>>;
function createStayWebsiteForm<T>(session: WebsiteSession, build: (value: T) => StayManagementOriginal) {
  const { owner, native, fence, recovery, current } = session;
  let formClosed = false,
    original: StayManagementOriginal | undefined,
    row: QueuedMutation | undefined,
    inFlight: Promise<{ status: string; current: Awaited<ReturnType<typeof current>> }> | undefined;
  const formFence = async () => {
    if (formClosed) stayProtocolFailure('The original lodging form is closed. Its work remains retained.');
    await fence(true);
    if (formClosed) stayProtocolFailure('The original lodging form is closed. Its work remains retained.');
  };
  return {
    close: () => {
      formClosed = true;
    },
    submit: async (value: T) => {
      await formFence();
      const desired = build(structuredClone(value));
      if (original && stayOriginalIdentity(desired) !== stayOriginalIdentity(original))
        stayProtocolFailure('Resolve the original lodging save before changing its intent.');
      original ??= desired;
      const packet = original;
      if (inFlight !== undefined) return inFlight;
      const execute = async () => {
        await formFence();
        if (!row) {
          const release = await acquireQueueLock(owner, 'exclusive', true);
          if (!release) stayProtocolFailure('The lodging session ended while waiting.');
          try {
            await formFence();
            row = await retainStayManagement(owner, packet, native);
          } finally {
            release();
          }
        }
        await formFence();
        const task = await recovery(row, () => formClosed),
          outcome = await task.retry();
        await formFence();
        if (outcome.status === 'unknown')
          stayProtocolFailure('The lodging result is unknown. Check the retained original.');
        // Acknowledgements never populate the native planner or become a current read.
        const view = await current();
        await formFence();
        return { status: outcome.status, current: view };
      };
      inFlight = execute();
      try {
        return await inFlight;
      } finally {
        inFlight = undefined;
      }
    },
  };
}
async function retainedStayWork(session: WebsiteSession) {
  const { trip, origin, actor, owner, fence } = session;
  await fence();
  const snapshot = await stayManagementArchiveSnapshot(owner);
  await fence();
  const rows = [
    ...snapshot.rows.filter((r) => r.url === `/trips/${trip}/family/stay-management/commands`),
    ...snapshot.entries
      .filter((e) => e.state === 'pending' || (e.proof as { status?: string } | null)?.status === 'proposed')
      .map((e) => e.row),
  ];
  const unique = new Map<string, QueuedMutation>();
  for (const row of rows) {
    const prior = unique.get(row.id);
    if (prior && stayOriginalIdentity(prior) !== stayOriginalIdentity(row))
      stayProtocolFailure('The retained lodging original differs from its preservation record.');
    unique.set(row.id, row);
  }
  return [...unique.values()]
    .filter((r) => {
      const p = parseStayManagementRow(r),
        s = p.command.scope;
      return (
        s.trip_id === trip &&
        p.source_url.replace(/\/$/, '') === origin.replace(/\/$/, '') &&
        s.user_id === actor.userId &&
        s.person_id === actor.personId &&
        s.family_id === actor.familyId
      );
    })
    .map((r) => structuredClone(r));
}
async function openStayCreation(session: WebsiteSession, location_id: string, with_booking: boolean) {
  const { trip, origin, fence } = session;
  const form = <T>(build: (value: T) => StayManagementOriginal) => createStayWebsiteForm(session, build);
  await fence(true);
  const context = stayCreationContext.parse(
    await familyStayManagementRepo.context(trip, { kind: 'create', location_id, with_booking })
  );
  await fence(true);
  const operation = crypto.randomUUID();
  return {
    context: structuredClone(context),
    ...form<unknown>((raw) => {
      const intent = stayCreationIntent.parse(raw);
      if (
        intent.stay.location_id !== location_id ||
        (intent.booking !== null) !== with_booking ||
        !context.admission[intent.publication]
      )
        stayProtocolFailure('Keep the original lodging selection and publication choice.');
      return stayManagementOriginal.parse({
        format: 'family.stay-website-original.v1',
        source_url: origin,
        kind: 'create',
        command: {
          ...intent,
          format: 'family.stay-create.v1',
          operation_id: operation,
          scope: context.scope,
          observation: context.observation,
        },
      });
    }),
  };
}
async function openStayChange(session: WebsiteSession, stay_id: string, selection: unknown) {
  const { trip, origin, fence } = session;
  const form = <T>(build: (value: T) => StayManagementOriginal) => createStayWebsiteForm(session, build);
  await fence(true);
  const context = stayChangeContext.parse(
    await familyStayManagementRepo.context(trip, { kind: 'change', stay_id, selection })
  );
  await fence(true);
  const operation = crypto.randomUUID();
  return {
    context: structuredClone(context),
    ...form<unknown>((raw) => {
      const intent = stayChangeIntent.parse(raw),
        observed =
          intent.action === 'trash'
            ? { location_id: null, booking: { kind: 'retain' } }
            : { location_id: intent.payload.target.location_id, booking: intent.payload.booking };
      if (
        intent.stay_id !== stay_id ||
        !context.admission[intent.publication] ||
        stayOriginalIdentity(observed) !== stayOriginalIdentity(context.selection)
      )
        stayProtocolFailure('Keep the original stay, hotel link and publication choice.');
      return stayManagementOriginal.parse({
        format: 'family.stay-website-original.v1',
        source_url: origin,
        kind: 'change',
        command: {
          ...intent,
          format: 'family.stay-change.v1',
          operation_id: operation,
          scope: context.scope,
          observation: context.observation,
        },
      });
    }),
  };
}
async function openStayReview(session: WebsiteSession, kind: 'review_creation' | 'review_change', proposal_id: string) {
  const { origin, current } = session;
  const form = <T>(build: (value: T) => StayManagementOriginal) => createStayWebsiteForm(session, build);
  const view = await current(),
    queue = kind === 'review_creation' ? view.creation_proposals : view.change_proposals,
    proposal = queue.find((p) => p.id === proposal_id);
  if (!proposal || proposal.status !== 'proposed' || !proposal.can_review)
    stayProtocolFailure('This proposal is not available for review in the current session.');
  const operation = crypto.randomUUID();
  return {
    proposal: structuredClone(proposal),
    ...form<{ accept: boolean; note: string | null }>((decision) =>
      stayManagementOriginal.parse({
        format: 'family.stay-website-original.v1',
        source_url: origin,
        kind,
        command: {
          format: kind === 'review_creation' ? 'family.stay-create-review.v1' : 'family.stay-change-review.v1',
          operation_id: operation,
          scope: view.scope,
          proposal_id,
          command_sha256: proposal.command_sha256,
          ...decision,
        },
      })
    ),
  };
}
/** Website form/recovery port. Admission is explicit and remains off in default App/native startup. */
export async function createStayWebsiteSession(
  repo: FamilyFrontendRepository,
  tripId: number | string,
  lifetime: Lifetime = {}
) {
  const session = await captureStayWebsiteSession(repo, tripId, lifetime);
  return {
    close: session.close,
    view: session.current,
    recover: (row: QueuedMutation) => session.recovery(row),
    retained: () => retainedStayWork(session),
    openCreate: (location_id: string, with_booking: boolean) => openStayCreation(session, location_id, with_booking),
    openChange: (stay_id: string, selection: unknown) => openStayChange(session, stay_id, selection),
    openReview: (kind: 'review_creation' | 'review_change', proposal_id: string) =>
      openStayReview(session, kind, proposal_id),
  };
}

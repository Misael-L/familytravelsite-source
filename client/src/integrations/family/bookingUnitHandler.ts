import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import { z } from 'zod';
import { useTripStore } from '../../store/tripStore';
import { captureReadSession } from '../../sync/readSession';
import { captureWriteSession } from '../../sync/writeSession';
import { bookingUnitContextRequest, bookingUnitFailure, boundBookingUnit } from './bookingUnitContract';
import {
  bookingUnitGeneration,
  bookingUnitOriginal as bookingUnitIntent,
  checkedBookingUnitOriginalOutcome as checkedBookingUnitOutcome,
  checkedBookingUnitOriginalReceipt as checkedBookingUnitReceipt,
} from './bookingUnitDispatch';
import { bookingUnitAnyContext } from './bookingUnitVersions';
import { getSupabaseUrl } from './legacy/data/supabase/env';
import { NOT_HANDLED } from './listHandler';
import { locationRpc } from './planLocations';
import { FamilyApiError, type FamilyFrontendRepository } from './repository';
import type { FamilyRequest } from './transport';
import { transportProposalContext } from './transportProposalContract';
import { transportFormWorkspace } from './transportWorkspaceContract';
import { visitCommandFailure } from './visitCommands';
type HandlerOptions = { source?: () => string; rpc?: typeof locationRpc; auth?: typeof stayAuthIdentity };
export async function captureBookingUnitRequest(
  repo: FamilyFrontendRepository,
  request: FamilyRequest,
  tripKey: string,
  action: string,
  options: HandlerOptions
) {
  const source = options.source ?? getSupabaseUrl,
    rpc = options.rpc ?? locationRpc,
    auth = options.auth ?? stayAuthIdentity;
  const owner = ['commands', 'cancel'].includes(action) ? captureWriteSession() : captureReadSession(),
    origin = source(),
    openingTrip = useTripStore.getState().trip?.id,
    initial = repo.captureContext(undefined, { revision: false });
  let tripCheck = () => {};
  const check = () => {
    owner.assertCurrent();
    initial.assertCurrent();
    tripCheck();
    if (request.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (source() !== origin || useTripStore.getState().trip?.id !== openingTrip)
      bookingUnitFailure('The booking server or open Trip changed.');
  };
  check();
  const identity = await auth();
  check();
  const actor = await repo.session();
  check();
  const trip = await repo.tripUuid(tripKey);
  check();
  tripCheck = repo.captureContext(trip, { revision: false }).assertCurrent;
  const ids = (await repo.views()).ids;
  check();
  const checkScope = (
    s: { trip_id: string; family_id: string; user_id: string; person_id: string; session_id: string },
    current = true
  ) => {
    if (
      s.trip_id !== trip ||
      s.family_id !== actor.familyId ||
      s.user_id !== actor.userId ||
      s.person_id !== actor.personId ||
      (current && s.session_id !== identity.session_id)
    )
      bookingUnitFailure('The booking response or original belongs to another account or sign-in.');
  };
  const fence = async () => {
    check();
    const a = await auth();
    check();
    const s = await repo.session();
    check();
    if (
      identity.user_id !== actor.userId ||
      a.user_id !== identity.user_id ||
      a.session_id !== identity.session_id ||
      s.userId !== actor.userId ||
      s.familyId !== actor.familyId ||
      s.personId !== actor.personId ||
      ids !== repo.knownViews()?.ids ||
      repo.getLayer(trip) !== 'published' ||
      (openingTrip !== undefined && String(openingTrip) !== String(ids.register('trip', trip)))
    )
      bookingUnitFailure('The original booking session or published itinerary ended.');
  };
  const call = async (name: string, args: Record<string, unknown>, limit = 139264) => {
    await fence();
    const result = await rpc(name, args);
    await fence();
    boundBookingUnit(result, limit);
    return result;
  };
  await fence();
  return { origin, trip, checkScope, call };
}
function bookingUnitRpc(p: { format: string }) {
  const version = 'v' + bookingUnitGeneration(p);
  return { save: 'save_family_booking_unit_' + version, outcome: 'get_family_booking_unit_outcome_' + version };
}
async function readBookingUnitContext(target: Awaited<ReturnType<typeof captureBookingUnitRequest>>, raw: unknown) {
  const input = z
    .union([
      bookingUnitContextRequest,
      bookingUnitContextRequest
        .extend({
          protocol: z.enum([
            'family.booking-unit.v2',
            'family.booking-unit.v3',
            'family.booking-unit.v4',
            'family.booking-unit.v5',
            'family.booking-unit.v6',
            'family.booking-unit.v7',
          ]),
        })
        .strict(),
    ])
    .parse(raw);
  const version = 'protocol' in input ? bookingUnitGeneration({ format: input.protocol }) : 1;
  if (version === 6 && input.action !== 'update') bookingUnitFailure('Conversions require an existing booking.');
  const c = (version === 7 ? transportProposalContext : bookingUnitAnyContext).parse(
    await target.call(
      `get_family_booking_unit_context_v${version}`,
      {
        p_trip_id: target.trip,
        p_reservation_id: input.reservation_id,
        p_action: input.action,
      },
      version > 1 ? 16777216 : 393216
    )
  );
  target.checkScope(c.scope);
  if (
    c.format !== `family.booking-unit-context.v${version}` ||
    c.action !== input.action ||
    c.reservation_id !== input.reservation_id
  )
    bookingUnitFailure('The booking context belongs to another opening.');
  return c;
}
export function createBookingUnitHandler(repo: FamilyFrontendRepository, options: HandlerOptions = {}) {
  return async (request: FamilyRequest) => {
    const match = request.pathname.match(
      /^\/trips\/([^/]+)\/family\/booking-unit\/(workspace|context|commands|outcome|cancel)$/
    );
    if (!match) return NOT_HANDLED;
    if (request.method !== 'POST' || request.query.size || request.headers?.['x-base-updated-at'])
      throw new FamilyApiError(400, 'booking_unit_request', 'Use the complete original booking request.');
    try {
      boundBookingUnit(
        request.body,
        (request.body as { format?: unknown } | null)?.format === 'family.booking-unit-intent.v7' ? 819200 : 262144
      );
      const action = match[2],
        target = await captureBookingUnitRequest(repo, request, match[1], action, options);
      if (action === 'workspace') {
        const input = bookingUnitContextRequest.parse(request.body);
        const w = transportFormWorkspace.parse(
          await target.call(
            'get_family_transport_form_workspace_v1',
            {
              p_trip_id: target.trip,
              p_reservation_id: input.reservation_id,
              p_action: input.action,
            },
            16777216
          )
        );
        target.checkScope(w.scope);
        if (w.context.reservation_id !== input.reservation_id || w.context.action !== input.action)
          bookingUnitFailure('The transport workspace belongs to another opening.');
        return w;
      }
      if (action === 'context') return await readBookingUnitContext(target, request.body);
      const p = bookingUnitIntent.parse(request.body),
        c = p.command;
      if (p.source_url.replace(/\/$/, '') !== target.origin.replace(/\/$/, ''))
        bookingUnitFailure('Original booking work belongs to its original server.');
      target.checkScope(c.scope, action === 'commands');
      if (request.headers?.['x-idempotency-key'] !== c.operation_id)
        bookingUnitFailure('The retry header must identify the exact original booking operation.');
      if (action !== 'commands') {
        const result = checkedBookingUnitOutcome(
          p,
          await target.call(bookingUnitRpc(p).outcome, {
            p_command: c,
            p_cancel: action === 'cancel',
          })
        );
        target.checkScope(result.current_scope);
        if (result.status !== 'unknown') repo.invalidate(target.trip);
        return result;
      }
      const receipt = checkedBookingUnitReceipt(p, await target.call(bookingUnitRpc(p).save, { p_command: c }));
      repo.invalidate(target.trip);
      return receipt;
    } catch (error) {
      return visitCommandFailure(error);
    }
  };
}
export async function handleFamilyBookingUnit(repo: FamilyFrontendRepository, request: FamilyRequest) {
  return createBookingUnitHandler(repo)(request);
}

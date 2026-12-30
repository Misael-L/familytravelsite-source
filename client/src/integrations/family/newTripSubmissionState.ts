import type { NewTripDraftRevision } from '../../db/newTripDraftRows';
import type { NewTripSubmissionEvent, NewTripSubmissionOriginal } from '../../db/newTripSubmissionRows';
import {
  equalNewTrip,
  exactNewTrip,
  parseNewTripAck,
  parseNewTripCommand,
  parseNewTripCoverAck,
  parseNewTripCoverOutcome,
  parseNewTripOutcome,
  parseNewTripScope,
  requireNewTrip,
  sameNewTripScope,
  type NewTripAck,
  type NewTripCommand,
  type NewTripCoverAck,
  type NewTripScope,
} from './newTripCommandContract';
import { assertRetainedNewTripPhoto } from './newTripPhotoSelectionContract';
export type NewTripSubmissionAction = {
  kind: 'action';
  layer: 'creation' | 'cover';
  action: 'send' | 'inspect' | 'cancel';
  scope: NewTripScope;
};
export type NewTripSubmissionEventPayload =
  | NewTripSubmissionAction
  | { kind: 'result'; reply_to: number; response: unknown }
  | { kind: 'withdraw'; scope: NewTripScope };
export type NewTripSubmissionState = {
  creation: {
    status: 'prepared' | 'unconfirmed' | 'committed' | 'cancelled' | 'withdrawn';
    acknowledgement: NewTripAck | null;
    attempted: boolean;
    retryReady: boolean;
    stopRequested: boolean;
  };
  cover: {
    status: 'not_applicable' | 'waiting_creation' | 'ready' | 'unconfirmed' | 'applied' | 'cancelled';
    acknowledgement: NewTripCoverAck | null;
    attempted: boolean;
    retryReady: boolean;
    stopRequested: boolean;
  };
};
export function newTripSubmissionFailure(): never {
  throw Error(
    'The original New Trip submission needs a current review or outcome check. Nothing was replaced, rebound or removed.'
  );
}
/** Project the retained editable form into the exact reviewed protocol. No dates are invented. */
export function newTripCommandFromDraft(
  row: NewTripDraftRevision,
  scope: NewTripScope,
  operationId: string
): NewTripCommand {
  const d = row.draft,
    f = d.fields;
  if (d.cover.kind === 'external') assertRetainedNewTripPhoto(d.cover.selection, row.draftId, scope);
  const count =
    f.start_date && f.end_date
      ? (Date.parse(f.end_date + 'T00:00:00Z') - Date.parse(f.start_date + 'T00:00:00Z')) / 86400000 + 1
      : f.day_count;
  return parseNewTripCommand({
    format: 'family.new-trip-command.v1',
    operation_id: operationId,
    scope,
    fields: {
      ...f,
      name: f.name.replace(/^ +| +$/g, ''),
      start_date: f.start_date || null,
      end_date: f.end_date || null,
      day_count: count,
      country_ids: [...f.country_ids].sort(),
      place_ids: [...f.place_ids].sort(),
      traveler_person_ids: [...f.traveler_person_ids].sort(),
    },
    cover:
      d.cover.kind === 'none'
        ? { kind: 'none' }
        : d.cover.kind === 'external'
          ? { kind: 'external', fact_id: d.cover.selection.fact_id, fact_sha256: d.cover.selection.fact_sha256 }
          : { kind: 'upload', sha256: d.cover.sha256, mime_type: d.cover.mime_type, byte_size: d.cover.byte_size },
  });
}
const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1;
export function parseNewTripSubmissionPayload(raw: unknown): NewTripSubmissionEventPayload {
  const p = structuredClone(raw);
  if (exactNewTrip(p, ['kind', 'layer', 'action', 'scope']) && p.kind === 'action') {
    requireNewTrip(
      (p.layer === 'creation' || p.layer === 'cover') &&
        (p.action === 'send' || p.action === 'inspect' || p.action === 'cancel')
    );
    return { kind: 'action', layer: p.layer, action: p.action, scope: parseNewTripScope(p.scope) };
  }
  if (exactNewTrip(p, ['kind', 'reply_to', 'response']) && p.kind === 'result') {
    requireNewTrip(integer(p.reply_to));
    return { kind: 'result', reply_to: p.reply_to, response: p.response };
  }
  requireNewTrip(exactNewTrip(p, ['kind', 'scope']) && p.kind === 'withdraw');
  return { kind: 'withdraw', scope: parseNewTripScope(p.scope) };
}
function initial(c: NewTripCommand): NewTripSubmissionState {
  return {
    creation: { status: 'prepared', acknowledgement: null, attempted: false, retryReady: false, stopRequested: false },
    cover: {
      status: c.cover.kind === 'upload' ? 'waiting_creation' : 'not_applicable',
      acknowledgement: null,
      attempted: false,
      retryReady: false,
      stopRequested: false,
    },
  };
}
/** A later private session may inspect/stop, but only the original session may execute. */
export function assertNewTripSubmissionAction(
  c: NewTripCommand,
  state: NewTripSubmissionState,
  action: NewTripSubmissionAction
) {
  const a = parseNewTripSubmissionPayload(action);
  requireNewTrip(
    a.kind === 'action' &&
      sameNewTripScope(c.scope, a.scope, a.action !== 'send') &&
      state.creation.status !== 'withdrawn'
  );
  if (a.layer === 'creation') {
    if (a.action === 'inspect') return;
    requireNewTrip(state.creation.status === 'prepared' || state.creation.status === 'unconfirmed');
    if (a.action === 'send')
      requireNewTrip(!state.creation.stopRequested && (!state.creation.attempted || state.creation.retryReady));
  } else {
    requireNewTrip(c.cover.kind === 'upload' && state.creation.status === 'committed');
    if (a.action === 'inspect') return;
    requireNewTrip(state.cover.status === 'ready' || state.cover.status === 'unconfirmed');
    if (a.action === 'send')
      requireNewTrip(!state.cover.stopRequested && (!state.cover.attempted || state.cover.retryReady));
  }
}
function applyAction(c: NewTripCommand, state: NewTripSubmissionState, action: NewTripSubmissionAction) {
  assertNewTripSubmissionAction(c, state, action);
  const target = action.layer === 'creation' ? state.creation : state.cover;
  if (action.action === 'inspect') return;
  target.retryReady = false;
  if (action.action === 'cancel') target.stopRequested = true;
  else target.attempted = true;
  target.status = 'unconfirmed';
}
function applyCreationAck(c: NewTripCommand, state: NewTripSubmissionState, raw: unknown) {
  const ack = parseNewTripAck(raw, c),
    previous = state.creation.acknowledgement;
  requireNewTrip(!previous || equalNewTrip(previous, ack));
  state.creation.acknowledgement = ack;
  state.creation.status = ack.status;
  state.creation.retryReady = false;
  if (ack.status === 'cancelled') state.cover.status = 'not_applicable';
  if (c.cover.kind === 'upload' && ack.status === 'committed' && state.cover.status === 'waiting_creation')
    state.cover.status = 'ready';
}
function applyCoverAck(c: NewTripCommand, state: NewTripSubmissionState, raw: unknown) {
  const parent = state.creation.acknowledgement;
  requireNewTrip(parent?.status === 'committed');
  const ack = parseNewTripCoverAck(raw, c, parent),
    previous = state.cover.acknowledgement;
  requireNewTrip(!previous || equalNewTrip(previous, ack));
  state.cover.acknowledgement = ack;
  state.cover.status = ack.status;
  state.cover.retryReady = false;
}
function pendingCover(state: NewTripSubmissionState) {
  requireNewTrip(!state.cover.acknowledgement);
  state.cover.status = state.cover.attempted || state.cover.stopRequested ? 'unconfirmed' : 'ready';
  state.cover.retryReady = !state.cover.stopRequested;
}
function applyCreationResponse(
  c: NewTripCommand,
  state: NewTripSubmissionState,
  action: NewTripSubmissionAction,
  raw: unknown
) {
  if (action.action === 'send') {
    requireNewTrip(parseNewTripAck(raw, c).status === 'committed');
    applyCreationAck(c, state, raw);
    return;
  }
  const outcome = parseNewTripOutcome(raw, c, action.scope);
  if (outcome.status === 'unknown') {
    requireNewTrip(!state.creation.acknowledgement);
    state.creation.retryReady = !state.creation.stopRequested;
    return;
  }
  applyCreationAck(c, state, outcome.acknowledgement);
  if (c.cover.kind === 'upload' && state.creation.status === 'committed') {
    const cover = outcome.cover_outcome;
    requireNewTrip(exactNewTrip(cover, ['status', 'acknowledgement']));
    if (cover.status === 'pending') pendingCover(state);
    else applyCoverAck(c, state, cover.acknowledgement);
  }
}
function applyCoverResponse(
  c: NewTripCommand,
  state: NewTripSubmissionState,
  action: NewTripSubmissionAction,
  raw: unknown
) {
  if (action.action === 'send') {
    requireNewTrip(parseNewTripCoverAck(raw, c, state.creation.acknowledgement ?? undefined).status === 'applied');
    applyCoverAck(c, state, raw);
    return;
  }
  const parent = state.creation.acknowledgement;
  requireNewTrip(parent?.status === 'committed');
  const outcome = parseNewTripCoverOutcome(raw, c, parent, action.scope);
  if (outcome.status === 'pending') pendingCover(state);
  else applyCoverAck(c, state, outcome.acknowledgement);
}
/** Reconstruct state from the entire immutable chain; no mutable status row is trusted. */
export function newTripSubmissionState(
  original: NewTripSubmissionOriginal,
  rows: NewTripSubmissionEvent[]
): NewTripSubmissionState {
  const c = parseNewTripCommand(original.command),
    state = initial(c);
  for (let n = 0; n < rows.length; n++) {
    const e = rows[n],
      p = parseNewTripSubmissionPayload(e.payload);
    if (p.kind === 'action') applyAction(c, state, p);
    else if (p.kind === 'withdraw') {
      requireNewTrip(n === 0 && sameNewTripScope(c.scope, p.scope, true));
      state.creation.status = 'withdrawn';
      state.cover.status = 'not_applicable';
    } else {
      const previous = rows[n - 1];
      requireNewTrip(!!previous && p.reply_to === previous.sequence && previous.payload.kind === 'action');
      const action = previous.payload;
      if (action.layer === 'creation') applyCreationResponse(c, state, action, p.response);
      else applyCoverResponse(c, state, action, p.response);
    }
  }
  return state;
}

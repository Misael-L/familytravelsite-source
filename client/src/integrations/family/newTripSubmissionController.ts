import { acquireLocalOriginalLock, acquireQueueLock } from '../../sync/queueLock';
import type { captureWriteSession } from '../../sync/writeSession';
import { parseNewTripScope, requireNewTrip, type NewTripScope } from './newTripCommandContract';
import { readNewTripDraftImage } from './newTripDraftStore';
import { createNewTripPort } from './newTripRpc';
import {
  assertNewTripSubmissionScope,
  markNewTripSubmissionAction,
  prepareNewTripSubmission,
  preserveNewTripSubmissionResult,
  readNewTripSubmissions,
  withdrawNewTripSubmission,
  type NewTripSubmissionView,
} from './newTripSubmissionJournal';
import { newTripSubmissionFailure } from './newTripSubmissionState';
type Session = ReturnType<typeof captureWriteSession>;
type Port = Pick<ReturnType<typeof createNewTripPort>, 'create' | 'outcome' | 'coverOutcome' | 'upload'>;
/** Explicit actions only. Opening/reloading never dispatches, and a lost response
 * leaves its committed local attempt intact for inspection in a later private session. */
export function createNewTripSubmissionController(session: Session, input: NewTripScope, port?: Port) {
  const scope = parseNewTripScope(input),
    abort = new AbortController();
  let disposed = false;
  const current = () => !disposed && session.current();
  const check = () => {
    assertNewTripSubmissionScope(session, scope);
    if (!current()) newTripSubmissionFailure();
  };
  check();
  const transport = port ?? createNewTripPort(scope, assertNewTripSubmissionScope(session, scope).source);
  async function locked<T>(online: boolean, work: () => Promise<T>) {
    check();
    const owner = { ...session, current };
    const release = online
      ? await acquireQueueLock(owner, 'exclusive', true, abort.signal)
      : await acquireLocalOriginalLock(owner, abort.signal);
    if (!release) newTripSubmissionFailure();
    try {
      check();
      const result = await work();
      check();
      return result;
    } finally {
      release();
    }
  }
  async function execute(
    view: NewTripSubmissionView,
    layer: 'creation' | 'cover',
    action: 'send' | 'inspect' | 'cancel'
  ) {
    const observed = structuredClone(view);
    return locked(true, async () => {
      const marked = await markNewTripSubmissionAction(session, observed, { layer, action, scope });
      check();
      const command = marked.original.command;
      let result: unknown;
      if (layer === 'creation')
        result =
          action === 'send' ? await transport.create(command) : await transport.outcome(command, action === 'cancel');
      else {
        const parent = marked.state.creation.acknowledgement;
        requireNewTrip(parent?.status === 'committed' && command.cover.kind === 'upload');
        if (action === 'send') {
          const bytes = await readNewTripDraftImage(session, marked.original.draftId, command.cover.sha256);
          check();
          result = await transport.upload(command, parent, bytes);
        } else result = await transport.coverOutcome(command, parent, action === 'cancel');
      }
      check();
      return preserveNewTripSubmissionResult(session, marked, result);
    });
  }
  return {
    read: async () => {
      check();
      const result = await readNewTripSubmissions(session);
      check();
      return result;
    },
    prepare: (reference: Parameters<typeof prepareNewTripSubmission>[1], operationId: string) => {
      const ref = structuredClone(reference);
      return locked(false, () => prepareNewTripSubmission(session, ref, scope, operationId));
    },
    withdraw: (view: NewTripSubmissionView) => {
      const observed = structuredClone(view);
      return locked(false, () => withdrawNewTripSubmission(session, observed, scope));
    },
    sendCreation: (view: NewTripSubmissionView) => execute(view, 'creation', 'send'),
    inspectCreation: (view: NewTripSubmissionView) => execute(view, 'creation', 'inspect'),
    cancelCreation: (view: NewTripSubmissionView) => execute(view, 'creation', 'cancel'),
    sendCover: (view: NewTripSubmissionView) => execute(view, 'cover', 'send'),
    inspectCover: (view: NewTripSubmissionView) => execute(view, 'cover', 'inspect'),
    cancelCover: (view: NewTripSubmissionView) => execute(view, 'cover', 'cancel'),
    dispose: () => {
      disposed = true;
      abort.abort();
    },
  };
}

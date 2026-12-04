import type { QueuedMutation } from '../../db/offlineDb';
import type { captureWriteSession } from '../../sync/writeSession';
import type { BookingLifecycleContext } from './bookingLifecycleContextContract';
import {
  bookingLifecycleIntent,
  lifecycleFailure,
  sameLifecycle,
  type BookingLifecycleIntent,
  type BookingLifecycleOutcome,
} from './bookingLifecycleContract';
import { retainBookingLifecycle } from './bookingLifecycleQueue';
import { createBookingLifecycleRecovery } from './bookingLifecycleRecovery';
import type { FamilyFrontendRepository } from './repository';

export type LifecycleFormResult = { status: BookingLifecycleOutcome['status']; outcome: BookingLifecycleOutcome };
export type LifecycleForm<T> = {
  context: BookingLifecycleContext;
  action: 'trash' | 'restore';
  submit: (decision: T) => Promise<LifecycleFormResult>;
  check: () => Promise<LifecycleFormResult>;
  retry: () => Promise<LifecycleFormResult>;
  cancel: () => Promise<LifecycleFormResult>;
  close: () => void;
};
export type LifecycleFormOwner = {
  repo: FamilyFrontendRepository;
  owner: ReturnType<typeof captureWriteSession>;
  native: number;
  source: () => string;
  check: () => void;
  fence: (write?: boolean) => Promise<BookingLifecycleContext['scope']>;
  refresh: () => Promise<unknown>;
  signal: AbortSignal;
  requireAdmission: boolean;
};
/** Every action uses the retained original engine. Closing aborts this view, never the server operation. */
export function createLifecycleForm<T>(
  d: LifecycleFormOwner,
  context: BookingLifecycleContext,
  action: 'trash' | 'restore',
  build: (decision: T, operation: string) => BookingLifecycleIntent
): LifecycleForm<T> {
  const abort = new AbortController();
  let original: BookingLifecycleIntent | undefined, row: QueuedMutation | undefined;
  let flight: { action: string; promise: Promise<LifecycleFormResult> } | undefined;
  const check = () => {
    d.check();
    if (abort.signal.aborted || d.signal.aborted)
      lifecycleFailure('This original booking action ended. Its work stays retained.');
  };
  const owner = {
    ...d.owner,
    assertCurrent: () => {
      d.owner.assertCurrent();
      check();
    },
  };
  const engine = async () => {
    check();
    if (!row) lifecycleFailure('Submit an explicit booking action first.');
    return createBookingLifecycleRecovery(d.repo, row, { owner, source: d.source, signal: abort.signal });
  };
  const finish = async (outcome: BookingLifecycleOutcome): Promise<LifecycleFormResult> => {
    check();
    await d.fence();
    if (outcome.status !== 'unknown') await d.refresh();
    check();
    return { status: outcome.status, outcome };
  };
  const run = (action: string, work: () => Promise<LifecycleFormResult>) => {
    check();
    if (flight) {
      if (flight.action !== action) lifecycleFailure('Wait for the original booking attempt before another decision.');
      return flight.promise;
    }
    const promise = Promise.resolve().then(work),
      slot = { action, promise };
    flight = slot;
    const clear = () => {
      if (flight === slot) flight = undefined;
    };
    void promise.then(clear, clear);
    return promise;
  };
  return {
    context,
    action,
    close: () => abort.abort(),
    submit: (decision) => {
      check();
      if (d.requireAdmission && (!context.admission.dispatch || !context.admission.native_controls))
        lifecycleFailure('This server has not admitted booking Trash controls.');
      const next = bookingLifecycleIntent.parse(build(decision, original?.command.operation_id ?? crypto.randomUUID()));
      if (original && !sameLifecycle(original, next))
        lifecycleFailure('Retry the exact original action, publication choice and note unchanged.');
      original ??= next;
      return run('submit', async () => {
        await d.fence(true);
        check();
        row ??= await retainBookingLifecycle(owner, original, d.native);
        check();
        return finish(await (await engine()).retry());
      });
    },
    check: () => run('check', async () => finish(await (await engine()).check())),
    retry: () => run('retry', async () => finish(await (await engine()).retry())),
    cancel: () => run('cancel', async () => finish(await (await engine()).cancel())),
  };
}

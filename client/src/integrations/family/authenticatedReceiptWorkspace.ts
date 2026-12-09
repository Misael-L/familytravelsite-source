import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import {
  createReceiptCommandClient,
  createReceiptReviewClient,
  parseReceiptProposalList,
  type ReceiptContext,
  type ReceiptOriginal,
  type ReceiptProposal,
  type ReceiptReviewOriginal,
} from '@family/backend/lib/costs/receiptCommands';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import {
  createReceiptRpc,
  receiptCommandPort,
  receiptReviewPort,
  type ReceiptRpc,
} from '@family/backend/supabase/receiptRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import { isEffectivelyOffline } from '../../sync/networkMode';
import type { captureExpenseWorkspaceOwner } from './authenticatedExpenseWorkspace';
import { ReceiptCommandSession, type ReceiptCommandEnvironment } from './receiptCommandSession';
import { parseRetainedReceipt, receiptFailure } from './receiptOriginal';
import { receiptRecoveryQualificationEnabled } from './receiptRecoverySession';
import type { FamilyFrontendRepository } from './repository';

type Capture = Awaited<ReturnType<typeof captureExpenseWorkspaceOwner>>;
type Action = 'submit' | 'retry' | 'inspect' | 'cancel';
/** Shares the selected workspace owner; receipt contexts never enter a legacy money writer. */
export function createAuthenticatedReceiptWorkspace(
  repo: FamilyFrontendRepository,
  env: ReceiptCommandEnvironment,
  capture: Capture
) {
  const { opening, trip, scope, origin } = capture;
  const check = () => {
    capture.local();
    if (!receiptRecoveryQualificationEnabled()) throw receiptFailure();
  };
  check();
  const rpc = createReceiptRpc(opening),
    call: ReceiptRpc = (name, args) => withFamilyOperationContext({ assertCurrent: check }, () => rpc(name, args));
  const owner = {
    source: () => origin,
    scope: (_trip: string) => scope,
    assertCurrent: check,
    surface: 'native' as const,
  };
  const author = createReceiptCommandClient(receiptCommandPort(call), owner),
    reviewer = createReceiptReviewClient(receiptReviewPort(call), owner);
  const observations = new WeakSet<ReceiptContext | ReceiptProposal>(),
    prepared = new Map<
      string,
      { original: ReceiptOriginal | ReceiptReviewOriginal; observed: ReceiptContext | ReceiptProposal }
    >();
  const guarded = async <T>(work: () => Promise<T>) => {
    check();
    if (isEffectivelyOffline()) throw receiptFailure();
    await capture.fence();
    try {
      return await work();
    } finally {
      await capture.fence();
      check();
    }
  };
  const captureOriginal = <T extends ReceiptOriginal | ReceiptReviewOriginal>(
    original: T,
    observed: ReceiptContext | ReceiptProposal
  ) => {
    check();
    if (!observations.has(observed)) throw receiptFailure();
    const old = prepared.get(original.command.operation_id);
    if (old && expenseIdentity(old.original) !== expenseIdentity(original)) throw receiptFailure();
    prepared.set(original.command.operation_id, { original, observed });
    return original;
  };
  const command = (raw: ReceiptOriginal | ReceiptReviewOriginal, action: Action, expected?: QueuedMutation) =>
    guarded(async () => {
      const p = parseRetainedReceipt(raw),
        captured = prepared.get(p.command.operation_id);
      if (
        p.command.scope.trip_id !== trip ||
        !['submit', 'retry', 'inspect', 'cancel'].includes(action) ||
        (captured && expenseIdentity(captured.original) !== expenseIdentity(p))
      )
        throw receiptFailure();
      const engine = new ReceiptCommandSession(
        repo,
        {
          ...env,
          disposed: () => {
            check();
            return false;
          },
        },
        p,
        { call, expected, observed: captured?.observed }
      );
      if (action === 'submit') return engine.submit();
      if (action === 'retry') return engine.retry();
      return engine.reconcile(action === 'cancel');
    });
  return {
    observe: (q: { expense_id: string; file_id: string }) =>
      guarded(async () => {
        const c = await author.context({ ...q, trip_id: trip });
        observations.add(c);
        return c;
      }),
    prepare: (c: ReceiptContext, args: Parameters<typeof author.prepare>[1]) =>
      captureOriginal(author.prepare(c, args), c),
    command,
    reviews: {
      list: () =>
        guarded(async () => {
          const list = parseReceiptProposalList(
            await call('get_family_receipt_link_proposals_v1', { p_trip_id: trip })
          );
          if (expenseIdentity(list.scope) !== expenseIdentity(scope)) throw receiptFailure();
          return list;
        }),
      detail: (id: string) =>
        guarded(async () => {
          const d = await reviewer.detail(trip, id);
          observations.add(d);
          return d;
        }),
      prepare: (d: ReceiptProposal, args: Parameters<typeof reviewer.prepare>[1]) =>
        captureOriginal(reviewer.prepare(d, args), d),
      command,
    },
  };
}

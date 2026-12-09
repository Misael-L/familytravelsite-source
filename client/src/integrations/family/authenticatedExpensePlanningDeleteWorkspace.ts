import { expenseId } from '@family/backend/lib/costs/expenseContract';
import {
  createExpensePlanningDeleteCommandClient,
  prepareExpensePlanningDeleteReviewOriginal,
  type ExpensePlanningDeleteProposal,
  type ExpensePlanningDeleteReview,
} from '@family/backend/lib/costs/expensePlanningDeleteCommand';
import {
  assertExpensePlanningDeleteOriginalCurrent,
  createExpensePlanningDeleteContextReader,
  prepareExpensePlanningDeleteOriginal,
  type ExpensePlanningDeleteContext,
} from '@family/backend/lib/costs/expensePlanningDeleteContext';
import { createExpenseFxRpc } from '@family/backend/supabase/expenseFxRpc';
import {
  createExpensePlanningDeleteCommandRpc,
  expensePlanningDeleteCommandPort,
  type ExpensePlanningDeleteCommandRpc,
} from '@family/backend/supabase/expensePlanningDeleteCommandRpc';
import { createExpensePlanningDeleteContextRpc } from '@family/backend/supabase/expensePlanningDeleteRpc';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { CREATION_TERMINAL_ARCHIVE_KEY, creationTerminalBlocks } from '../../db/creationTerminalArchive';
import { originalCommandBlocks, type OriginalCommandEntry } from '../../db/originalCommandArchive';
import { PACKING_TERMINAL_ARCHIVE_KEY, hasPendingPackingTerminal } from '../../db/packingTerminalArchive';
import { checkedExpensePlanningDeleteCurrent } from './expensePlanningDeleteCurrent';
import {
  checkedExpensePlanningDeleteEntry,
  readExpensePlanningDeleteJournal,
  retainExpensePlanningDelete,
} from './expensePlanningDeleteJournal';
import { expensePlanningDeleteFailure, type ExpensePlanningDeleteAnyOriginal } from './expensePlanningDeleteOriginal';
import { createExpensePlanningDeleteRecovery } from './expensePlanningDeleteRecovery';
import {
  capturePlanningDeleteWorkspace,
  type ExpensePlanningDeleteWorkspaceEnvironment,
  type PlanningDeleteWorkspaceOwner,
} from './expensePlanningDeleteWorkspaceOwner';
import type { OriginalStayPreparedRefresh } from './originalStayCommandSession';
import { dependencyIdentity } from './packingBagDependencyContract';
import { createConfirmedExpensePlanningDeleteReadGuard } from './plannerReadGuard';
import type { FamilyFrontendRepository } from './repository';
const same = (a: unknown, b: unknown) => dependencyIdentity(a, true) === dependencyIdentity(b, true);
async function exact(host: PlanningDeleteWorkspaceOwner, expected: OriginalCommandEntry) {
  host.check();
  const snapshot = await readExpensePlanningDeleteJournal(host.owner),
    entry = snapshot.entries.find((e) => e.id === expected.id);
  host.check();
  if (
    !entry ||
    !same(entry, expected) ||
    entry.row.tripId !== host.native ||
    checkedExpensePlanningDeleteEntry(entry).original.command.scope.trip_id !== host.trip
  )
    throw expensePlanningDeleteFailure();
  return { snapshot, entry };
}
async function retain(
  host: PlanningDeleteWorkspaceOwner,
  env: ExpensePlanningDeleteWorkspaceEnvironment,
  original: ExpensePlanningDeleteAnyOriginal
) {
  const before = await readExpensePlanningDeleteJournal(host.owner),
    terminal = await host.owner.db.syncMeta.get(CREATION_TERMINAL_ARCHIVE_KEY),
    packing = await host.owner.db.syncMeta.get(PACKING_TERMINAL_ARCHIVE_KEY);
  host.check();
  if (
    originalCommandBlocks(before.meta, original.command.operation_id) ||
    creationTerminalBlocks(terminal, host.trip, original.command.operation_id) ||
    hasPendingPackingTerminal(packing, host.trip)
  )
    throw expensePlanningDeleteFailure();
  await env.beforeRetain();
  await host.beforeSend();
  const entry = await retainExpensePlanningDelete(host.owner, original, host.native);
  await host.fence();
  return entry;
}
function preparation(
  host: PlanningDeleteWorkspaceOwner,
  env: ExpensePlanningDeleteWorkspaceEnvironment,
  reader: ReturnType<typeof createExpensePlanningDeleteContextReader>,
  client: ReturnType<typeof createExpensePlanningDeleteCommandClient>
) {
  const contexts = new WeakSet<ExpensePlanningDeleteContext>(),
    proposals = new WeakSet<ExpensePlanningDeleteProposal>();
  return {
    observe: (expense: string) =>
      host.locked('shared', async () => {
        await host.header();
        const context = await reader({ trip_id: host.trip, expense_id: expenseId(expense) });
        contexts.add(context);
        return context;
      }),
    proposal: (proposal: string) =>
      host.locked('shared', async () => {
        await host.header();
        const current = await client.proposal({ trip_id: host.trip, proposal_id: expenseId(proposal) });
        proposals.add(current);
        return current;
      }),
    proposals: () =>
      host.locked('shared', async () => {
        await host.header();
        return client.proposals(host.trip);
      }),
    prepareRemoval(
      context: ExpensePlanningDeleteContext,
      args: { operation_id: string; publication: 'direct' | 'propose' }
    ) {
      host.check();
      const owned = structuredClone(args);
      if (env.recovery || !contexts.has(context) || Object.keys(owned).sort().join(',') !== 'operation_id,publication')
        throw expensePlanningDeleteFailure();
      const original = prepareExpensePlanningDeleteOriginal({
        source_url: host.origin,
        operation_id: expenseId(owned.operation_id),
        publication: owned.publication,
        context,
      });
      return host.locked('exclusive', async () => {
        await host.beforeSend();
        assertExpensePlanningDeleteOriginalCurrent(
          original,
          await reader({ trip_id: host.trip, expense_id: context.money.expense_id })
        );
        await host.fence();
        return retain(host, env, original);
      });
    },
    prepareReview(
      proposal: ExpensePlanningDeleteProposal,
      args: { operation_id: string; decision: ExpensePlanningDeleteReview['decision']; note: string | null }
    ) {
      host.check();
      const owned = structuredClone(args);
      if (
        env.recovery ||
        !proposals.has(proposal) ||
        Object.keys(owned).sort().join(',') !== 'decision,note,operation_id'
      )
        throw expensePlanningDeleteFailure();
      const original = prepareExpensePlanningDeleteReviewOriginal({ source_url: host.origin, ...owned, proposal });
      return host.locked('exclusive', async () => {
        await host.beforeSend();
        const current = await client.proposal({ trip_id: host.trip, proposal_id: proposal.proposal_id });
        if (!same(current, proposal)) throw expensePlanningDeleteFailure();
        return retain(host, env, original);
      });
    },
  };
}
async function confirm(
  host: PlanningDeleteWorkspaceOwner,
  repo: FamilyFrontendRepository,
  env: ExpensePlanningDeleteWorkspaceEnvironment,
  raw: OriginalCommandEntry
) {
  const expected = structuredClone(raw);
  if (!env.prepareCurrent) throw expensePlanningDeleteFailure();
  const prepare = env.prepareCurrent;
  let publication: OriginalStayPreparedRefresh | undefined;
  try {
    const result = await host.locked(
      'exclusive',
      async () => {
        await host.header();
        const { entry } = await exact(host, expected),
          checked = checkedExpensePlanningDeleteEntry(entry);
        if (!checked.outcome || !['committed', 'proposed', 'cancelled'].includes(checked.phase))
          throw expensePlanningDeleteFailure();
        const rpc = createExpenseFxRpc(host.opening);
        repo.invalidate(host.trip);
        const revision = repo.captureContext(host.trip);
        const current = checkedExpensePlanningDeleteCurrent(
          await withFamilyOperationContext({ assertCurrent: host.check }, () =>
            rpc('get_family_expense_snapshot_v3', { p_trip_id: host.trip })
          ),
          checked.outcome,
          checked.original,
          host.scope
        );
        await host.fence();
        revision.assertCurrent();
        await exact(host, entry);
        const lease = await createConfirmedExpensePlanningDeleteReadGuard(
          host.owner,
          { uuid: host.trip, native: host.native, blockImports: true, blockUploads: true },
          entry,
          expensePlanningDeleteFailure
        );
        try {
          publication = await prepare(current, checked.outcome, lease.guard);
          await host.fence();
          revision.assertCurrent();
          await exact(host, entry);
          await lease.guard.check();
          const prepared = publication;
          await lease.guard.commit(() => {
            host.check();
            if (prepared.publish() !== undefined) throw expensePlanningDeleteFailure();
            host.check();
          });
          await host.fence();
          revision.assertCurrent();
          await exact(host, entry);
          await lease.guard.check();
          return { entry, current };
        } finally {
          lease.close();
        }
      },
      () => {
        if (!publication) throw expensePlanningDeleteFailure();
        publication.complete();
      }
    );
    return result;
  } catch (error) {
    await publication?.discard();
    throw error;
  }
}
/** Authenticated, selected-Trip v2 host port. Preparation retains once; recovery never sends an attempted original again. */
export async function createAuthenticatedExpensePlanningDeleteWorkspace(
  repo: FamilyFrontendRepository,
  env: ExpensePlanningDeleteWorkspaceEnvironment,
  selector: number | string
) {
  const host = await capturePlanningDeleteWorkspace(repo, env, selector),
    rpc = createExpensePlanningDeleteCommandRpc(host.opening);
  const call: ExpensePlanningDeleteCommandRpc = (name, args) =>
    withFamilyOperationContext({ assertCurrent: host.check }, () => rpc(name, args));
  const owner = {
    source: () => host.origin,
    scope: () => host.scope,
    surface: 'web' as const,
    assertCurrent: host.check,
  };
  const client = createExpensePlanningDeleteCommandClient(expensePlanningDeleteCommandPort(call), owner),
    read = createExpensePlanningDeleteContextRpc(host.opening);
  const reader = createExpensePlanningDeleteContextReader(
    (q) => withFamilyOperationContext({ assertCurrent: host.check }, () => read(q)),
    owner
  );
  const recovery = createExpensePlanningDeleteRecovery(host.owner, host.scope, host.native, client, {
    assertCurrent: host.check,
    canDispatch: env.canDispatch,
    fence: host.fence,
    beforeSend: host.beforeSend,
  });
  return {
    ...preparation(host, env, reader, client),
    entries: recovery.entries,
    submit: recovery.submit,
    inspect: recovery.inspect,
    cancel: recovery.cancel,
    withdraw: recovery.withdraw,
    confirm: (entry: OriginalCommandEntry) => confirm(host, repo, env, entry),
    close: host.close,
  };
}

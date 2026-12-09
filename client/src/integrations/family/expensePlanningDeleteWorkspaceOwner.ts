import { parseExpenseScope } from '@family/backend/lib/costs/expenseContract';
import type { ExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import type { ExpensePlanningDeleteOutcome } from '@family/backend/lib/costs/expensePlanningDeleteCommand';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { isNativeApp } from '../../native/platform';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { acquireQueueLock } from '../../sync/queueLock';
import { captureWriteSession } from '../../sync/writeSession';
import { captureExpenseWorkspaceOwner } from './authenticatedExpenseWorkspace';
import { costsQualificationEnabled } from './completeCostsProfile';
import { expensePlanningDeleteFailure } from './expensePlanningDeleteOriginal';
import { expensePlanningDeleteQualificationEnabled } from './expensePlanningDeleteRecovery';
import type { OriginalStayPreparedRefresh } from './originalStayCommandSession';
import type { PlannerReadGuard } from './plannerReadGuard';
import { capturePlanningRemovalRecoveryOwner } from './planningRemovalRecoveryOwner';
import type { FamilyFrontendRepository } from './repository';
import { openTripFileUploadStore } from './tripFileUploadStore';
export type ExpensePlanningDeleteWorkspaceEnvironment = {
  source(): string;
  disposed(): boolean;
  canDispatch(): boolean;
  /** Cold retained recovery only; never author a new request without a ready publication. */
  recovery?: { current(): boolean };
  /** Bind the caller's complete current Trip publication before retaining a decision. */
  beforeRetain(): Promise<void>;
  prepareCurrent?: (
    current: ExpenseFxSnapshot,
    outcome: ExpensePlanningDeleteOutcome,
    guard: PlannerReadGuard
  ) => Promise<OriginalStayPreparedRefresh>;
};
/** Explicit web cohort or local rehearsal; server scope and original ownership remain authoritative. */
export const expensePlanningDeleteWorkspaceQualified = () =>
  costsQualificationEnabled(
    () =>
      expensePlanningDeleteQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_EXPENSE_PLANNING_DELETE_WORKSPACE_QUALIFICATION === 'local-workspace-v2'
  );
export async function capturePlanningDeleteWorkspace(
  repo: FamilyFrontendRepository,
  env: ExpensePlanningDeleteWorkspaceEnvironment,
  selector: number | string
) {
  if (!expensePlanningDeleteWorkspaceQualified() || isNativeApp()) throw expensePlanningDeleteFailure();
  const captured = env.recovery
      ? await capturePlanningRemovalRecoveryOwner(repo, { ...env, recovery: env.recovery }, selector)
      : await captureExpenseWorkspaceOwner(repo, env, selector),
    owner = captureWriteSession(),
    scope = Object.freeze(parseExpenseScope(captured.scope)),
    ids = repo.knownViews()?.ids;
  if (!ids) throw expensePlanningDeleteFailure();
  const native = ids.register('trip', captured.trip);
  let closed = false;
  const check = () => {
    captured.local();
    owner.assertCurrent();
    if (
      closed ||
      env.disposed() ||
      env.source() !== captured.origin ||
      !expensePlanningDeleteWorkspaceQualified() ||
      isNativeApp() ||
      repo.knownViews()?.ids !== ids
    )
      throw expensePlanningDeleteFailure();
  };
  const online = () => {
    check();
    if (isEffectivelyOffline()) throw expensePlanningDeleteFailure();
  };
  const fence = async () => {
    check();
    await captured.fence();
    check();
  };
  const header = async () => {
    online();
    repo.retireTripHeaderRead(captured.trip);
    const row = await withFamilyOperationContext({ assertCurrent: check }, () => repo.tripHeader(captured.trip));
    check();
    if (row.id !== captured.trip || row.family_id !== scope.family_id) throw expensePlanningDeleteFailure();
  };
  const beforeSend = async () => {
    online();
    if (!env.canDispatch()) throw expensePlanningDeleteFailure();
    await fence();
    await header();
    const files = await openTripFileUploadStore(repo, captured.trip);
    check();
    await files.assertSettled();
    await fence();
    if (!env.canDispatch()) throw expensePlanningDeleteFailure();
  };
  const locked = async <T>(mode: LockMode, work: () => Promise<T>, afterFence?: () => void) => {
    online();
    const release = await acquireQueueLock(owner, mode, true);
    try {
      if (!release) throw expensePlanningDeleteFailure();
      await fence();
      const result = await work();
      await fence();
      // Completion may retire the recovery owner, after its final Auth fence and before releasing the lock.
      if (afterFence && afterFence() !== undefined) throw expensePlanningDeleteFailure();
      return result;
    } finally {
      release?.();
    }
  };
  check();
  await fence();
  return {
    ...captured,
    owner,
    scope,
    native,
    check,
    fence,
    header,
    beforeSend,
    locked,
    close: () => {
      closed = true;
    },
  };
}
export type PlanningDeleteWorkspaceOwner = Awaited<ReturnType<typeof capturePlanningDeleteWorkspace>>;

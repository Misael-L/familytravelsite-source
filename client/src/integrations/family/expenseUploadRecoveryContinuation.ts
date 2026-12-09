import { isNativeApp } from '../../native/platform';
import { isEffectivelyOffline } from '../../sync/networkMode';
import { captureWriteSession } from '../../sync/writeSession';
import { createAuthenticatedExpenseBundleWorkspace } from './authenticatedExpenseBundleWorkspace';
import { createAuthenticatedExpenseFxWorkspace } from './authenticatedExpenseFxWorkspace';
import { captureExpenseUploadRecoveryOwner } from './captureExpenseUploadRecoveryOwner';
import { expenseBundleArchiveSnapshot } from './expenseBundleArchive';
import { expenseBundleFailure } from './expenseBundleOriginal';
import { expenseFxArchiveSnapshot } from './expenseFxArchive';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { recoveredExpenseFxUploadOriginal } from './expenseFxUploadHandoffSession';
import type { openExpenseUploadDraftSession } from './expenseUploadDraftSession';
import { recoveredExpenseUploadOriginal } from './expenseUploadHandoffSession';
import type { ExpenseUploadBinding } from './expenseUploadSelectionContract';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import type { PlannerSessionEnvironment } from './plannerSessionContext';
import type { FamilyFrontendRepository } from './repository';

type Action = 'register' | 'prepare';
/** No network on construction/inspection. Each explicit action resolves any
 * existing financial original before fresh admission, using the retained bytes
 * and the existing registration/handoff engines. No financial dispatch API. */
export function createExpenseUploadRecoveryContinuation(
  repo: FamilyFrontendRepository,
  trip: string,
  env: PlannerSessionEnvironment & { expenseFx?: boolean },
  local: ReturnType<typeof openExpenseUploadDraftSession>,
  selected: ExpenseUploadBinding
) {
  const fx = selected.row.original.format === 'family.expense-upload-selection.v2';
  let flight: { action: Action; promise: Promise<void> } | null = null;
  const check = () => {
    captureWriteSession().assertCurrent();
    if (
      !env.current() ||
      isEffectivelyOffline() ||
      (fx && (!env.expenseFx || !expenseFxRecoveryQualificationEnabled() || isNativeApp()))
    )
      throw expenseBundleFailure();
  };
  const action = async (kind: Action) => {
    check();
    const current = await local.read(selected.row.id);
    if (!same(current.row, selected.row)) throw expenseBundleFailure();
    check();
    const before = await (fx ? expenseFxArchiveSnapshot : expenseBundleArchiveSnapshot)(captureWriteSession()),
      native = repo.knownViews()?.ids.register('trip', trip);
    await local.read(selected.row.id);
    check();
    if (native === undefined) throw expenseBundleFailure();
    // A lost preparation reply or another tab may already have retained it.
    // Discovery redirects to financial recovery without rebuilding or sending.
    if ((fx ? recoveredExpenseFxUploadOriginal : recoveredExpenseUploadOriginal)(current, before, native)) return;
    const unbound = await local.inspect();
    if (!unbound || !same(unbound.row, selected.row)) throw expenseBundleFailure();
    if (kind === 'prepare' && unbound.files.some((file) => file.state === 'retained' || !file.result))
      throw expenseBundleFailure();
    check();
    const capture = await captureExpenseUploadRecoveryOwner(repo, trip, env);
    await capture.fence();
    const environment = { source: env.source, disposed: () => !env.current() };
    const workspace = fx
      ? await createAuthenticatedExpenseFxWorkspace(repo, trip, environment, capture)
      : createAuthenticatedExpenseBundleWorkspace(repo, environment, capture);
    if (kind === 'register') await workspace.retainedUploads.register(selected.row.id);
    else await workspace.retainedUploads.prepare(selected.row.id);
    capture.local();
    // The caller re-inspects the recovery panel. Only a later explicit action in
    // financial recovery may submit the retained expense request.
  };
  const run = (kind: Action) => {
    try {
      check();
    } catch (error) {
      return Promise.reject(error);
    }
    if (flight) return flight.action === kind ? flight.promise : Promise.reject(expenseBundleFailure());
    const promise = Promise.resolve().then(() => action(kind)),
      slot = { action: kind, promise };
    flight = slot;
    const done = () => {
      if (flight === slot) flight = null;
    };
    void promise.then(done, done);
    return promise;
  };
  return { register: () => run('register'), prepare: () => run('prepare') };
}

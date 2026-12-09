import { hasReadOnlySession } from '../../db/readOnlySession';
import { prepareOriginalWorkExport } from '../../sync/originalWorkExport';
import { captureReadSession } from '../../sync/readSession';
import { downloadBlob } from '../../utils/fileDownload';
import { expenseBundleFailure } from './expenseBundleOriginal';
import { createPlannerExpenseUploadDraftRecovery } from './plannerExpenseUploadDraftRecovery';
import type { PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerTaskRecovery } from './plannerTaskRecovery';
import type { FamilyFrontendRepository } from './repository';

/** A paused/read-only entry must not construct authenticated writers merely to
 * inspect its own local draft or export its complete original work. */
export function createPlannerReadOnlyOriginalRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  env: PlannerSessionEnvironment,
  uploads: boolean
): PlannerTaskRecovery {
  const owner = captureReadSession(),
    context = repo.captureContext(trip, { revision: false }),
    source = env.source();
  const check = () => {
    owner.assertCurrent();
    context.assertCurrent();
    if (!hasReadOnlySession() || !env.current() || env.source() !== source) throw expenseBundleFailure();
  };
  check();
  const current = () => {
    check();
    return true;
  };
  return {
    ...(uploads ? { expenseUploads: createPlannerExpenseUploadDraftRecovery(repo, trip, { ...env, current }) } : {}),
    async inspect(visible = () => true, signal) {
      check();
      if (!visible() || signal?.aborted) throw expenseBundleFailure();
      return null;
    },
    async export(visible = () => true) {
      check();
      if (!visible()) throw expenseBundleFailure();
      const result = await prepareOriginalWorkExport();
      try {
        result.assertCurrent();
        check();
        if (!visible()) throw expenseBundleFailure();
        downloadBlob(result.blob, result.filename);
      } finally {
        result.dispose();
      }
    },
  };
}

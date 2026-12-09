import { isNativeApp } from '../../native/platform';
import { captureWriteSession } from '../../sync/writeSession';
import { expenseBundleFailure } from './expenseBundleOriginal';
import { expenseBundleRecoveryQualificationEnabled } from './expenseBundleRecovery';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { openExpenseUploadDraftSession } from './expenseUploadDraftSession';
import { createExpenseUploadRecoveryContinuation } from './expenseUploadRecoveryContinuation';
import type { PlannerSessionEnvironment } from './plannerSessionContext';
import type { FamilyFrontendRepository } from './repository';

export type RetainedExpenseUploadDraft = {
  name: string;
  total: string;
  currency: string;
  receipts: number;
  registered: number;
  conversion?: string;
  canWithdraw: boolean;
  check: () => Promise<void>;
  withdraw: () => Promise<void>;
  continueUploads?: () => Promise<void>;
  prepareExpense?: () => Promise<void>;
};
/** Local discovery precedes authenticated recovery. A bound financial original
 * returns null here and remains owned by the financial recovery engine. */
export function createPlannerExpenseUploadDraftRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  env: PlannerSessionEnvironment & { expenseFx?: boolean }
) {
  return {
    async inspect(visible = () => true, signal?: AbortSignal): Promise<RetainedExpenseUploadDraft | null> {
      const current = () =>
        env.current() && visible() && !signal?.aborted && expenseBundleRecoveryQualificationEnabled();
      const local = openExpenseUploadDraftSession(repo, trip, { ...env, current });
      const selection = await local.inspect();
      if (!selection) return null;
      const continuation = createExpenseUploadRecoveryContinuation(repo, trip, { ...env, current }, local, selection);
      let canWithdraw = true;
      try {
        captureWriteSession().assertCurrent();
      } catch {
        canWithdraw = false;
      }
      const fx = selection.row.original.format === 'family.expense-upload-selection.v2',
        rate =
          selection.row.original.format === 'family.expense-upload-selection.v2'
            ? selection.row.original.fx_selection
            : null,
        canContinue = !fx || (!!env.expenseFx && expenseFxRecoveryQualificationEnabled() && !isNativeApp());
      return {
        ...(rate?.mode === 'replace'
          ? { conversion: `1 ${rate.source.currency_code} = ${rate.rate} ${rate.target.currency_code}` }
          : {}),
        name: selection.row.original.desired.name,
        total: selection.row.original.desired.total,
        currency: selection.row.original.targets.currency_code,
        receipts: selection.files.length,
        registered: selection.files.filter((f) => f.state !== 'retained').length,
        canWithdraw,
        ...(canContinue ? { continueUploads: continuation.register, prepareExpense: continuation.prepare } : {}),
        check: async () => {
          const latest = await local.inspect();
          if (!latest || latest.row.id !== selection.row.id || latest.row.originalKey !== selection.row.originalKey)
            throw expenseBundleFailure();
        },
        withdraw: async () => {
          await local.withdraw(selection.row.id);
        },
      };
    },
  };
}

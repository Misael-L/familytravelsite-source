import { parseExpenseFxSnapshot, type ExpenseFxSnapshot } from '@family/backend/lib/costs/expenseFxSnapshot';
import { expenseFxRpc } from '@family/backend/supabase/expenseFxRpc';
import { projectExactExpenses } from './exactExpenseProjection';
import { expenseFxFailure } from './expenseFxOriginal';
import { expenseFxReceipts } from './expenseFxPublication';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { createFamilyExpenseReader } from './expenseRead';
import { receiptFinancials } from './receiptCurrentPublication';
import type { FamilyFrontendRepository } from './repository';
/** Reuse actor/source/layer/Trip/lifetime fences; never call an older read as a fallback. */
export function createFamilyExpenseFxReader(
  repo: FamilyFrontendRepository,
  options: NonNullable<Parameters<typeof createFamilyExpenseReader>[1]> = {}
) {
  return async (selector: number | string, signal?: AbortSignal) => {
    const check = () => {
      if (!expenseFxRecoveryQualificationEnabled()) throw expenseFxFailure();
    };
    check();
    let snapshot: ExpenseFxSnapshot | undefined;
    const read = createFamilyExpenseReader(repo, {
      ...options,
      rpc: async (trip) => {
        check();
        snapshot = parseExpenseFxSnapshot(
          await (options.rpc ? options.rpc(trip) : expenseFxRpc('get_family_expense_snapshot_v3', { p_trip_id: trip }))
        );
        return receiptFinancials(expenseFxReceipts(snapshot));
      },
    });
    const financial = await read(selector, signal);
    check();
    if (!snapshot) throw expenseFxFailure();
    projectExactExpenses(receiptFinancials(expenseFxReceipts(snapshot)), await repo.views());
    const fence = async () => {
      check();
      await financial.fence();
      check();
    };
    await fence();
    return { snapshot, fence };
  };
}

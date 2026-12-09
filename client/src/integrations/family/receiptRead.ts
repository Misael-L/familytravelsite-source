import {
  parseExpenseReceiptSnapshot,
  type ExpenseReceiptSnapshot,
} from '@family/backend/lib/costs/expenseReceiptSnapshot';
import { receiptRpc } from '@family/backend/supabase/receiptRpc';
import { projectExactExpenses } from './exactExpenseProjection';
import { createFamilyExpenseReader } from './expenseRead';
import { receiptFinancials } from './receiptCurrentPublication';
import { receiptFailure } from './receiptOriginal';
import { receiptRecoveryQualificationEnabled } from './receiptRecoverySession';
import type { FamilyFrontendRepository } from './repository';

/** Reuse the current actor/Trip/revision fence, while retaining the complete v2 wire in a per-call closure. */
export function createFamilyReceiptExpenseReader(
  repo: FamilyFrontendRepository,
  options: {
    source?: () => string;
    auth?: NonNullable<Parameters<typeof createFamilyExpenseReader>[1]>['auth'];
    rpc?: (trip: string) => Promise<unknown>;
  } = {}
) {
  return async (selector: number | string, signal?: AbortSignal) => {
    const check = () => {
      if (!receiptRecoveryQualificationEnabled()) throw receiptFailure();
    };
    check();
    let snapshot: ExpenseReceiptSnapshot | undefined;
    const read = createFamilyExpenseReader(repo, {
      ...options,
      rpc: async (trip) => {
        snapshot = parseExpenseReceiptSnapshot(
          await (options.rpc ? options.rpc(trip) : receiptRpc('get_family_expense_snapshot_v2', { p_trip_id: trip }))
        );
        return receiptFinancials(snapshot);
      },
    });
    const financial = await read(selector, signal);
    check();
    if (!snapshot) throw receiptFailure();
    // Preflight exact monetary presentation before a complete publication can replace its saved head.
    projectExactExpenses(receiptFinancials(snapshot), await repo.views());
    const fence = async () => {
      check();
      await financial.fence();
      check();
    };
    await fence();
    return { snapshot, fence };
  };
}

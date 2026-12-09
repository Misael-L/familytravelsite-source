import { parseSettlementSnapshot, type SettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import { expenseFxRpc } from '@family/backend/supabase/expenseFxRpc';
import { isNativeApp } from '../../native/platform';
import { costsQualificationEnabled } from './completeCostsProfile';
import { expenseFxReceipts } from './expenseFxPublication';
import { createFamilyExpenseReader } from './expenseRead';
import { expenseReadQualificationEnabled } from './expenseReadQualification';
import { paymentRecoveryFailure } from './paymentOriginal';
import { paymentRecoveryQualificationEnabled } from './paymentQualification';
import { receiptFinancials } from './receiptCurrentPublication';
import type { FamilyFrontendRepository } from './repository';
/** Complete read capability only; independent of payment/expense command admission. */
export const settlementReadQualificationEnabled = () =>
  costsQualificationEnabled(
    () =>
      paymentRecoveryQualificationEnabled() &&
      expenseReadQualificationEnabled() &&
      import.meta.env.VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION === 'local-complete-v1'
  );
/** One complete server cohort. The temporary v1 shape is solely the existing ownership/read fence. */
export function createFamilySettlementReader(
  repo: FamilyFrontendRepository,
  options: NonNullable<Parameters<typeof createFamilyExpenseReader>[1]> = {}
) {
  return async (selector: number | string, signal?: AbortSignal) => {
    const surface = isNativeApp(),
      check = () => {
        if (!settlementReadQualificationEnabled() || surface !== isNativeApp()) throw paymentRecoveryFailure();
      };
    check();
    let snapshot: SettlementSnapshot | undefined;
    const read = createFamilyExpenseReader(repo, {
      ...options,
      rpc: async (trip) => {
        check();
        snapshot = parseSettlementSnapshot(
          await (options.rpc
            ? options.rpc(trip)
            : expenseFxRpc('get_family_settlement_snapshot_v1', { p_trip_id: trip }))
        );
        return receiptFinancials(expenseFxReceipts(snapshot.expenses));
      },
    });
    const financial = await read(selector, signal);
    check();
    if (!snapshot) throw paymentRecoveryFailure();
    const fence = async () => {
      check();
      await financial.fence();
      check();
    };
    await fence();
    return { snapshot: snapshot.expenses, settlement: snapshot, fence };
  };
}

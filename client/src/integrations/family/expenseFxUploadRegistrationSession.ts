import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { isNativeApp } from '../../native/platform';
import { costsUploadSourceMatches } from './completeCostsProfile';
import { expenseFxFailure } from './expenseFxOriginal';
import { expenseFxRecoveryQualificationEnabled } from './expenseFxQualification';
import { checkedExpenseUploadFxOpening } from './expenseUploadFxOpening';
import {
  ExpenseUploadRegistrationEngine,
  type ExpenseUploadRegistrationEnvironment,
  type ExpenseUploadRegistrationPolicy,
} from './expenseUploadRegistrationEngine';
import type { FamilyFrontendRepository } from './repository';
type Environment = ExpenseUploadRegistrationEnvironment & {
  fxContext: NonNullable<ExpenseUploadRegistrationEnvironment['fxContext']>;
};
/** Explicit web registration of retained FX bytes. No financial preparation,
 * permission from old observations, file confirmation, publication or deletion. */
export class ExpenseFxUploadRegistrationSession extends ExpenseUploadRegistrationEngine {
  constructor(repo: FamilyFrontendRepository, env: Environment) {
    const readFx = env.fxContext;
    const policy: ExpenseUploadRegistrationPolicy = Object.freeze({
      format: 'family.expense-upload-selection.v2',
      supportedFormats: Object.freeze(['family.expense-upload-selection.v1', 'family.expense-upload-selection.v2']),
      legacyNativeAdmission: false,
      eachRequestAdmission: true,
      check: () => {
        if (
          !expenseFxRecoveryQualificationEnabled() ||
          isNativeApp() ||
          !costsUploadSourceMatches(env.source) ||
          typeof readFx !== 'function' ||
          env.fxContext !== readFx
        )
          throw expenseFxFailure();
      },
      async admit({ selection, scope, preflight, check, fence }) {
        const p = selection.row.original;
        if (p.format !== 'family.expense-upload-selection.v2') throw expenseFxFailure();
        const query = { trip_id: scope.trip_id, expense_id: p.expense_id, ...p.targets, publication: p.publication };
        const selected = checkedExpenseUploadFxOpening.selection(p.fx_selection, p.desired, p.currency_minor_unit);
        await fence();
        const value = await withFamilyOperationContext({ assertCurrent: check }, () =>
          readFx({
            trip_id: scope.trip_id,
            expense_id: p.expense_id,
            desired: structuredClone(p.desired),
            selection: selected,
            file_ids: [],
          })
        );
        await fence();
        checkedExpenseUploadFxOpening.context(value, {
          scope,
          query,
          desired: p.desired,
          selection: selected,
          preflight,
        });
      },
    });
    super(repo, env, policy);
  }
}

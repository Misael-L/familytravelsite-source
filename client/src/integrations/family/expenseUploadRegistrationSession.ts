import {
  ExpenseUploadRegistrationEngine,
  type ExpenseUploadRegistrationEnvironment,
} from './expenseUploadRegistrationEngine';
import type { FamilyFrontendRepository } from './repository';
export type { ExpenseUploadRegistrationResult } from './expenseUploadRegistrationEngine';
/** Legacy bundle registration remains v1-only and keeps its existing admission. */
export class ExpenseUploadRegistrationSession extends ExpenseUploadRegistrationEngine {
  constructor(repo: FamilyFrontendRepository, env: ExpenseUploadRegistrationEnvironment) {
    super(
      repo,
      env,
      Object.freeze({
        format: 'family.expense-upload-selection.v1',
        supportedFormats: Object.freeze(['family.expense-upload-selection.v1']),
        legacyNativeAdmission: true,
        eachRequestAdmission: false,
        check: () => {},
      })
    );
  }
}

export class ExpenseFormOpeningIssue extends Error {
  constructor(readonly code: 'currencyRequired' | 'prefillUnsupported' | 'changeDenied' | 'changed') {
    super('Expense form opening refused: ' + code);
  }
}

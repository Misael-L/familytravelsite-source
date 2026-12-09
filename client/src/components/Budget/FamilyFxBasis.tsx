import type { LegacyBudgetItem as BudgetItem } from '../../types';
import { familyFxDescription } from './familyFx';
export function FamilyFxBasis({ expense }: { expense: BudgetItem }) {
  const text = familyFxDescription(expense);
  return text ? (
    <p className="mt-1 text-xs text-content-muted" aria-label="Exchange rate basis">
      {text}
    </p>
  ) : null;
}

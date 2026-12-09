import type { BudgetItem, ExactBudgetItem, LegacyBudgetItem } from '../types';
export function isExactBudgetItem(item: BudgetItem): item is ExactBudgetItem {
  return item.family_exact !== undefined;
}
/** Numeric authoring/ledger code must never interpret the read-only exact shape. */
export function legacyBudgetItem(item: BudgetItem): LegacyBudgetItem {
  if (isExactBudgetItem(item)) throw Error('This expense is currently read only.');
  return item;
}
export function legacyBudgetItems(items: BudgetItem[]): LegacyBudgetItem[] {
  if (items.every((item): item is LegacyBudgetItem => !isExactBudgetItem(item))) return items;
  throw Error('This expense is currently read only.');
}
/** Decimal arithmetic for presentation only. No float, catalog guessing or FX lookup. */
export function sumDecimalAmounts(values: readonly string[]): string {
  const parts = values.map((value) => {
    if (!/^-?\d+(?:\.\d+)?$/.test(value) || value.length > 120) throw Error('Invalid exact decimal');
    const negative = value.startsWith('-'),
      [whole, fraction = ''] = (negative ? value.slice(1) : value).split('.');
    return { negative, whole, fraction };
  });
  const scale = Math.max(0, ...parts.map((p) => p.fraction.length));
  const total = parts.reduce(
    (sum, p) => sum + (p.negative ? -1n : 1n) * BigInt(p.whole + p.fraction.padEnd(scale, '0')),
    0n
  );
  const digits = (total < 0n ? -total : total).toString().padStart(scale + 1, '0');
  return (total < 0n ? '-' : '') + (scale ? digits.slice(0, -scale) + '.' + digits.slice(-scale) : digits);
}

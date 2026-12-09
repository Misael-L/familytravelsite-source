import { minorToDecimal } from '@family/backend/lib/costs/exactMoney';
import { convertExpenseFxMinor } from '@family/backend/lib/costs/expenseFxFact';
import { parseSettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import { COST_CATEGORIES, costCategoryOf } from '@trek/shared';
import type { ReceiptFile } from '../../integrations/family/receiptCurrentPublication';
import { projectSettlementExpenses } from '../../integrations/family/settlementProjection';
import type { FamilyCostsPublication } from '../../integrations/family/settlementPublication';
import type { FamilyViews } from '../../integrations/family/views';
import type { ExactBudgetItem } from '../../types';
export type CostsReadFilters = { query: string; owner: 'all' | 'mine' | 'owed'; category: string; day: string };
export const emptyCostsReadFilters = (): CostsReadFilters => ({ query: '', owner: 'all', category: '', day: '' });
export type ExactCostsReadModel = ReturnType<typeof exactCostsReadModel>;
export function exactCostsReadModel(
  publication: FamilyCostsPublication,
  views: FamilyViews,
  files: readonly ReceiptFile[]
) {
  const snapshot = parseSettlementSnapshot(publication.snapshot),
    rows = projectSettlementExpenses(snapshot.expenses, views, files),
    names = new Map([...publication.roster, ...publication.people].map((p) => [p.person_id, p.name]));
  const person = (id: string) => names.get(id) ?? 'Traveler';
  return { snapshot, rows, person };
}
const dayMatches = (date: string | null, day: string) => !day || (day === 'undated' ? date === null : date === day);
const sum = (values: readonly string[]) => values.reduce((n, v) => n + BigInt(v), 0n);
export function filterExactCosts(model: ExactCostsReadModel, filter: CostsReadFilters) {
  const actor = model.snapshot.scope.person_id,
    q = filter.query.trim().normalize('NFKC').toLowerCase();
  const rows = model.rows.filter((row) => {
    const s = row.family_exact.state,
      paid = sum(s.payers.filter((p) => p.person_id === actor).map((p) => p.amount_minor)),
      share = sum(s.shares.filter((p) => p.person_id === actor).map((p) => p.effective_minor));
    if (filter.owner === 'mine' && paid <= 0n) return false;
    if (filter.owner === 'owed' && (!s.payers.length || paid - share <= 0n)) return false;
    if (filter.category && (costCategoryOf(s.category) ?? 'other') !== filter.category) return false;
    if (!dayMatches(s.expense_date, filter.day)) return false;
    return (
      !q ||
      [s.name, s.note ?? '', ...(row.receipts ?? []).map((r) => r.original_name)]
        .join('\n')
        .normalize('NFKC')
        .toLowerCase()
        .includes(q)
    );
  });
  // TREK hides transfers for text/category/owed filters; mine keeps either endpoint.
  const payments = model.snapshot.payments.filter(
    (p) =>
      !q &&
      !filter.category &&
      filter.owner !== 'owed' &&
      (filter.owner !== 'mine' || p.from_person_id === actor || p.to_person_id === actor) &&
      dayMatches(p.settled_on, filter.day)
  );
  return { rows, payments };
}
export function exactCostsDays(model: ExactCostsReadModel) {
  const values = [
    ...model.rows.map((r) => r.expense_date ?? null),
    ...model.snapshot.payments.map((p) => p.settled_on),
  ];
  return [...new Set(values.filter((d): d is string => d !== null))]
    .sort()
    .concat(values.includes(null) ? ['undated'] : []);
}
export function exactSourceTotals(rows: readonly ExactBudgetItem[]) {
  const totals = new Map<string, { minor: bigint; unit: number }>();
  for (const row of rows) {
    const s = row.family_exact.state,
      old = totals.get(s.currency_code),
      unit = Math.max(old?.unit ?? 0, s.currency_minor_unit);
    totals.set(s.currency_code, {
      unit,
      minor:
        (old ? old.minor * 10n ** BigInt(unit - old.unit) : 0n) +
        BigInt(s.total_minor) * 10n ** BigInt(unit - s.currency_minor_unit),
    });
  }
  return [...totals]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, { minor, unit }]) => ({ currency, amount: minorToDecimal(minor.toString(), unit) }));
}
/** Ledger order is independent of locale, display IDs, source order and collapsed groups. */
export function exactCostsTableGroups(rows: readonly ExactBudgetItem[]) {
  return COST_CATEGORIES.map((category) => {
    const entries = rows
      .filter((row) => (costCategoryOf(row.category) ?? 'other') === category)
      .sort((a, b) => {
        const left = a.expense_date ?? null,
          right = b.expense_date ?? null;
        const order = left === right ? 0 : left === null ? 1 : right === null ? -1 : left < right ? -1 : 1;
        return order || a.family_exact.state.id.localeCompare(b.family_exact.state.id);
      });
    return { category, rows: entries, totals: exactSourceTotals(entries) };
  }).filter((group) => group.rows.length > 0);
}
export function recordedCostsConversion(row: ExactBudgetItem) {
  const { fx, state } = row.family_exact;
  try {
    if (!fx.target) return null;
    const value = convertExpenseFxMinor(state.total_minor, fx);
    return {
      amount: minorToDecimal(value.amount_minor, value.minor_unit),
      currency: value.currency_code,
      rate: fx.rate,
    };
  } catch {
    return null;
  }
}
const csvText = (value: string) => {
  const safe = /^\s*[=+\-@]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replace(/"/g, '""') + '"';
};
const csvNumber = (value: string) => {
  if (!/^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(value)) throw Error('Exact CSV amount required');
  return '"' + value + '"';
};
/** All saved expenses, independent of UI filters. Decimal bytes are never converted to Number or live FX. */
export function buildExactCostsCsv(model: ExactCostsReadModel) {
  const header = [
    'Date',
    'Name',
    'Category',
    'Amount',
    'Currency',
    'Converted amount',
    'Converted currency',
    'Recorded rate',
    'Conversion',
    'Note',
    'Payers',
    'Participants',
    'Receipts',
  ];
  const rows = [header.map(csvText).join(';')];
  for (const row of [...model.rows].sort(
    (a, b) =>
      (a.expense_date ?? '').localeCompare(b.expense_date ?? '') ||
      a.family_exact.state.id.localeCompare(b.family_exact.state.id)
  )) {
    const s = row.family_exact.state,
      c = recordedCostsConversion(row);
    rows.push(
      [
        csvText(s.expense_date ?? ''),
        csvText(s.name),
        csvText(s.category),
        csvNumber(minorToDecimal(s.total_minor, s.currency_minor_unit)),
        csvText(s.currency_code),
        c ? csvNumber(c.amount) : csvText(''),
        csvText(c?.currency ?? ''),
        c ? csvNumber(c.rate) : csvText(''),
        csvText(c ? 'Recorded' : 'Unavailable'),
        csvText(s.note ?? ''),
        csvText(
          s.payers
            .map(
              (p) =>
                model.person(p.person_id) +
                ': ' +
                minorToDecimal(p.amount_minor, s.currency_minor_unit) +
                ' ' +
                s.currency_code
            )
            .join(' | ')
        ),
        csvText(
          s.shares
            .map(
              (p) =>
                model.person(p.person_id) +
                ': ' +
                minorToDecimal(p.effective_minor, s.currency_minor_unit) +
                ' ' +
                s.currency_code
            )
            .join(' | ')
        ),
        csvText((row.receipts ?? []).map((r) => r.original_name).join(' | ')),
      ].join(';')
    );
  }
  return '\uFEFF' + rows.join('\r\n') + '\r\n';
}

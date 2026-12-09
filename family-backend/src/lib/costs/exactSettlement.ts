import { boundedMinor, currencyUnit, recordedRate } from "./exactMoney";
import { expenseId, type ExpenseScope } from "./expenseContract";
import {
  convertExpenseFxMinor,
  parseExpenseFxFact,
  type ExpenseFxFact,
} from "./expenseFxFact";
import { parseExpenseFxSnapshot } from "./expenseFxSnapshot";

type Currency = Readonly<{ currency_code: string; minor_unit: number }>;
export type ExactSettlementPart = Readonly<{
  person_id: string;
  amount_minor: string;
}>;
export type ExactSettlementTransfer = Readonly<{
  from_person_id: string;
  to_person_id: string;
  amount_minor: string;
}>;
function requireValue(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
function checkedCurrency(value: Currency): Currency {
  requireValue(
    value &&
      typeof value.currency_code === "string" &&
      /^[A-Z]{3}$/.test(value.currency_code),
    "Exact settlement currency required",
  );
  currencyUnit(value.minor_unit);
  return Object.freeze({
    currency_code: value.currency_code,
    minor_unit: value.minor_unit,
  });
}
function exact(value: bigint) {
  const result = value.toString();
  boundedMinor(result);
  return result;
}
function parts(value: readonly ExactSettlementPart[], limit: number) {
  requireValue(
    Array.isArray(value) && value.length <= limit,
    "Settlement participant bound exceeded",
  );
  const ids = new Set<string>();
  return value.map((part) => {
    const id = expenseId(part.person_id);
    requireValue(!ids.has(id), "Duplicate settlement participant");
    ids.add(id);
    return { person_id: id, amount: boundedMinor(part.amount_minor) };
  });
}
/**
 * Convert the header once, then distribute the signed rounding remainder.
 * Truncation and remainder ranking are symmetric for refunds. UUID ties are
 * stable regardless of incoming order. Both sides of an expense use the same
 * converted header: rounding every payer/share independently cannot balance.
 */
export function convertSettlementParts(
  totalMinor: string,
  values: readonly ExactSettlementPart[],
  value: ExpenseFxFact,
): readonly ExactSettlementPart[] {
  const fact = parseExpenseFxFact(value),
    sourceTotal = boundedMinor(totalMinor);
  requireValue(
    fact.provenance.kind !== "legacy_unknown" &&
      fact.target !== null &&
      fact.rate !== null,
    "Historical payment FX is unknown",
  );
  const checked = parts(values, 128);
  requireValue(
    checked.length > 0 &&
      checked.reduce((sum, p) => sum + p.amount, 0n) === sourceTotal,
    "Settlement components do not cover the recorded header",
  );
  const targetTotal = boundedMinor(
    convertExpenseFxMinor(totalMinor, fact).amount_minor,
  );
  const [whole, fraction = ""] = recordedRate(fact.rate).split(".");
  const rate = BigInt(whole + fraction.slice(0, 8).padEnd(8, "0"));
  const factor = rate * 10n ** BigInt(fact.target.minor_unit);
  const divisor = 100000000n * 10n ** BigInt(fact.source.minor_unit);
  const converted = checked.map((p) => {
    const numerator = p.amount * factor;
    return {
      person_id: p.person_id,
      amount: numerator / divisor,
      remainder: numerator % divisor,
    };
  });
  const delta = targetTotal - converted.reduce((sum, p) => sum + p.amount, 0n);
  const sign = delta < 0n ? -1n : 1n,
    count = delta * sign;
  const ranked = converted
    .filter((p) => p.remainder * sign > 0n)
    .sort((a, b) => {
      const difference = (b.remainder - a.remainder) * sign;
      return difference < 0n
        ? -1
        : difference > 0n
          ? 1
          : a.person_id < b.person_id
            ? -1
            : 1;
    });
  requireValue(
    count <= BigInt(ranked.length),
    "Settlement rounding cannot be reconciled",
  );
  // The count is bounded by the validated 128 participants, never a money value.
  for (let i = 0; i < Number(count); i++) ranked[i].amount += sign;
  requireValue(
    converted.reduce((sum, p) => sum + p.amount, 0n) === targetTotal,
    "Converted settlement components are unbalanced",
  );
  return Object.freeze(
    converted
      .sort((a, b) => (a.person_id < b.person_id ? -1 : 1))
      .map((p) =>
        Object.freeze({
          person_id: p.person_id,
          amount_minor: exact(p.amount),
        }),
      ),
  );
}

export type ExpenseSettlementBasis = Readonly<
  {
    format: "family.expense-settlement-basis.v1";
    scope: ExpenseScope;
    trip_revision: number;
    collection_revision: string;
    currency: Currency;
    includes_payments: false;
  } & (
    | {
        status: "unavailable";
        reasons: readonly Readonly<{
          expense_id: string;
          reason:
            | "unknown_fx"
            | "different_frozen_target"
            | "paid_without_participants";
        }>[];
        money: null;
      }
    | {
        status: "known";
        reasons: readonly [];
        money: Readonly<{
          projected_minor: string;
          planned_minor: string;
          funded_minor: string;
          balances: readonly ExactSettlementPart[];
        }>;
      }
  )
>;
/**
 * Complete expense cohort BEFORE recorded payments. This is a private arithmetic
 * building block, not a settlement reader, payment authorization or a promise
 * that debts are current. A coherent payment cohort must be netted before any
 * suggestions or commands are published. No network/live FX/legacy fallback.
 *
 * The current aggregate contract deliberately accepts full funding or no
 * funding. Partial expense funding is rejected by its parser, not invented.
 */
export function calculateExpenseSettlementBasis(
  value: unknown,
  target: Currency,
): ExpenseSettlementBasis {
  const snapshot = parseExpenseFxSnapshot(value),
    currency = checkedCurrency(target);
  const common = {
    format: "family.expense-settlement-basis.v1" as const,
    scope: snapshot.scope,
    trip_revision: snapshot.trip_revision,
    collection_revision: snapshot.collection_revision,
    currency,
    includes_payments: false as const,
  };
  const reasons: {
    expense_id: string;
    reason:
      "unknown_fx" | "different_frozen_target" | "paid_without_participants";
  }[] = [];
  const balances = new Map<string, bigint>();
  let projected = 0n,
    planned = 0n,
    funded = 0n;
  for (const { state, fx } of snapshot.entries) {
    if (fx.provenance.kind === "legacy_unknown" || fx.target === null) {
      reasons.push({ expense_id: state.id, reason: "unknown_fx" });
      continue;
    }
    if (
      fx.target.currency_code !== currency.currency_code ||
      fx.target.minor_unit !== currency.minor_unit
    ) {
      reasons.push({ expense_id: state.id, reason: "different_frozen_target" });
      continue;
    }
    const total = boundedMinor(
      convertExpenseFxMinor(state.total_minor, fx).amount_minor,
    );
    projected += total;
    if (!state.payers.length) {
      planned += total;
      continue;
    }
    if (!state.shares.length) {
      reasons.push({
        expense_id: state.id,
        reason: "paid_without_participants",
      });
      continue;
    }
    funded += total;
    const payers = convertSettlementParts(state.total_minor, state.payers, fx);
    const shares = convertSettlementParts(
      state.total_minor,
      state.shares.map((s) => ({
        person_id: s.person_id,
        amount_minor: s.effective_minor,
      })),
      fx,
    );
    for (const [sign, group] of [
      [1n, payers],
      [-1n, shares],
    ] as const) {
      for (const part of group)
        balances.set(
          part.person_id,
          (balances.get(part.person_id) ?? 0n) +
            sign * boundedMinor(part.amount_minor),
        );
    }
  }
  if (reasons.length)
    return Object.freeze({
      ...common,
      status: "unavailable",
      reasons: Object.freeze(reasons.map((r) => Object.freeze(r))),
      money: null,
    });
  requireValue(
    [...balances.values()].reduce((sum, n) => sum + n, 0n) === 0n,
    "Expense settlement basis does not balance",
  );
  return Object.freeze({
    ...common,
    status: "known",
    reasons: Object.freeze([]) as readonly [],
    money: Object.freeze({
      projected_minor: exact(projected),
      planned_minor: exact(planned),
      funded_minor: exact(funded),
      balances: Object.freeze(
        [...balances]
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([person_id, amount]) =>
            Object.freeze({ person_id, amount_minor: exact(amount) }),
          ),
      ),
    }),
  });
}
/** Deterministic exact matching. Pure arithmetic only; one minor unit is payable. */
export function calculateSettlementTransfers(
  values: readonly ExactSettlementPart[],
): readonly ExactSettlementTransfer[] {
  const checked = parts(values, 20000);
  requireValue(
    checked.reduce((sum, p) => sum + p.amount, 0n) === 0n,
    "Settlement balances must sum to zero",
  );
  const order = (
    a: { person_id: string; amount: bigint },
    b: { person_id: string; amount: bigint },
  ) =>
    a.amount > b.amount
      ? -1
      : a.amount < b.amount
        ? 1
        : a.person_id < b.person_id
          ? -1
          : 1;
  const debtors = checked
    .filter((p) => p.amount < 0n)
    .map((p) => ({ ...p, amount: -p.amount }))
    .sort(order);
  const creditors = checked
    .filter((p) => p.amount > 0n)
    .map((p) => ({ ...p }))
    .sort(order);
  let d = 0,
    c = 0;
  const flows: ExactSettlementTransfer[] = [];
  while (d < debtors.length && c < creditors.length) {
    const from = debtors[d],
      to = creditors[c],
      amount = from.amount < to.amount ? from.amount : to.amount;
    flows.push(
      Object.freeze({
        from_person_id: from.person_id,
        to_person_id: to.person_id,
        amount_minor: exact(amount),
      }),
    );
    from.amount -= amount;
    to.amount -= amount;
    if (from.amount === 0n) d++;
    if (to.amount === 0n) c++;
  }
  requireValue(
    d === debtors.length && c === creditors.length,
    "Settlement matching left an unmatched balance",
  );
  return Object.freeze(flows);
}

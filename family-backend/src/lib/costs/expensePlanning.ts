import { boundedMinor, currencyUnit, minorToDecimal } from "./exactMoney";
import { expenseId } from "./expenseContract";

export const maxPlanningCount = 2147483647;
export type ExpensePlanningDesired = {
  format: "family.expense-planning-desired.v1";
  person_count: number | null;
  day_count: number | null;
};
export type ExpensePlanningState = {
  format: "family.expense-planning-state.v1";
  expense_id: string;
  planning_revision: string;
  desired: ExpensePlanningDesired;
};
function shape(
  value: unknown,
  fields: readonly string[],
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Exact planning object required");
  const row = value as Record<string, unknown>;
  if (
    Object.keys(row).length !== fields.length ||
    fields.some((key) => !Object.prototype.hasOwnProperty.call(row, key))
  )
    throw Error("Exact planning fields required");
  return row;
}
function count(value: unknown): number | null {
  if (value === null) return null;
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value <= 0 ||
    value > maxPlanningCount
  )
    throw Error("Positive whole planning count or null required");
  return value;
}
export function parseExpensePlanningDesired(
  value: unknown,
): ExpensePlanningDesired {
  const row = shape(value, ["format", "person_count", "day_count"]);
  if (row.format !== "family.expense-planning-desired.v1")
    throw Error("Exact planning format required");
  return {
    format: row.format,
    person_count: count(row.person_count),
    day_count: count(row.day_count),
  };
}
export function parseExpensePlanningState(
  value: unknown,
): ExpensePlanningState {
  const row = shape(value, [
    "format",
    "expense_id",
    "planning_revision",
    "desired",
  ]);
  if (
    row.format !== "family.expense-planning-state.v1" ||
    typeof row.planning_revision !== "string" ||
    !/^(0|[1-9][0-9]*)$/.test(row.planning_revision) ||
    row.planning_revision.length > 19 ||
    BigInt(row.planning_revision) > 9223372036854775807n
  )
    throw Error("Exact planning clock required");
  const desired = parseExpensePlanningDesired(row.desired);
  if (
    row.planning_revision === "0" &&
    (desired.person_count !== null || desired.day_count !== null)
  )
    throw Error("Unwritten planning clock cannot carry counts");
  return {
    format: row.format,
    expense_id: expenseId(row.expense_id),
    planning_revision: row.planning_revision,
    desired,
  };
}
/** Strict editor input. Empty means unspecified; decimals, exponents and trailing text are never truncated. */
export function planningCountInput(value: string): number | null {
  const input = value.trim();
  if (!input) return null;
  if (!/^[1-9][0-9]{0,9}$/.test(input))
    throw Error("Positive whole planning count required");
  return count(Number(input));
}
/** Derived display estimates, rounded half away from zero at the saved currency's precision.
 * These never replace real financial allocations and grant no read/write/replay authority.
 */
export function expensePlanningMetrics(
  totalMinor: string,
  unit: number,
  basis: ExpensePlanningDesired,
  split: "unallocated" | "equal" | "custom" | "ticket",
) {
  const total = boundedMinor(totalMinor),
    precision = currencyUnit(unit),
    desired = parseExpensePlanningDesired(basis);
  if (!["unallocated", "equal", "custom", "ticket"].includes(split))
    throw Error("Exact expense split required");
  const divide = (denominator: bigint) => {
    const absolute = total < 0n ? -total : total;
    const rounded =
      absolute / denominator +
      ((absolute % denominator) * 2n >= denominator ? 1n : 0n);
    return minorToDecimal(
      (total < 0n ? -rounded : rounded).toString(),
      precision,
    );
  };
  const persons =
    desired.person_count === null ? null : BigInt(desired.person_count);
  const days = desired.day_count === null ? null : BigInt(desired.day_count);
  const perPerson = split === "unallocated" || split === "equal";
  return {
    per_person: perPerson && persons !== null ? divide(persons) : null,
    per_day: days !== null ? divide(days) : null,
    per_person_day:
      perPerson && persons !== null && days !== null
        ? divide(persons * days)
        : null,
  };
}

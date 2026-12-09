import { describe, expect, it } from "vitest";
import {
  expensePlanningMetrics,
  parseExpensePlanningDesired,
  parseExpensePlanningState,
  planningCountInput,
  type ExpensePlanningDesired,
} from "../src/lib/costs/expensePlanning";
const desired = (
  person_count: number | null = 2,
  day_count: number | null = 3,
): ExpensePlanningDesired => ({
  format: "family.expense-planning-desired.v1",
  person_count,
  day_count,
});
const state = (revision = "1") => ({
  format: "family.expense-planning-state.v1",
  expense_id: "f0285000-0000-4000-8000-000000000001",
  planning_revision: revision,
  desired: desired(),
});
describe("independent planning basis", () => {
  it("keeps optional assumptions separate and returns owned parsed objects", () => {
    const source = state();
    const parsed = parseExpensePlanningState(source);
    source.desired.person_count = 8;
    expect(parsed.desired).toEqual(desired());
    expect(parseExpensePlanningDesired(desired(null, null))).toEqual(
      desired(null, null),
    );
    expect(
      parseExpensePlanningState({ ...state("0"), desired: desired(null, null) })
        .planning_revision,
    ).toBe("0");
    expect(
      parseExpensePlanningState({ ...state("9"), desired: desired(null, null) })
        .planning_revision,
    ).toBe("9");
  });
  it.each([0, -1, 1.5, NaN, Infinity, 2147483648, "2", true, undefined])(
    "refuses invalid or coerced count %s",
    (value) => {
      expect(() =>
        parseExpensePlanningDesired({ ...desired(), person_count: value }),
      ).toThrow();
    },
  );
  it.each(["-1", "01", "1.0", "1e2", "9223372036854775808", 1, null])(
    "refuses noncanonical clock %s",
    (revision) => {
      expect(() =>
        parseExpensePlanningState({ ...state(), planning_revision: revision }),
      ).toThrow();
    },
  );
  it("does not infer defaults or admit extra business/authority fields", () => {
    expect(() =>
      parseExpensePlanningDesired({
        format: "family.expense-planning-desired.v1",
        person_count: 2,
      }),
    ).toThrow();
    expect(() =>
      parseExpensePlanningDesired({
        ...desired(),
        scope: { user_id: "forged" },
      }),
    ).toThrow();
    expect(() => parseExpensePlanningState(state("0"))).toThrow();
    expect(() =>
      parseExpensePlanningState({ ...state(), expense_id: 1 }),
    ).toThrow();
  });
  it.each(["", "   ", "2", " 2147483647 "])(
    "parses whole editor input %j",
    (input) => {
      expect(planningCountInput(input)).toBe(
        input.trim() ? Number(input) : null,
      );
    },
  );
  it.each(["1.9", "1e3", "2days", "0", "-2", "01", "+2", "2147483648", "١٢"])(
    "does not truncate or coerce editor input %j",
    (input) => {
      expect(() => planningCountInput(input)).toThrow();
    },
  );
});
describe("exact planning estimates", () => {
  it.each([
    ["1001", 2, 2, 3, "5.01", "3.34", "1.67"],
    ["-1001", 2, 2, 3, "-5.01", "-3.34", "-1.67"],
    [
      "9007199254740993",
      2,
      2,
      1,
      "45035996273704.97",
      "90071992547409.93",
      "45035996273704.97",
    ],
    [
      "-9223372036854775808",
      2,
      1,
      1,
      "-92233720368547758.08",
      "-92233720368547758.08",
      "-92233720368547758.08",
    ],
    ["1001", 3, 2, 3, "0.501", "0.334", "0.167"],
    ["1", 0, 2, 2, "1", "1", "0"],
    ["-1", 0, 2, 2, "-1", "-1", "0"],
    ["0", 4, 2, 3, "0.0000", "0.0000", "0.0000"],
  ])(
    "derives saved minor units %s/%s without binary money",
    (minor, unit, persons, days, person, day, both) => {
      expect(
        expensePlanningMetrics(
          minor as string,
          unit as number,
          desired(persons as number, days as number),
          "equal",
        ),
      ).toEqual({ per_person: person, per_day: day, per_person_day: both });
    },
  );
  it("preserves the full large count product instead of multiplying floating-point denominators", () => {
    expect(
      expensePlanningMetrics(
        "9223372036854775807",
        0,
        desired(2147483647, 2147483647),
        "unallocated",
      ),
    ).toEqual({
      per_person: "4294967298",
      per_day: "4294967298",
      per_person_day: "2",
    });
  });
  it("keeps unknown denominators unknown without using people or calendar defaults", () => {
    expect(
      expensePlanningMetrics("1001", 2, desired(null, null), "equal"),
    ).toEqual({ per_person: null, per_day: null, per_person_day: null });
    expect(
      expensePlanningMetrics("1001", 2, desired(null, 3), "equal"),
    ).toEqual({ per_person: null, per_day: "3.34", per_person_day: null });
  });
  it.each(["custom", "ticket"] as const)(
    "does not present a uniform share for a %s split",
    (split) => {
      expect(expensePlanningMetrics("1001", 2, desired(2, 3), split)).toEqual({
        per_person: null,
        per_day: "3.34",
        per_person_day: null,
      });
    },
  );
  it("validates the financial inputs without granting an executable command", () => {
    expect(() =>
      expensePlanningMetrics("1.00", 2, desired(), "equal"),
    ).toThrow();
    expect(() =>
      expensePlanningMetrics("100", 5, desired(), "equal"),
    ).toThrow();
    expect(() =>
      expensePlanningMetrics("100", 2, desired(), "other" as never),
    ).toThrow();
  });
});

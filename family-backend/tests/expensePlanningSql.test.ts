import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import fixture from "./expensePlanningSqlFixture.json";
import {
  expensePlanningMetrics,
  parseExpensePlanningState,
} from "../src/lib/costs/expensePlanning";
it("requires actual closed schema285 SQL provenance bound to this migration", () => {
  expect(fixture.format).toBe("family.expense-planning285-sql.v1");
  expect(fixture.complete && fixture.synthetic_only).toBe(true);
  expect(fixture.schema).toBe(285);
  expect(fixture.checks_count).toBe(40);
  const source = readFileSync(
    resolve(
      import.meta.dirname,
      "../../supabase/migrations/20261207201731_family_expense_planning_basis.sql",
    ),
  );
  expect(createHash("sha256").update(source).digest("hex")).toBe(
    fixture.source_migration_sha256,
  );
});
it("reads absent, same-transaction ABA, cleared and maximum counts from PostgreSQL without defaults or revision loss", () => {
  const states = Object.fromEntries(
    Object.entries(fixture.states).map(([key, value]) => [
      key,
      parseExpensePlanningState(value),
    ]),
  );
  expect(
    Object.fromEntries(
      Object.entries(states).map(([key, value]) => [
        key,
        value.planning_revision,
      ]),
    ),
  ).toEqual({
    initial: "0",
    first: "1",
    after_ABA: "3",
    cleared: "4",
    maximum: "5",
  });
  expect(states.initial.desired.person_count).toBeNull();
  expect(states.cleared.desired.day_count).toBeNull();
  expect(
    BigInt(states.maximum.desired.person_count ?? -1) *
      BigInt(states.maximum.desired.day_count ?? -1),
  ).toBe(4611686014132420609n);
});
it("uses recorded SQL assumptions for exact estimates and keeps cleared assumptions unknown", () => {
  const first = parseExpensePlanningState(fixture.states.first);
  expect(
    expensePlanningMetrics("9007199254740993", 2, first.desired, "equal"),
  ).toEqual({
    per_person: "45035996273704.97",
    per_day: "30023997515803.31",
    per_person_day: "15011998757901.66",
  });
  expect(
    expensePlanningMetrics(
      "9007199254740993",
      2,
      parseExpensePlanningState(fixture.states.cleared).desired,
      "equal",
    ),
  ).toEqual({ per_person: null, per_day: null, per_person_day: null });
});

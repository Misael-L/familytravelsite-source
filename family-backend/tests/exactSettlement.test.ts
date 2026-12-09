import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fixture from "./expenseFxObservationSqlFixture.json";
import { parseExpenseFxSnapshot } from "../src/lib/costs/expenseFxSnapshot";
import {
  calculateExpenseSettlementBasis,
  calculateSettlementTransfers,
  convertSettlementParts,
} from "../src/lib/costs/exactSettlement";
import type { ExpenseFxFact } from "../src/lib/costs/expenseFxFact";
const records: typeof fixture.records = process.env
  .FAMILY_FX_OBSERVATION_SQL_FIXTURE
  ? JSON.parse(
      readFileSync(process.env.FAMILY_FX_OBSERVATION_SQL_FIXTURE, "utf8"),
    ).records
  : fixture.records;
const id = (n: number) =>
  "bb04d100-0000-4000-8000-" + n.toString().padStart(12, "0");
const USD = { currency_code: "USD", minor_unit: 2 };
function fx(
  source = { currency_code: "EUR", minor_unit: 2 },
  target = USD,
  rate = "1.25",
): ExpenseFxFact {
  const fact = structuredClone(
    records.manual_snapshot.entries[0].fx,
  ) as ExpenseFxFact;
  return { ...fact, source, target, rate } as ExpenseFxFact;
}
const part = (n: number, amount: string) => ({
  person_id: id(n),
  amount_minor: amount,
});
function snapshot(amounts: string[], paid = true) {
  const value = structuredClone(records.manual_snapshot) as any;
  value.entries = amounts.map((amount, i) => {
    const entry = structuredClone(records.manual_snapshot.entries[0]) as any;
    entry.state.id = entry.fx.expense_id = id(100 + i);
    entry.state.total_minor = amount;
    entry.state.shares = [
      { person_id: id(1), amount_minor: amount, effective_minor: amount },
    ];
    entry.state.split_mode = "custom";
    entry.state.payers = paid ? [part(2, amount)] : [];
    return entry;
  });
  value.counts = {
    expenses: amounts.length,
    fx_facts: amounts.length,
    shares: amounts.length,
    payers: paid ? amounts.length : 0,
    items: 0,
    item_participants: 0,
    receipts: 0,
  };
  value.receipts = [];
  return value;
}
function known(value: unknown, target = USD) {
  const basis = calculateExpenseSettlementBasis(value, target);
  expect(basis.status).toBe("known");
  if (basis.status !== "known") throw Error("Expected known basis");
  return basis;
}
describe("exact expense settlement basis, before the payment cohort", () => {
  it("reads the genuine frozen PostgreSQL expense cohort without inverse-rate conversion", () => {
    const s = parseExpenseFxSnapshot(records.manual_snapshot),
      basis = known(s);
    expect(basis.money.projected_minor).toBe("1251");
    expect(basis.money.balances.every((p) => p.amount_minor === "0")).toBe(
      true,
    );
    expect(basis.includes_payments).toBe(false);
    expect(basis.scope).toEqual(s.scope);
  });
  it("EUR12.34 and EUR0.30 at 1.25 USD/EUR reconcile to USD15.81", () => {
    const basis = known(snapshot(["1234", "30"]));
    expect(basis.money).toMatchObject({
      projected_minor: "1581",
      funded_minor: "1581",
      planned_minor: "0",
    });
    expect(basis.money.balances).toEqual([part(1, "-1581"), part(2, "1581")]);
    expect(calculateSettlementTransfers(basis.money.balances)).toEqual([
      { from_person_id: id(1), to_person_id: id(2), amount_minor: "1581" },
    ]);
  });
  it("planned costs do not become payable internal debts", () => {
    const basis = known(snapshot(["1234", "30"], false));
    expect(basis.money).toEqual({
      projected_minor: "1581",
      funded_minor: "0",
      planned_minor: "1581",
      balances: [],
    });
  });
  it("rejects partly funded expenses under the current normalized contract", () => {
    const s = snapshot(["100"]);
    s.entries[0].state.payers[0].amount_minor = "50";
    expect(() => calculateExpenseSettlementBasis(s, USD)).toThrow();
  });
  it("does not silently skip negative refund payers", () => {
    const basis = known(snapshot(["-1234", "-30"]));
    expect(basis.money).toMatchObject({
      projected_minor: "-1581",
      funded_minor: "-1581",
    });
    expect(basis.money.balances).toEqual([part(1, "1581"), part(2, "-1581")]);
    expect(calculateSettlementTransfers(basis.money.balances)).toEqual([
      { from_person_id: id(2), to_person_id: id(1), amount_minor: "1581" },
    ]);
  });
  it("keeps the complete cohort unavailable when a legacy fact is unknown", () => {
    const basis = calculateExpenseSettlementBasis(records.legacy_snapshot, USD);
    expect(basis).toMatchObject({
      status: "unavailable",
      money: null,
      reasons: [{ reason: "unknown_fx" }],
    });
  });
  it.each([
    { currency_code: "EUR", minor_unit: 2 },
    { currency_code: "USD", minor_unit: 3 },
  ])("never reinterprets a frozen target as %j", (target) => {
    expect(
      calculateExpenseSettlementBasis(records.manual_snapshot, target),
    ).toMatchObject({
      status: "unavailable",
      money: null,
      reasons: [{ reason: "different_frozen_target" }],
    });
  });
  it("refuses to silently net paid expenses with no assigned shares", () => {
    const s = snapshot(["100"]);
    s.entries[0].state.split_mode = "unallocated";
    s.entries[0].state.shares = [];
    s.counts.shares = 0;
    expect(calculateExpenseSettlementBasis(s, USD)).toMatchObject({
      status: "unavailable",
      money: null,
      reasons: [{ reason: "paid_without_participants" }],
    });
    s.entries[0].state.payers = [];
    s.counts.payers = 0;
    expect(known(s).money.planned_minor).toBe("125");
  });
  it.each(["partial", "count", "foreign", "duplicate", "open", "number"])(
    "refuses %s cohorts before arithmetic",
    (kind) => {
      const s = snapshot(["100"]);
      if (kind === "partial") s.complete = false;
      if (kind === "count") s.counts.payers = 0;
      if (kind === "foreign") s.entries[0].fx.trip_id = id(90);
      if (kind === "duplicate") {
        s.entries.push(s.entries[0]);
        s.counts.expenses++;
        s.counts.fx_facts++;
        s.counts.payers++;
        s.counts.shares++;
      }
      if (kind === "open") s.admission.commands = true;
      if (kind === "number") s.entries[0].state.total_minor = 100;
      expect(() => calculateExpenseSettlementBasis(s, USD)).toThrow();
    },
  );
  it("supports an empty cohort and immutable independent results", () => {
    const input = structuredClone(records.empty_snapshot),
      a = known(input),
      b = known(input);
    expect(a.money).toEqual({
      projected_minor: "0",
      planned_minor: "0",
      funded_minor: "0",
      balances: [],
    });
    expect(Object.isFrozen(a.money.balances)).toBe(true);
    expect(Object.isFrozen(a.currency)).toBe(true);
    expect(a).not.toBe(b);
  });
  it("preserves amounts above the JavaScript safe integer limit", () => {
    const s = snapshot(["9007199254740993"]);
    s.entries[0].fx.rate = s.entries[0].state.exchange_rate = "1";
    expect(known(s).money.funded_minor).toBe("9007199254740993");
  });
  it("rejects summary overflow instead of clipping or using floats", () => {
    const s = snapshot(["9223372036854775807", "1"]);
    for (const entry of s.entries)
      entry.fx.rate = entry.state.exchange_rate = "1";
    expect(() => calculateExpenseSettlementBasis(s, USD)).toThrow("bigint");
  });
});
describe("balanced signed conversion of settlement components", () => {
  it("matches the selected independent header-conversion oracle", () => {
    const oracle: {
      source_minor: string;
      source_unit: number;
      target_unit: number;
      rate: string;
      expected_minor: string;
    }[] = process.env.FAMILY_SETTLEMENT_SQL_ORACLE
      ? JSON.parse(
          readFileSync(process.env.FAMILY_SETTLEMENT_SQL_ORACLE, "utf8"),
        )
      : [
          {
            source_minor: "1234",
            source_unit: 2,
            target_unit: 2,
            rate: "1.25",
            expected_minor: "1543",
          },
          {
            source_minor: "30",
            source_unit: 2,
            target_unit: 2,
            rate: "1.25",
            expected_minor: "38",
          },
          {
            source_minor: "-1234",
            source_unit: 2,
            target_unit: 2,
            rate: "1.25",
            expected_minor: "-1543",
          },
          {
            source_minor: "1",
            source_unit: 0,
            target_unit: 3,
            rate: "0.5",
            expected_minor: "500",
          },
        ];
    expect(oracle.length).toBeGreaterThan(0);
    for (const row of oracle) {
      const fact = fx(
        { currency_code: "EUR", minor_unit: row.source_unit },
        { currency_code: "USD", minor_unit: row.target_unit },
        row.rate,
      );
      expect(
        convertSettlementParts(
          row.source_minor,
          [part(1, row.source_minor)],
          fact,
        ),
      ).toEqual([part(1, row.expected_minor)]);
    }
  });
  it.each([
    ["1", [part(1, "1"), part(2, "0")], "0.5", ["1", "0"]],
    ["-1", [part(1, "-1"), part(2, "0")], "0.5", ["-1", "0"]],
    ["2", [part(1, "1"), part(2, "1")], "0.5", ["1", "0"]],
    ["-2", [part(1, "-1"), part(2, "-1")], "0.5", ["-1", "0"]],
    ["1", [part(1, "2"), part(2, "-1")], "0.5", ["1", "0"]],
  ] as const)(
    "balances %s at %s without sign bias",
    (total, values, rate, expected) => {
      const result = convertSettlementParts(
        total,
        values,
        fx(undefined, undefined, rate),
      );
      expect(result.map((p) => p.amount_minor)).toEqual(expected);
      expect(
        convertSettlementParts(
          total,
          [...values].reverse(),
          fx(undefined, undefined, rate),
        ),
      ).toEqual(result);
    },
  );
  it.each([0, 2, 3, 4])(
    "retains frozen %s-decimal currency precision",
    (unit) => {
      const target = { currency_code: "KWD", minor_unit: unit };
      const result = convertSettlementParts(
        "1001",
        [part(1, "500"), part(2, "501")],
        fx(undefined, target, "1"),
      );
      expect(result.reduce((sum, p) => sum + BigInt(p.amount_minor), 0n)).toBe(
        [10n, 0n, 1001n, 10010n, 100100n][unit],
      );
    },
  );
  it("keeps all signed component sums balanced and exact refund reversals over 3200 generated cases", () => {
    for (let a = -20; a < 20; a++)
      for (let b = -10; b < 10; b++)
        for (const rate of ["0.01", "0.5", "1.25", "123.00000001"]) {
          const values = [part(1, String(a)), part(2, String(b)), part(3, "1")],
            total = String(a + b + 1),
            fact = fx(undefined, undefined, rate);
          const positive = convertSettlementParts(total, values, fact);
          const negative = convertSettlementParts(
            String(-(a + b + 1)),
            values.map((p) => ({
              ...p,
              amount_minor: String(-BigInt(p.amount_minor)),
            })),
            fact,
          );
          expect(negative.map((p) => p.amount_minor)).toEqual(
            positive.map((p) => String(-BigInt(p.amount_minor))),
          );
          expect(
            convertSettlementParts(total, [...values].reverse(), fact),
          ).toEqual(positive);
        }
  });
  it.each(["duplicate", "unbalanced", "number", "unknown", "overflow"])(
    "rejects %s conversion inputs",
    (kind) => {
      let values = [part(1, "1"), part(2, "1")],
        total = "2",
        fact = fx();
      if (kind === "duplicate") values[1].person_id = id(1);
      if (kind === "unbalanced") total = "3";
      if (kind === "number") values[0].amount_minor = 1 as unknown as string;
      if (kind === "unknown")
        fact = structuredClone(
          records.legacy_snapshot.entries[0].fx,
        ) as ExpenseFxFact;
      if (kind === "overflow") {
        total = "9223372036854775807";
        values = [part(1, total)];
      }
      expect(() => convertSettlementParts(total, values, fact)).toThrow();
    },
  );
});
describe("exact settlement matching primitive", () => {
  it("includes a single cent with no two-decimal or epsilon threshold", () => {
    expect(calculateSettlementTransfers([part(1, "-1"), part(2, "1")])).toEqual(
      [{ from_person_id: id(1), to_person_id: id(2), amount_minor: "1" }],
    );
  });
  it("matches high precision balances deterministically and consumes every minor unit", () => {
    const input = [
      part(1, "-9007199254740993"),
      part(2, "9007199254740992"),
      part(3, "1"),
      part(4, "0"),
    ];
    const original = structuredClone(input),
      flows = calculateSettlementTransfers(input);
    expect(flows).toEqual([
      {
        from_person_id: id(1),
        to_person_id: id(2),
        amount_minor: "9007199254740992",
      },
      { from_person_id: id(1), to_person_id: id(3), amount_minor: "1" },
    ]);
    expect(calculateSettlementTransfers([...input].reverse())).toEqual(flows);
    expect(input).toEqual(original);
    expect(Object.isFrozen(flows)).toBe(true);
  });
  it("handles a bigint minimum debit across several bounded credits", () => {
    expect(
      calculateSettlementTransfers([
        part(1, "-9223372036854775808"),
        part(2, "9223372036854775807"),
        part(3, "1"),
      ]).map((p) => p.amount_minor),
    ).toEqual(["9223372036854775807", "1"]);
  });
  it.each([
    { input: [part(1, "-1")] },
    { input: [part(1, "1"), part(1, "-1")] },
  ])("refuses unbalanced/duplicate balances", ({ input }) => {
    expect(() => calculateSettlementTransfers(input)).toThrow();
  });
  it("has no transfers for zero balances", () => {
    expect(calculateSettlementTransfers([part(1, "0")])).toEqual([]);
  });
});

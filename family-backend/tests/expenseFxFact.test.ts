import { describe, expect, it } from "vitest";
import reference from "./expenseFxSqlFixture.json";
import {
  calculateExpenseFxMinor,
  convertExpenseFxMinor,
  parseExpenseFxFact,
  type ExpenseFxFact,
} from "../src/lib/costs/expenseFxFact";
const id = (n: number) =>
  "fc268000-0000-4000-8000-" + n.toString(16).padStart(12, "0");
function sample(): any {
  return {
    format: "family.expense-fx-fact.v1",
    expense_id: id(1),
    trip_id: id(2),
    revision: "9007199254740993",
    source: { currency_code: "EUR", minor_unit: 2 },
    rate: "1.25000000",
    direction: "target_per_source",
    target: { currency_code: "USD", minor_unit: 2 },
    provenance: { kind: "manual", effective_at: null },
    recorded_at: "2026-12-05T12:34:56.123456Z",
    recorded_by_person_id: id(3),
  };
}
describe("frozen expense FX facts", () => {
  it("reads actual PostgreSQL descriptors for unknown, manual, identity and provider facts", () => {
    const records = reference.records;
    for (const value of Object.values(records))
      expect(parseExpenseFxFact(value)).toEqual(value);
    expect(
      convertExpenseFxMinor("101", parseExpenseFxFact(records.provider))
        .amount_minor,
    ).toBe("126");
    expect(() =>
      convertExpenseFxMinor("101", parseExpenseFxFact(records.legacy)),
    ).toThrow("unknown");
  });
  it("retains explicit direction, precision, exact rate, revision and immutable original", () => {
    const r = parseExpenseFxFact(sample());
    expect(r.revision).toBe("9007199254740993");
    expect(r.rate).toBe("1.25000000");
    expect(Object.isFrozen(r.source)).toBe(true);
    expect(convertExpenseFxMinor("101", r)).toEqual({
      currency_code: "USD",
      minor_unit: 2,
      amount_minor: "126",
      rounding: "half_away_from_zero",
    });
  });
  it.each([
    ["1", "0.5", 2, 2, "1"],
    ["-1", "0.5", 2, 2, "-1"],
    ["1", "0.49", 2, 2, "0"],
    ["-1", "0.49", 2, 2, "0"],
    ["1", "1.2345", 0, 4, "12345"],
    ["12345", "1", 4, 0, "1"],
    ["9007199254740993", "1", 2, 2, "9007199254740993"],
    ["9223372036854775807", "1", 0, 0, "9223372036854775807"],
    ["-9223372036854775808", "1", 0, 0, "-9223372036854775808"],
    ["101", "1.23456789", 2, 3, "1247"],
  ])(
    "converts %s at %s with frozen units %s -> %s",
    (amount, rate, source, target, result) => {
      const r = sample();
      r.rate = rate;
      r.source.minor_unit = source;
      r.target.minor_unit = target;
      expect(
        convertExpenseFxMinor(amount as string, parseExpenseFxFact(r))
          .amount_minor,
      ).toBe(result);
    },
  );
  it("does not infer a target, timestamp, identity rate or provider for legacy rows", () => {
    for (const rate of [null, "1.00000000", "NaN", "-1"]) {
      const r = sample();
      Object.assign(r, {
        rate,
        target: null,
        direction: null,
        recorded_by_person_id: null,
        provenance: { kind: "legacy_unknown" },
      });
      const fact = parseExpenseFxFact(r);
      expect(fact.rate).toBe(rate);
      expect(() => convertExpenseFxMinor("101", fact)).toThrow("unknown");
    }
  });
  it("accepts explicit identity and manual effective date without inventing a provider", () => {
    const r = sample();
    r.provenance.effective_at = "2020-01-01T00:00:00.000000Z";
    expect(parseExpenseFxFact(r).provenance.kind).toBe("manual");
    r.source = structuredClone(r.target);
    r.rate = "1.000";
    r.provenance = { kind: "identity" };
    expect(
      convertExpenseFxMinor("-12", parseExpenseFxFact(r)).amount_minor,
    ).toBe("-12");
  });
  it("requires structured provider evidence; parsing does not authorize its use", () => {
    const r = sample();
    r.provenance = {
      kind: "provider",
      quote_id: id(5),
      provider_key: "synthetic-provider",
      provider_reference: null,
      quoted_at: "2020-01-01T00:00:00.000000Z",
      observed_at: "2026-12-05T12:34:56.000000Z",
      payload_sha256: "a".repeat(64),
    };
    expect(parseExpenseFxFact(r).provenance.kind).toBe("provider");
    delete r.provenance.quote_id;
    expect(() => parseExpenseFxFact(r)).toThrow();
  });
  it.each([
    "0",
    "-1",
    "1e2",
    "01",
    "NaN",
    "Infinity",
    "10000000000",
    "1.000000001",
    1,
    null,
  ])("refuses ambiguous/unusable rate %s", (rate) => {
    const r = sample();
    r.rate = rate;
    expect(() => parseExpenseFxFact(r)).toThrow();
  });
  it.each(["9223372036854775808", "-9223372036854775809", 100, "-0", "1.0"])(
    "refuses invalid amount %s",
    (amount) => {
      expect(() =>
        convertExpenseFxMinor(amount as string, parseExpenseFxFact(sample())),
      ).toThrow();
    },
  );
  it("refuses overflow after conversion for both signs", () => {
    const r = sample();
    r.rate = "2";
    const fact = parseExpenseFxFact(r);
    expect(() => convertExpenseFxMinor("9223372036854775807", fact)).toThrow();
    expect(() => convertExpenseFxMinor("-9223372036854775808", fact)).toThrow();
  });
  it.each([
    "missing",
    "extra",
    "reverse",
    "target",
    "unit",
    "numericRevision",
    "date",
    "identityRate",
    "samePairManual",
    "manualQuote",
    "legacyTarget",
    "legacyRecorder",
  ])("refuses malformed %s fact", (kind) => {
    const r = sample();
    if (kind === "missing") delete r.rate;
    if (kind === "extra") r.today = true;
    if (kind === "reverse") r.direction = "source_per_target";
    if (kind === "target") r.target = null;
    if (kind === "unit") r.target.minor_unit = 5;
    if (kind === "numericRevision") r.revision = 10;
    if (kind === "date") r.recorded_at = "2026-02-30T12:00:00.000000Z";
    if (kind === "identityRate") {
      r.source = structuredClone(r.target);
      r.provenance = { kind: "identity" };
    }
    if (kind === "samePairManual") r.source = structuredClone(r.target);
    if (kind === "manualQuote") r.provenance.quote_id = id(5);
    if (kind.startsWith("legacy")) {
      r.provenance = { kind: "legacy_unknown" };
      r.direction = null;
      if (kind === "legacyRecorder") r.target = null;
      else r.recorded_by_person_id = null;
    }
    expect(() => parseExpenseFxFact(r)).toThrow();
  });
  it("revalidates structural values passed to the conversion function", () => {
    const r = sample();
    r.direction = "source_per_target";
    expect(() => convertExpenseFxMinor("1", r as ExpenseFxFact)).toThrow();
  });
});

it("uses the same exact arithmetic for a draft without manufacturing historical evidence", () => {
  const fact = parseExpenseFxFact(sample());
  if (!fact.target || !fact.rate) throw Error("Expected qualified sample");
  const draft = calculateExpenseFxMinor(
    "-101",
    fact.source,
    fact.target,
    fact.rate,
  );
  expect(draft).toEqual(convertExpenseFxMinor("-101", fact));
  expect(Object.keys(draft).sort()).toEqual([
    "amount_minor",
    "currency_code",
    "minor_unit",
    "rounding",
  ]);
  expect(Object.isFrozen(draft)).toBe(true);
});
it.each([
  { currency_code: "USD", minor_unit: null },
  { currency_code: "USD", minor_unit: 5 },
  { currency_code: "usd", minor_unit: 2 },
  { currency_code: "USD", minor_unit: 2, provider: "invented" },
])("refuses an unqualified draft target %j", (target) => {
  expect(() =>
    calculateExpenseFxMinor(
      "1",
      { currency_code: "EUR", minor_unit: 2 },
      target as never,
      "1",
    ),
  ).toThrow();
});

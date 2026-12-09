import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import reference from "./expenseFxObservationSqlFixture.json";
import {
  createExpenseFxSnapshotReader,
  parseExpenseFxSnapshot,
  sameExpenseFxRate,
} from "../src/lib/costs/expenseFxSnapshot";
import { convertExpenseFxMinor } from "../src/lib/costs/expenseFxFact";
const records: typeof reference.records = process.env
  .FAMILY_FX_OBSERVATION_SQL_FIXTURE
  ? JSON.parse(
      readFileSync(process.env.FAMILY_FX_OBSERVATION_SQL_FIXTURE, "utf8"),
    ).records
  : reference.records;
const sample = () => structuredClone(records.manual_snapshot) as any;
describe("complete FX-aware expense cohort", () => {
  it.each(["empty_snapshot", "legacy_snapshot", "manual_snapshot"] as const)(
    "reads actual PostgreSQL %s without dropping facts",
    (name) => {
      const s = parseExpenseFxSnapshot(records[name]);
      expect(s).toEqual(records[name]);
      expect(Object.isFrozen(s.entries)).toBe(true);
      expect(s.counts.fx_facts).toBe(s.counts.expenses);
    },
  );
  it("separates honest unknown legacy rates from usable recorded conversion", () => {
    const old = parseExpenseFxSnapshot(records.legacy_snapshot),
      current = parseExpenseFxSnapshot(records.manual_snapshot);
    expect(() => convertExpenseFxMinor("101", old.entries[0].fx)).toThrow(
      "unknown",
    );
    expect(convertExpenseFxMinor("101", current.entries[0].fx)).toMatchObject({
      currency_code: "USD",
      amount_minor: "126",
    });
    expect(BigInt(current.collection_revision)).toBeGreaterThan(
      BigInt(old.collection_revision),
    );
    expect(current.entries[0].state).toEqual(old.entries[0].state);
  });
  it.each([
    "missingFx",
    "count",
    "foreignTrip",
    "foreignExpense",
    "sourceCode",
    "sourceUnit",
    "rate",
    "extraTop",
    "extraEntry",
    "partial",
    "v2",
    "open",
    "floatVersion",
  ])("refuses %s instead of using an old/partial projection", (kind) => {
    const s = sample();
    if (kind === "missingFx") delete s.entries[0].fx;
    if (kind === "count") s.counts.fx_facts = 0;
    if (kind === "foreignTrip")
      s.entries[0].fx.trip_id = "fc269000-0000-4000-8000-000000000099";
    if (kind === "foreignExpense")
      s.entries[0].fx.expense_id = "fc269000-0000-4000-8000-000000000099";
    if (kind === "sourceCode") s.entries[0].fx.source.currency_code = "JPY";
    if (kind === "sourceUnit") s.entries[0].fx.source.minor_unit = 0;
    if (kind === "rate") s.entries[0].fx.rate = "2";
    if (kind === "extraTop") s.partial = false;
    if (kind === "extraEntry") s.entries[0].extra = true;
    if (kind === "partial") s.complete = false;
    if (kind === "v2") s.format = "family.expense-snapshot.v2";
    if (kind === "open") s.admission.commands = true;
    if (kind === "floatVersion") s.collection_revision = 1;
    expect(() => parseExpenseFxSnapshot(s)).toThrow();
  });
  it("compares exact decimal rates without Number conversion", () => {
    expect(sameExpenseFxRate("1.25000000", "1.25")).toBe(true);
    expect(sameExpenseFxRate("1.00000001", "1")).toBe(false);
    expect(() => sameExpenseFxRate("NaN", "1")).toThrow();
  });
  it.each(["source", "session", "scope", "surface", "disposed"])(
    "fences a pending %s change",
    async (kind) => {
      const s = sample(),
        current = {
          source: "https://fixture.invalid",
          scope: structuredClone(s.scope),
          surface: "web",
          active: true,
        };
      let release!: (value: unknown) => void;
      const port = vi.fn(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
      const read = createExpenseFxSnapshotReader(port, {
        source: () => current.source,
        scope: () => current.scope,
        assertCurrent: () => {
          if (!current.active) throw Error("Disposed");
        },
        get surface() {
          return current.surface as "web" | "native";
        },
      });
      const pending = read(s.scope.trip_id);
      if (kind === "source") current.source = "https://another.invalid";
      if (kind === "session")
        current.scope.session_id = "fc269000-0000-4000-8000-000000000099";
      if (kind === "scope")
        current.scope.person_id = "fc269000-0000-4000-8000-000000000099";
      if (kind === "surface") current.surface = "native";
      if (kind === "disposed") current.active = false;
      release(s);
      await expect(pending).rejects.toThrow();
      expect(port).toHaveBeenCalledTimes(1);
    },
  );
  it("returns independent immutable results for overlapping reads", async () => {
    const s = sample();
    const read = createExpenseFxSnapshotReader(async () => structuredClone(s), {
      source: () => "https://fixture.invalid",
      scope: () => s.scope,
      assertCurrent: () => {},
      surface: "web",
    });
    const [a, b] = await Promise.all([
      read(s.scope.trip_id),
      read(s.scope.trip_id),
    ]);
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });
});

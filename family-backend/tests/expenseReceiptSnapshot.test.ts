import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseExpenseSnapshot } from "../src/lib/costs/expenseSnapshot";
import {
  createExpenseReceiptSnapshotReader,
  parseExpenseReceiptSnapshot,
  type ExpenseReceiptSnapshot,
} from "../src/lib/costs/expenseReceiptSnapshot";

const reference = JSON.parse(
  readFileSync(
    resolve(import.meta.dirname, "expenseSnapshotFixture.json"),
    "utf8",
  ),
);
const id = (n: number) =>
  "fc261000-0000-4000-8000-" + n.toString(16).padStart(12, "0");
function sample(): ExpenseReceiptSnapshot {
  const core = structuredClone(reference.snapshot);
  return {
    ...core,
    format: "family.expense-snapshot.v2",
    counts: { ...core.counts, receipts: 3 },
    receipts: [
      {
        expense_id: core.entries[0].state.id,
        file_id: id(1),
        attached_at: "2026-12-05T12:01:02.000001Z",
      },
      {
        expense_id: core.entries[0].state.id,
        file_id: id(2),
        attached_at: "2026-12-05T12:01:02.123456Z",
      },
      {
        expense_id: core.entries[1].state.id,
        file_id: id(1),
        attached_at: "2026-12-05T12:01:02.999999Z",
      },
    ],
  };
}
function setup() {
  const data = sample(),
    state = {
      scope: structuredClone(data.scope),
      source: "https://fixture.invalid",
      active: true,
      surface: "web" as "web" | "native",
    };
  const port = vi.fn(async () => structuredClone(data));
  const read = createExpenseReceiptSnapshotReader(port, {
    source: () => state.source,
    scope: () => state.scope,
    assertCurrent: () => {
      if (!state.active) throw Error("Disposed");
    },
    get surface() {
      return state.surface;
    },
  });
  return { data, state, port, read };
}
describe("complete receipt-aware expense snapshot", () => {
  it("preserves exact finance, microsecond link times, shared documents and immutable complete counts", () => {
    const data = sample(),
      parsed = parseExpenseReceiptSnapshot(data);
    expect(parsed).toEqual(data);
    expect(parsed.entries.map((e) => e.state.total_minor).sort()).toEqual([
      "-3",
      "9007199254740993",
    ]);
    expect(parsed.receipts[0].file_id).toBe(parsed.receipts[2].file_id);
    expect(Object.isFrozen(parsed.receipts[0])).toBe(true);
    data.receipts[0].file_id = id(5);
    expect(parsed.receipts[0].file_id).toBe(id(1));
  });
  it("requires a complete empty generation and never accepts a missing receipt list as empty", () => {
    const data = sample();
    data.entries = [];
    data.receipts = [];
    data.collection_revision = "0";
    data.trip_currency_code = null;
    data.counts = {
      expenses: 0,
      shares: 0,
      payers: 0,
      items: 0,
      item_participants: 0,
      receipts: 0,
    };
    expect(parseExpenseReceiptSnapshot(data).receipts).toEqual([]);
    delete (data as any).receipts;
    expect(() => parseExpenseReceiptSnapshot(data)).toThrow();
  });
  it.each([
    "oldVersion",
    "missingCount",
    "countMismatch",
    "incomplete",
    "duplicate",
    "order",
    "orphan",
    "extraField",
    "path",
    "numericId",
    "uppercaseId",
    "badDate",
    "infiniteDate",
    "millisecondDate",
    "writeAdmission",
    "numericMoney",
    "foreignTrip",
    "badRate",
    "unsafeRevision",
  ])(
    "refuses %s instead of silently publishing partial or mismatched evidence",
    (kind) => {
      const r = sample() as any;
      if (kind === "oldVersion") r.format = "family.expense-snapshot.v1";
      if (kind === "missingCount") delete r.counts.receipts;
      if (kind === "countMismatch") r.counts.receipts++;
      if (kind === "incomplete") r.complete = false;
      if (kind === "duplicate") {
        r.receipts[1] = structuredClone(r.receipts[0]);
      }
      if (kind === "order") r.receipts.reverse();
      if (kind === "orphan") r.receipts[0].expense_id = id(99);
      if (kind === "extraField") r.files = [];
      if (kind === "path") r.receipts[0].storage_path = "private/path";
      if (kind === "numericId") r.receipts[0].file_id = 1;
      if (kind === "uppercaseId") r.receipts[0].file_id = id(1).toUpperCase();
      if (kind === "badDate")
        r.receipts[0].attached_at = "2026-02-31T12:01:02.123456Z";
      if (kind === "infiniteDate") r.receipts[0].attached_at = "infinity";
      if (kind === "millisecondDate")
        r.receipts[0].attached_at = "2026-12-05T12:01:02.123Z";
      if (kind === "writeAdmission") r.admission.commands = true;
      if (kind === "numericMoney") r.entries[0].state.total_minor = -3;
      if (kind === "foreignTrip") r.entries[0].state.trip_id = id(99);
      if (kind === "badRate") r.entries[0].state.exchange_rate = "0";
      if (kind === "unsafeRevision")
        r.collection_revision = "9223372036854775808";
      expect(() => parseExpenseReceiptSnapshot(r)).toThrow();
    },
  );
  it("keeps the historical v1 parser strict", () => {
    expect(() => parseExpenseSnapshot(sample())).toThrow();
    expect(() => parseExpenseReceiptSnapshot(reference.snapshot)).toThrow();
  });
  it("allows at most 128 receipts on one expense", () => {
    const r = sample();
    r.receipts = Array.from({ length: 128 }, (_, i) => ({
      ...r.receipts[0],
      file_id: id(i + 1),
    }));
    r.counts.receipts = 128;
    expect(parseExpenseReceiptSnapshot(r).receipts).toHaveLength(128);
    r.receipts.push({ ...r.receipts[0], file_id: id(129) });
    r.counts.receipts++;
    expect(() => parseExpenseReceiptSnapshot(r)).toThrow();
  });
  it("enforces the combined row cap with otherwise valid expenses and associations", () => {
    const r = sample(),
      original = r.entries[0];
    r.entries = Array.from({ length: 5000 }, (_, i) => ({
      ...structuredClone(original),
      state: {
        ...structuredClone(original.state),
        id: id(i + 1),
        split_mode: "custom" as const,
        payers: [],
        items: [],
      },
    }));
    r.receipts = r.entries.map((e) => ({
      expense_id: e.state.id,
      file_id: id(20000),
      attached_at: "2026-12-05T12:01:02.000001Z",
    }));
    r.counts = {
      expenses: 5000,
      shares: 10000,
      payers: 0,
      items: 0,
      item_participants: 0,
      receipts: 5000,
    };
    expect(parseExpenseReceiptSnapshot(r).receipts).toHaveLength(5000);
    r.receipts.push({
      ...r.receipts[r.receipts.length - 1],
      file_id: id(20001),
    });
    r.counts.receipts++;
    expect(() => parseExpenseReceiptSnapshot(r)).toThrow();
  });
  it("rejects oversized wire data before accepting receipt or expense fragments", () => {
    const r = sample();
    r.entries[0].state.note = "x".repeat(8388609);
    expect(() => parseExpenseReceiptSnapshot(r)).toThrow();
  });
});
describe("receipt snapshot ownership and concurrency", () => {
  it("uses one qualified port call and does not request write admission", async () => {
    const { data, port, read } = setup();
    await expect(read(data.scope.trip_id)).resolves.toEqual(data);
    expect(port).toHaveBeenCalledExactlyOnceWith(data.scope.trip_id);
  });
  it.each([
    "source",
    "user_id",
    "family_id",
    "person_id",
    "session_id",
    "trip_id",
    "surface",
    "disposed",
  ])(
    "refuses %s changes for both successful and failed results",
    async (key) => {
      for (const failure of [false, true]) {
        const { data, state, port, read } = setup();
        port.mockImplementation(async () => {
          if (key === "source") state.source = "https://other.invalid";
          else if (key === "surface") state.surface = "native";
          else if (key === "disposed") state.active = false;
          else state.scope[key as keyof typeof state.scope] = id(99) as never;
          if (failure) throw Error("Old private response");
          return data;
        });
        await expect(read(data.scope.trip_id)).rejects.toThrow();
        expect(port).toHaveBeenCalledTimes(1);
      }
    },
  );
  it("refuses a mismatched response or old protocol without another request or fallback", async () => {
    for (const old of [false, true]) {
      const { data, port, read } = setup();
      port.mockImplementation(async () => {
        if (old) return reference.snapshot;
        const r = structuredClone(data);
        r.scope.user_id = id(99);
        return r;
      });
      await expect(read(data.scope.trip_id)).rejects.toThrow();
      expect(port).toHaveBeenCalledTimes(1);
    }
  });
  it("refuses a changed surface before requesting anything", async () => {
    const { data, port, read, state } = setup();
    state.surface = "native";
    await expect(read(data.scope.trip_id)).rejects.toThrow();
    expect(port).not.toHaveBeenCalled();
  });
  it("keeps concurrent out-of-order Trip results local to each read", async () => {
    const a = sample(),
      b = structuredClone(a);
    b.scope.trip_id = id(999);
    b.entries.forEach((e) => {
      e.state.trip_id = b.scope.trip_id;
    });
    let release!: (v: unknown) => void;
    const port = vi.fn((trip: string) =>
      trip === a.scope.trip_id
        ? new Promise((r) => {
            release = r;
          })
        : Promise.resolve(b),
    );
    const read = createExpenseReceiptSnapshotReader(port, {
      surface: "web",
      source: () => "https://fixture.invalid",
      scope: (trip) => ({ ...a.scope, trip_id: trip }),
      assertCurrent: () => {},
    });
    const slow = read(a.scope.trip_id),
      fast = read(b.scope.trip_id);
    await expect(fast).resolves.toEqual(b);
    release(a);
    await expect(slow).resolves.toEqual(a);
    expect(port).toHaveBeenCalledTimes(2);
  });
});

// The owned offline qualification supplies the actual synthetic SQL wire file.
// Ordinary unit runs use only the separately labeled synthetic cases above.
if (process.env.FAMILY_EXPENSE_RECEIPT_SNAPSHOT_FIXTURE) {
  const wire = JSON.parse(
    readFileSync(process.env.FAMILY_EXPENSE_RECEIPT_SNAPSHOT_FIXTURE, "utf8"),
  );
  describe("actual schema261 receipt snapshot wire", () => {
    it("requires complete qualified SQL provenance", () => {
      expect(wire.format).toBe("family.receipt-expense-snapshot261-sql.v1");
      expect(wire.passed).toBe(true);
      expect(wire.checks).toBe(34);
    });
    it("reads the exact SQL money and every receipt with microseconds", () => {
      const s = parseExpenseReceiptSnapshot(wire.snapshot);
      expect(s.receipts).toHaveLength(3);
      expect(s.counts.receipts).toBe(3);
      expect(s.entries.map((e) => e.state.total_minor).sort()).toEqual([
        "-3",
        "9007199254740993",
      ]);
      expect(
        s.receipts.some((r) => r.attached_at === "2026-12-05T12:01:02.123456Z"),
      ).toBe(true);
    });
    it("passes the actual SQL cohort through one owner-fenced read", async () => {
      const port = vi.fn(async () => wire.snapshot),
        s = parseExpenseReceiptSnapshot(wire.snapshot);
      const read = createExpenseReceiptSnapshotReader(port, {
        surface: "native",
        source: () => "https://fixture.invalid",
        scope: () => s.scope,
        assertCurrent: () => {},
      });
      await expect(read(s.scope.trip_id)).resolves.toEqual(s);
      expect(port).toHaveBeenCalledTimes(1);
    });
  });
}

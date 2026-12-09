import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import expenseFixture from "./expenseFxObservationSqlFixture.json";
import {
  parseExactPaymentState,
  parseSettlementSnapshot,
  calculateSettlementSnapshot,
  createSettlementSnapshotReader,
} from "../src/lib/costs/settlementSnapshot";
const id = (n: number) =>
  "bb04d200-0000-4000-8000-" + n.toString().padStart(12, "0");
const timestamp = "2026-01-03T00:00:00.000000Z";
function modeled() {
  const expense: any = structuredClone(expenseFixture.records.manual_snapshot),
    owner = expense.scope.person_id,
    viewer = id(1);
  expense.entries = ["1234", "30"].map((amount, i) => {
    const e: any = structuredClone(
      expenseFixture.records.manual_snapshot.entries[0],
    );
    e.state.id = e.fx.expense_id = id(100 + i);
    e.state.total_minor = amount;
    e.state.payers = [{ person_id: owner, amount_minor: amount }];
    e.state.shares = [
      { person_id: viewer, amount_minor: amount, effective_minor: amount },
    ];
    e.state.split_mode = "custom";
    return e;
  });
  expense.counts = {
    expenses: 2,
    shares: 2,
    payers: 2,
    items: 0,
    item_participants: 0,
    receipts: 0,
    fx_facts: 2,
  };
  expense.receipts = [];
  const payment = (n: number, amount: string, minor: string): any => ({
    format: "family.payment-state.v1",
    id: id(n),
    trip_id: expense.scope.trip_id,
    revision: "1",
    from_person_id: viewer,
    to_person_id: owner,
    source: {
      currency_code: "USD",
      minor_unit: 2,
      amount,
      amount_minor: minor,
    },
    fx: {
      rate: "1.00000000",
      direction: "target_per_source",
      target: { currency_code: "USD", minor_unit: 2 },
      provenance: { kind: "identity" },
      recorded_at: timestamp,
      recorded_by_person_id: owner,
    },
    settled_on: "2026-01-02",
    note: "Reimbursement — part 1",
    created_at: timestamp,
    created_by_person_id: owner,
  });
  const cohort = (payments: any[], expenses = expense): any => ({
    format: "family.settlement-snapshot.v1",
    scope: structuredClone(expenses.scope),
    trip_revision: expenses.trip_revision,
    payment_collection_revision: String(payments.length),
    currency: { currency_code: "USD", minor_unit: 2 },
    expenses,
    payment_count: payments.length,
    payments,
    complete: true,
    admission: { commands: false, native_controls: false },
  });
  const emptyExpenses = structuredClone(expense);
  emptyExpenses.entries = [];
  for (const key of Object.keys(emptyExpenses.counts))
    emptyExpenses.counts[key] = 0;
  const legacy = payment(4, "12.34", "1234");
  legacy.source = {
    currency_code: null,
    minor_unit: null,
    amount: "12.34",
    amount_minor: null,
  };
  legacy.fx = {
    rate: "1.25",
    direction: null,
    target: null,
    provenance: { kind: "legacy_unknown" },
    recorded_at: null,
    recorded_by_person_id: null,
  };
  legacy.settled_on = null;
  const partly = cohort([payment(4, "5.00", "500")]);
  const full = cohort([payment(4, "5.00", "500"), payment(5, "10.81", "1081")]);
  const over = cohort([...full.payments, payment(6, "0.01", "1")]);
  const manual = payment(4, "1.001", "1001");
  manual.source.currency_code = "KWD";
  manual.source.minor_unit = 3;
  manual.fx.rate = "1.25";
  manual.fx.provenance = { kind: "manual", effective_at: null };
  const provider = structuredClone(manual);
  provider.source = {
    currency_code: "EUR",
    minor_unit: 2,
    amount: "5.00",
    amount_minor: "500",
  };
  provider.fx.provenance = {
    kind: "provider",
    quote_id: id(11),
    provider_key: "synthetic-payment",
    provider_reference: null,
    quoted_at: timestamp,
    observed_at: timestamp,
    payload_sha256: "a".repeat(64),
  };
  return {
    empty: cohort([], emptyExpenses),
    legacy: cohort([legacy], emptyExpenses),
    expenses_only: cohort([]),
    partly_settled: partly,
    fully_settled: full,
    overpaid: over,
    metadata_updated: partly,
    manual: cohort([manual], emptyExpenses),
    provider: cohort([manual, { ...provider, id: id(5) }], emptyExpenses),
    high_precision: cohort(
      [payment(4, "90071992547409.93", "9007199254740993")],
      emptyExpenses,
    ),
    historical_participant: over,
  };
}
const records: ReturnType<typeof modeled> = process.env
  .FAMILY_PAYMENT_SQL_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_PAYMENT_SQL_FIXTURE, "utf8"))
      .records
  : modeled();
const sample = () => structuredClone(records.partly_settled) as any;
function known(value: unknown) {
  const s = calculateSettlementSnapshot(value);
  expect(s.status).toBe("known");
  if (s.status !== "known") throw Error("Known snapshot required");
  return s;
}
describe("complete exact payment cohort", () => {
  it.each([
    "empty",
    "legacy",
    "partly_settled",
    "fully_settled",
    "overpaid",
    "manual",
    "provider",
    "high_precision",
    "historical_participant",
  ] as const)("parses the selected %s cohort without loss", (name) => {
    const s = parseSettlementSnapshot(records[name]);
    expect(s).toEqual(records[name]);
    expect(Object.isFrozen(s.payments)).toBe(true);
    expect(s.admission).toEqual({ commands: false, native_controls: false });
  });
  it("preserves honest unknown precision/target/date even when an observed legacy rate is one", () => {
    const s: any = structuredClone(records.legacy);
    s.payments[0].fx.rate = "1";
    s.payments[0].source.currency_code = "USD";
    const p = parseSettlementSnapshot(s).payments[0];
    expect(p.source.minor_unit).toBeNull();
    expect(p.fx.target).toBeNull();
    expect(p.settled_on).toBeNull();
    expect(calculateSettlementSnapshot(s)).toMatchObject({
      status: "unavailable",
      money: null,
      reasons: expect.arrayContaining([
        expect.objectContaining({ kind: "payment", reason: "unknown_fx" }),
      ]),
    });
  });
  it("retains invalid legacy rate text as an observation, never usable FX", () => {
    const s: any = structuredClone(records.legacy);
    s.payments[0].fx.rate = "NaN";
    expect(parseSettlementSnapshot(s).payments[0].fx.rate).toBe("NaN");
    expect(calculateSettlementSnapshot(s).money).toBeNull();
  });
  it("keeps payment date/note separate from recording time", () => {
    const p = parseSettlementSnapshot(sample()).payments[0];
    expect(p.settled_on).toBe("2026-01-02");
    expect(p.note).toBe("Reimbursement — part 1");
    expect(p.created_at.slice(0, 10)).not.toBe(p.settled_on);
  });
  it.each([
    "partial",
    "paymentCount",
    "duplicate",
    "foreignTrip",
    "scope",
    "tripRevision",
    "unsafeRevision",
    "numberGeneration",
    "open",
    "native",
    "extra",
    "differentCurrency",
  ])("refuses %s snapshots before arithmetic", (kind) => {
    const s = sample();
    if (kind === "partial") s.complete = false;
    if (kind === "paymentCount") s.payment_count++;
    if (kind === "duplicate") {
      s.payments.push(s.payments[0]);
      s.payment_count++;
    }
    if (kind === "foreignTrip") s.payments[0].trip_id = id(90);
    if (kind === "scope") s.scope.session_id = id(90);
    if (kind === "tripRevision") s.trip_revision++;
    if (kind === "unsafeRevision") {
      s.trip_revision = Number.MAX_SAFE_INTEGER + 1;
      s.expenses.trip_revision = s.trip_revision;
    }
    if (kind === "numberGeneration") s.payment_collection_revision = 1;
    if (kind === "open") s.admission.commands = true;
    if (kind === "native") s.admission.native_controls = true;
    if (kind === "extra") s.pagination = false;
    if (kind === "differentCurrency") s.currency.currency_code = "EUR";
    expect(() => parseSettlementSnapshot(s)).toThrow();
  });
  it.each([
    "numberAmount",
    "numberMinor",
    "lossy",
    "zero",
    "negative",
    "nan",
    "rate",
    "samePerson",
    "revision",
    "invalidDay",
    "invalidStamp",
    "oversizedNote",
    "identity",
    "extra",
  ])("refuses %s payment states", (kind) => {
    const p = sample().payments[0];
    if (kind === "numberAmount") p.source.amount = 5;
    if (kind === "numberMinor") p.source.amount_minor = 500;
    if (kind === "lossy") p.source.amount = "5.001";
    if (kind === "zero") p.source.amount = "0";
    if (kind === "negative") p.source.amount = "-5";
    if (kind === "nan") p.source.amount = "NaN";
    if (kind === "rate") p.fx.rate = "1.000000001";
    if (kind === "samePerson") p.from_person_id = p.to_person_id;
    if (kind === "revision") p.revision = "0";
    if (kind === "invalidDay") p.settled_on = "2026-02-30";
    if (kind === "invalidStamp")
      p.fx.recorded_at = "2026-02-30T00:00:00.000000Z";
    if (kind === "oversizedNote") p.note = "🌍".repeat(5001);
    if (kind === "identity") p.fx.target.minor_unit = 3;
    if (kind === "extra") p.unknown = true;
    expect(() => parseExactPaymentState(p)).toThrow();
  });
});
describe("netting the complete expense and payment ledgers", () => {
  it("reconciles EUR12.34 plus EUR0.30 at 1.25 to USD15.81 before payments", () => {
    const s = known(records.expenses_only);
    expect(s.money).toMatchObject({
      projected_minor: "1581",
      funded_minor: "1581",
      payments_minor: "0",
    });
    expect(s.money.flows.map((f) => f.amount_minor)).toEqual(["1581"]);
  });
  it("a USD5 repayment reduces debt to USD10.81 without becoming another expense", () => {
    const s = known(records.partly_settled);
    expect(s.includes_payments).toBe(true);
    expect(s.money).toMatchObject({
      projected_minor: "1581",
      payments_minor: "500",
    });
    expect(s.money.flows.map((f) => f.amount_minor)).toEqual(["1081"]);
  });
  it("a complete repayment leaves zero balances and no suggested transfers", () => {
    const s = known(records.fully_settled);
    expect(s.money.payments_minor).toBe("1581");
    expect(s.money.balances.every((p) => p.amount_minor === "0")).toBe(true);
    expect(s.money.flows).toEqual([]);
  });
  it("a one-cent overpayment reverses the remaining debt without clamping it away", () => {
    const s = known(records.overpaid),
      p = records.overpaid.payments[0];
    expect(s.money.flows).toEqual([
      {
        from_person_id: p.to_person_id,
        to_person_id: p.from_person_id,
        amount_minor: "1",
      },
    ]);
  });
  it("retains a three-decimal payment source and converts once to target precision", () => {
    const p = records.manual.payments[0];
    expect(parseExactPaymentState(p).source).toMatchObject({
      currency_code: "KWD",
      minor_unit: 3,
      amount_minor: "1001",
    });
    expect(known(records.manual).money.payments_minor).toBe("125");
  });
  it("nets provider-backed payments from their recorded facts", () => {
    expect(known(records.provider).money.payments_minor).toBe("750");
  });
  it("preserves exact values beyond JavaScript safe integers", () => {
    const s = known(records.high_precision);
    expect(s.money.payments_minor).toBe("9007199254740993");
    expect(s.money.flows.map((f) => f.amount_minor)).toEqual([
      "9007199254740993",
    ]);
  });
  it("retains archived/removed participants instead of dropping their balances", () => {
    expect(
      known(records.historical_participant).money.flows.map(
        (f) => f.amount_minor,
      ),
    ).toEqual(["1"]);
  });
  it("rejects mixed historical targets as unavailable rather than reusing today's rates", () => {
    const s = sample();
    s.payments[0].fx.target = { currency_code: "EUR", minor_unit: 2 };
    s.payments[0].fx.provenance = { kind: "manual", effective_at: null };
    expect(calculateSettlementSnapshot(s)).toMatchObject({
      status: "unavailable",
      money: null,
      reasons: [
        expect.objectContaining({
          kind: "payment",
          reason: "different_frozen_target",
        }),
      ],
    });
  });
  it("a changed Trip target does not reprice preserved payment facts", () => {
    const actual = (records as any).different_trip_target;
    const s: any = actual
      ? structuredClone(actual)
      : structuredClone(records.manual);
    if (!actual) {
      s.currency = { currency_code: "EUR", minor_unit: 2 };
      s.expenses.trip_currency_code = "EUR";
    }
    expect(calculateSettlementSnapshot(s)).toMatchObject({
      status: "unavailable",
      money: null,
      reasons: expect.arrayContaining([
        expect.objectContaining({
          kind: "payment",
          reason: "different_frozen_target",
        }),
      ]),
    });
  });
  it("an unknown current target does not invent USD", () => {
    const s = sample();
    s.currency = null;
    expect(calculateSettlementSnapshot(s)).toMatchObject({
      status: "unavailable",
      money: null,
      reasons: [
        { kind: "currency", id: null, reason: "unknown_target_currency" },
      ],
    });
  });
  it("does not publish partial known money when one payment is unknown", () => {
    const s = sample(),
      p = structuredClone(records.legacy.payments[0]);
    p.trip_id = s.scope.trip_id;
    p.id = id(99);
    s.payments.push(p);
    s.payments.sort((a: any, b: any) => (a.id < b.id ? -1 : 1));
    s.payment_count++;
    expect(calculateSettlementSnapshot(s)).toMatchObject({
      status: "unavailable",
      money: null,
    });
  });
});
describe("owned settlement snapshot read barrier", () => {
  function owner(s: any) {
    const c = {
      scope: structuredClone(s.scope),
      origin: "https://fixture.invalid",
      surface: "web",
      live: true,
    };
    return {
      current: c,
      owner: {
        source: () => c.origin,
        scope: () => c.scope,
        assertCurrent: () => {
          if (!c.live) throw Error("Disposed");
        },
        get surface() {
          return c.surface as "web" | "native";
        },
      },
    };
  }
  it.each(["source", "session", "person", "trip", "surface", "disposed"])(
    "refuses a late %s result",
    async (kind) => {
      const s = sample(),
        { current: c, owner: o } = owner(s);
      let release!: (v: unknown) => void;
      const port = vi.fn(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
      const pending = createSettlementSnapshotReader(port, o)(s.scope.trip_id);
      if (kind === "source") c.origin = "https://another.invalid";
      if (kind === "session") c.scope.session_id = id(90);
      if (kind === "person") c.scope.person_id = id(90);
      if (kind === "trip") c.scope.trip_id = id(90);
      if (kind === "surface") c.surface = "native";
      if (kind === "disposed") c.live = false;
      release(s);
      await expect(pending).rejects.toThrow();
      expect(port).toHaveBeenCalledTimes(1);
    },
  );
  it("refuses a disposed owner before dispatch and never falls back to old payment tables", async () => {
    const s = sample(),
      { current: c, owner: o } = owner(s),
      port = vi.fn(async () => s);
    c.live = false;
    await expect(
      createSettlementSnapshotReader(port, o)(s.scope.trip_id),
    ).rejects.toThrow();
    expect(port).not.toHaveBeenCalled();
  });
  it("returns independent immutable cohorts for concurrent reads", async () => {
    const s = sample(),
      { owner: o } = owner(s),
      read = createSettlementSnapshotReader(async () => structuredClone(s), o);
    const [a, b] = await Promise.all([
      read(s.scope.trip_id),
      read(s.scope.trip_id),
    ]);
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    expect(Object.isFrozen(a.payments[0].source)).toBe(true);
  });
  it("propagates a denied/missing cohort instead of manufacturing an empty ledger", async () => {
    const s = sample(),
      { owner: o } = owner(s);
    await expect(
      createSettlementSnapshotReader(async () => {
        throw Error("Denied");
      }, o)(s.scope.trip_id),
    ).rejects.toThrow("Denied");
  });
});

import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import wire from "./fxExportSqlFixture.json";
import sqlWire from "./paymentExportSqlFixture.json";
import { PAYMENT_EXPORT_POLICY } from "../src/lib/exports/paymentExport";
import {
  parseFamilyFinancialExport,
  readFamilyExportDocument,
} from "../src/data/supabase/familyExport";
type Row = Record<string, any>;
const counts = (d: Row) => {
  for (const [k, v] of Object.entries(d.tables))
    d.row_counts[k] = (v as unknown[]).length;
};
function modeled(): Row {
  const d: Row = structuredClone(wire.records.reviewer_snapshot),
    t = d.tables,
    trip = t.trips[0].id,
    from = t.people[0].id,
    to = t.people[1].id;
  d.schema_version = 6;
  d.financial_format = "family.financial-export.v5";
  d.payment_restore_policy = structuredClone(PAYMENT_EXPORT_POLICY);
  const q = {
    ...structuredClone(t.expense_fx_provider_quotes_v1[0]),
    quote_id: "fc280000-0000-4000-8000-000000000004",
    provider_key: "payment-only-provider",
  };
  t.expense_fx_provider_quotes_v1.push(q);
  const payment = {
    id: "fc280000-0000-4000-8000-000000000001",
    trip_id: trip,
    from_person_id: from,
    to_person_id: to,
    amount: "90071992547409.93",
    currency_code: "USD",
    exchange_rate: "1.00000000",
    created_by_person_id: to,
    created_at: "2026-01-02T12:00:00.000000Z",
    currency_minor_unit: 2,
    amount_minor: "9007199254740993",
    payment_revision: "1",
    settled_on: "2026-01-01",
    note: "A real payment — preserved",
    fx_kind: "identity",
    fx_target_currency_code: "USD",
    fx_target_minor_unit: 2,
    fx_effective_at: null,
    fx_provider_quote_id: null,
    fx_recorded_at: "2026-01-02T12:00:00.000000Z",
    fx_recorded_by_person_id: to,
  };
  t.trip_expense_settlements = [
    payment,
    {
      ...payment,
      id: "fc280000-0000-4000-8000-000000000002",
      amount: "5.00",
      amount_minor: "500",
      currency_code: "EUR",
      exchange_rate: q.rate,
      fx_kind: "provider",
      fx_provider_quote_id: q.quote_id,
    },
    {
      ...payment,
      id: "fc280000-0000-4000-8000-000000000003",
      amount: "3.210000000",
      amount_minor: null,
      currency_code: null,
      currency_minor_unit: null,
      exchange_rate: "NaN",
      fx_kind: "legacy_unknown",
      fx_target_currency_code: null,
      fx_target_minor_unit: null,
      fx_recorded_at: null,
      fx_recorded_by_person_id: null,
      note: null,
      settled_on: null,
    },
  ];
  t.trip_payment_versions_v1 = [
    { trip_id: trip, revision: "3" },
    { trip_id: t.trips[1].id, revision: "2" },
  ];
  counts(d);
  return d;
}
const actualText = process.env.FAMILY_PAYMENT_EXPORT_SQL_FIXTURE
  ? JSON.parse(
      readFileSync(process.env.FAMILY_PAYMENT_EXPORT_SQL_FIXTURE, "utf8"),
    ).text
  : JSON.stringify(sqlWire);
const actual = { text: actualText, document: JSON.parse(actualText) };
const snapshot = () => modeled();
it("preserves wide minor units, unknown legacy observations and payment-only quotes without replay authority", () => {
  const d = snapshot(),
    r = parseFamilyFinancialExport(d);
  expect(r.schemaVersion).toBe(6);
  expect(r.snapshot).toEqual(d);
  expect(readFamilyExportDocument(JSON.stringify(d))).toEqual(r);
  expect(r.paymentEvidence?.payments).toHaveLength(3);
  expect(r.paymentEvidence?.payments[0].source.amount_minor).toBe(
    "9007199254740993",
  );
  expect(r.paymentEvidence?.payments[2].fx.rate).toBe("NaN");
  expect(r.paymentEvidence?.versions).toHaveLength(2);
  expect(Object.isFrozen(r.paymentEvidence?.quoteIds)).toBe(true);
  expect(Object.isFrozen(r.paymentEvidence?.payments[0])).toBe(true);
  for (const k of ["restore", "submit", "authority"])
    expect(r).not.toHaveProperty(k);
});
it("reads the exact real Edge/Storage format6 document", () => {
  const d = actual.document,
    r = readFamilyExportDocument(actual.text);
  expect(r.snapshot).toEqual(d);
  expect(r.schemaVersion).toBe(6);
  if (r.schemaVersion === 1) throw Error("Exact payment format required");
  expect(r.paymentEvidence?.payments.length).toBe(
    d.tables.trip_expense_settlements.length,
  );
  expect(
    r.paymentEvidence?.payments.some(
      (p) => p.source.amount_minor === "9007199254740993",
    ),
  ).toBe(true);
  expect(
    r.paymentEvidence?.payments.some(
      (p) => p.fx.provenance.kind === "provider",
    ),
  ).toBe(true);
});
const mutations: Record<string, (d: Row) => void> = {
  "missing-generation": (d) => {
    d.tables.trip_payment_versions_v1 = [];
  },
  "duplicate-generation": (d) =>
    d.tables.trip_payment_versions_v1.push(
      d.tables.trip_payment_versions_v1[0],
    ),
  "wrong-generation": (d) => {
    d.tables.trip_payment_versions_v1[0].revision = "0";
  },
  "missing-person": (d) => {
    d.tables.people = [];
  },
  "foreign-person": (d) => {
    d.tables.people[0].family_id = "fc280000-0000-4000-8000-000000000099";
  },
  "duplicate-person": (d) => d.tables.people.push(d.tables.people[0]),
  "foreign-trip": (d) => {
    d.tables.trip_expense_settlements[0].trip_id =
      "fc280000-0000-4000-8000-000000000099";
  },
  "duplicate-payment": (d) =>
    d.tables.trip_expense_settlements.push(
      d.tables.trip_expense_settlements[0],
    ),
  "wrong-minor": (d) => {
    d.tables.trip_expense_settlements[0].amount_minor = "9007199254740992";
  },
  "numeric-minor": (d) => {
    d.tables.trip_expense_settlements[0].amount_minor = 1;
  },
  "wrong-unit": (d) => {
    d.tables.trip_expense_settlements[0].currency_minor_unit = 3;
  },
  "impossible-day": (d) => {
    d.tables.trip_expense_settlements[0].settled_on = "2026-02-30";
  },
  "wrong-note": (d) => {
    d.tables.trip_expense_settlements[0].note = 12;
  },
  "future-column": (d) => {
    d.tables.trip_expense_settlements[0].unreviewed_evidence = "x";
  },
  "numeric-revision": (d) => {
    d.tables.trip_expense_settlements[0].payment_revision = 1;
  },
  "overflow-minor": (d) => {
    d.tables.trip_expense_settlements[0].amount_minor = "9223372036854775808";
  },
  "negative-payment": (d) => {
    d.tables.trip_expense_settlements[0].amount = "-1";
    d.tables.trip_expense_settlements[0].amount_minor = "-100";
  },
  "missing-policy": (d) => {
    delete d.payment_restore_policy;
  },
  "replay-policy": (d) => {
    d.payment_restore_policy.replay_allowed = true;
  },
  "future-policy": (d) => {
    d.payment_restore_policy.command_version = 1;
  },
  downgrade: (d) => {
    d.schema_version = 5;
    d.financial_format = "family.financial-export.v4";
  },
  "wrong-format": (d) => {
    d.financial_format = "family.financial-export.v4";
  },
  "missing-payment-quote": (d) => {
    d.tables.expense_fx_provider_quotes_v1.pop();
  },
  "extra-quote": (d) =>
    d.tables.expense_fx_provider_quotes_v1.push({
      ...d.tables.expense_fx_provider_quotes_v1[0],
      quote_id: "fc280000-0000-4000-8000-000000000099",
    }),
  "quote-pair": (d) => {
    d.tables.expense_fx_provider_quotes_v1.at(-1).source.currency_code = "JPY";
  },
  "quote-rate": (d) => {
    d.tables.trip_expense_settlements[1].exchange_rate = "1.26";
  },
  "stray-provider-key": (d) => {
    d.tables.trip_expense_settlements[0].fx_provider_quote_id =
      d.tables.expense_fx_provider_quotes_v1[0].quote_id;
  },
  "legacy-guessed-unit": (d) => {
    d.tables.trip_expense_settlements[2].currency_minor_unit = 2;
  },
  "legacy-guessed-target": (d) => {
    d.tables.trip_expense_settlements[2].fx_target_currency_code = "USD";
  },
  "legacy-guessed-date": (d) => {
    d.tables.trip_expense_settlements[2].fx_effective_at =
      "2026-01-02T12:00:00.000000Z";
  },
  "count-mismatch": (d) => {
    d.row_counts.trip_expense_settlements = 0;
  },
};
it.each(Object.keys(mutations))(
  "refuses %s rather than silently losing payment evidence",
  (kind) => {
    const d = snapshot();
    mutations[kind](d);
    if (kind !== "count-mismatch") counts(d);
    expect(() => parseFamilyFinancialExport(d)).toThrow();
  },
);

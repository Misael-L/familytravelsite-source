import sqlWire from "./paymentCommandsSqlFixture.json";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import baseline from "./paymentExportSqlFixture.json";
import {
  parseFamilyFinancialExport,
  readFamilyExportDocument,
} from "../src/data/supabase/familyExport";
import { PAYMENT_HISTORY_POLICY } from "../src/lib/exports/paymentHistoryExport";
type Row = Record<string, any>;
const actual = process.env.FAMILY_PAYMENT_COMMAND_SQL_FIXTURE
  ? JSON.parse(
      readFileSync(process.env.FAMILY_PAYMENT_COMMAND_SQL_FIXTURE, "utf8"),
    )
  : sqlWire;
const counts = (d: Row) => {
  for (const [k, v] of Object.entries(d.tables))
    d.row_counts[k] = (v as unknown[]).length;
};
function previousBaseline(): Row {
  const d: Row = structuredClone(baseline);
  d.schema_version = 7;
  d.financial_format = "family.financial-export.v6";
  d.payment_restore_policy = structuredClone(PAYMENT_HISTORY_POLICY);
  for (const key of [
    "payment_operations_v1",
    "payment_effects_v1",
    "payment_operation_people_v1",
  ])
    d.tables[key] = [];
  counts(d);
  return d;
}
it("preserves existing payments without inventing predecessor operation history", () => {
  const d = previousBaseline(),
    r = parseFamilyFinancialExport(d);
  expect(r.schemaVersion).toBe(7);
  expect(r.paymentHistoryEvidence?.operations).toEqual([]);
  expect(r.snapshot).toEqual(d);
});
it.runIf(!!actual)(
  "reads original managed format7 bytes with requester privacy and complete history",
  () => {
    const text = actual.records.export_text,
      d = actual.records.export_document,
      r = readFamilyExportDocument(text);
    expect(r.snapshot).toEqual(d);
    expect(r.schemaVersion).toBe(7);
    if (r.schemaVersion === 1) throw Error("Exact export required");
    expect(r.paymentHistoryEvidence?.effects.length).toBeGreaterThan(0);
    expect(
      r.paymentHistoryEvidence?.operations.every(
        (o) => o.actor_user_id === d.requester_user_id,
      ),
    ).toBe(true);
    expect(r.paymentHistoryEvidence?.quoteIds.length).toBeGreaterThan(0);
    expect(Object.isFrozen(r.paymentHistoryEvidence?.effects[0])).toBe(true);
    for (const key of ["restore", "submit", "authority", "replay"])
      expect(r).not.toHaveProperty(key);
  },
);
const mutations: Record<string, (d: Row) => void> = {
  "missing effect": (d) => {
    const own = d.tables.payment_operations_v1.find(
      (o: Row) => o.status === "committed",
    );
    d.tables.payment_effects_v1 = d.tables.payment_effects_v1.filter(
      (e: Row) => e.id !== own.id,
    );
  },
  "duplicate effect": (d) =>
    d.tables.payment_effects_v1.push(d.tables.payment_effects_v1[0]),
  "missing references": (d) => {
    d.tables.payment_operation_people_v1 = [];
  },
  "extra reference": (d) =>
    d.tables.payment_operation_people_v1.push(
      d.tables.payment_operation_people_v1[0],
    ),
  "foreign person": (d) => {
    d.tables.payment_operation_people_v1[0].person_id =
      "fc281000-0000-4000-8000-000000000099";
  },
  "foreign author original": (d) => {
    d.tables.payment_operations_v1[0].actor_user_id =
      "fc281000-0000-4000-8000-000000000099";
  },
  "wrong history trip": (d) => {
    d.tables.payment_effects_v1[0].trip_id =
      "fc281000-0000-4000-8000-000000000099";
  },
  "unreviewed policy": (d) => {
    d.payment_restore_policy.replay_allowed = true;
  },
  "old policy": (d) => {
    d.payment_restore_policy.format = "family.payment-export-policy.v1";
  },
  "bad request hash": (d) => {
    d.tables.payment_operations_v1[0].request_sha256 = "bad";
  },
  "changed original": (d) => {
    d.tables.payment_operations_v1[0].command.desired = {
      ...d.tables.payment_operations_v1[0].command.desired,
      note: "Changed after context",
    };
  },
  "changed receipt clock": (d) => {
    d.tables.payment_operations_v1.find((o: Row) => o.status === "committed")
      .acknowledgement.trip_revision_after++;
  },
  "cancelled acknowledgement": (d) => {
    d.tables.payment_operations_v1.find(
      (o: Row) => o.status === "cancelled",
    ).acknowledgement = d.tables.payment_effects_v1[0].acknowledgement;
  },
  "missing historical quote": (d) => {
    d.tables.expense_fx_provider_quotes_v1 = [];
  },
  "wrong historical quote": (d) => {
    d.tables.expense_fx_provider_quotes_v1[0].rate = "9.99";
  },
  "wrong historic amount": (d) => {
    const a = d.tables.payment_effects_v1.find(
      (e: Row) =>
        e.acknowledgement.state_after?.source.minor_unit !== null &&
        e.acknowledgement.state_after,
    ).acknowledgement;
    a.state_after.source.amount_minor = "0";
  },
  "generation behind history": (d) => {
    d.tables.trip_payment_versions_v1.forEach((v: Row) => (v.revision = "0"));
  },
  "downgraded format": (d) => {
    d.schema_version = 6;
    d.financial_format = "family.financial-export.v5";
  },
  "future table shape": (d) => {
    d.tables.payment_operations_v1[0].future_authority = true;
  },
};
it.runIf(!!actual).each(Object.keys(mutations))(
  "refuses %s history corruption",
  (key) => {
    const d: Row = structuredClone(actual.records.export_document);
    mutations[key](d);
    counts(d);
    expect(() => parseFamilyFinancialExport(d)).toThrow();
  },
);

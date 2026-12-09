import sqlWire from "./settlementBatchesSqlFixture.json";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  parseFamilyFinancialExport,
  readFamilyExportDocument,
} from "../src/data/supabase/familyExport";
const actual: any = process.env.FAMILY_SETTLEMENT_BATCH_SQL_FIXTURE
  ? JSON.parse(
      readFileSync(process.env.FAMILY_SETTLEMENT_BATCH_SQL_FIXTURE, "utf8"),
    )
  : sqlWire;
const records = actual.records,
  baseline = records.export_document;
const counts = (d: any) => {
  for (const [k, v] of Object.entries(d.tables))
    d.row_counts[k] = (v as any[]).length;
};
it("reads actual managed format8 bytes without reserializing or granting replay", () => {
  const p = readFamilyExportDocument(records.export_text);
  expect(p.schemaVersion).toBe(8);
  expect(p.snapshot).toEqual(baseline);
  if (p.schemaVersion === 1) throw Error("Exact export required");
  expect(p.settlementHistoryEvidence?.effects.length).toBeGreaterThan(0);
  expect(p.settlementHistoryEvidence?.items.length).toBeGreaterThan(0);
  for (const key of ["restore", "submit", "authority", "replay"])
    expect(p).not.toHaveProperty(key);
});
const own = (d: any) =>
  d.tables.payment_batches_v1.find(
    (x: any) => x.status === "committed" && x.acknowledgement.changed,
  );
const mutations: Record<string, (d: any) => void> = {
  "missing published batch": (d) => {
    const b = own(d);
    d.tables.payment_batch_effects_v1 =
      d.tables.payment_batch_effects_v1.filter((e: any) => e.id !== b.id);
  },
  "duplicate batch effect": (d) =>
    d.tables.payment_batch_effects_v1.push(
      d.tables.payment_batch_effects_v1[0],
    ),
  "missing generated payment link": (d) =>
    d.tables.payment_batch_items_v1.pop(),
  "duplicate link": (d) =>
    d.tables.payment_batch_items_v1.push(d.tables.payment_batch_items_v1[0]),
  "wrong ordinal": (d) => (d.tables.payment_batch_items_v1[0].ordinal = 127),
  "wrong payment ID": (d) =>
    (d.tables.payment_batch_items_v1[0].payment_id = d.requester_person_id),
  "missing participant reference": (d) =>
    d.tables.payment_batch_people_v1.pop(),
  "duplicate Person reference": (d) =>
    d.tables.payment_batch_people_v1.push(d.tables.payment_batch_people_v1[0]),
  "foreign requester original": (d) =>
    (own(d).actor_user_id = "fc282000-0000-4000-8000-000000000099"),
  "invalid request hash": (d) => (own(d).request_sha256 = "bad"),
  "changed original": (d) =>
    (own(d).command.context.metadata.note = "Changed after capture"),
  "changed receipt clock": (d) => own(d).acknowledgement.trip_revision_after++,
  "missing child in published receipt": (d) =>
    d.tables.payment_batch_effects_v1
      .find((e: any) => e.acknowledgement.changed)
      .acknowledgement.payments.pop(),
  "wrong author": (d) =>
    (d.tables.payment_batch_effects_v1.find(
      (e: any) => e.acknowledgement.changed,
    ).actor_person_id = d.tables.people.find(
      (p: any) => p.id !== d.requester_person_id,
    ).id),
  "cancelled acknowledgement": (d) =>
    (d.tables.payment_batches_v1.find(
      (x: any) => x.status === "cancelled",
    ).acknowledgement = own(d).acknowledgement),
  "replay policy": (d) => (d.payment_restore_policy.replay_allowed = true),
  "older policy": (d) =>
    (d.payment_restore_policy.format = "family.payment-export-policy.v2"),
  "wrong financial format": (d) =>
    (d.financial_format = "family.financial-export.v6"),
  "new tables grafted into predecessor": (d) => (d.schema_version = 7),
  "generation behind batch history": (d) => {
    for (const v of d.tables.trip_payment_versions_v1) v.revision = "0";
  },
};
it.each(Object.keys(mutations))(
  "rejects %s even with self-consistent row counts",
  (key) => {
    const d = structuredClone(baseline);
    mutations[key](d);
    counts(d);
    expect(() => parseFamilyFinancialExport(d)).toThrow();
  },
);
it("keeps deleted generated payment history although the live payment is absent", () => {
  const id = records.quick_ack.payments[0].id;
  expect(
    baseline.tables.trip_expense_settlements.some((p: any) => p.id === id),
  ).toBe(false);
  expect(
    baseline.tables.payment_batch_items_v1.some(
      (p: any) => p.payment_id === id,
    ),
  ).toBe(true);
  expect(() => parseFamilyFinancialExport(baseline)).not.toThrow();
});
it("requires references for uninvolved balances preserved in quick settlement", () => {
  const d = structuredClone(baseline),
    batch = d.tables.payment_batches_v1.find(
      (x: any) => x.operation_id === records.quick_command.operation_id,
    ),
    vector = batch.acknowledgement.money_before.money.balances,
    paid = new Set(
      batch.acknowledgement.payments.flatMap((p: any) => [
        p.from_person_id,
        p.to_person_id,
        batch.actor_person_id,
      ]),
    );
  const uninvolved = vector.find((p: any) => !paid.has(p.person_id));
  expect(uninvolved).toBeDefined();
  d.tables.payment_batch_people_v1 = d.tables.payment_batch_people_v1.filter(
    (p: any) => p.batch_id !== batch.id || p.person_id !== uninvolved.person_id,
  );
  counts(d);
  expect(() => parseFamilyFinancialExport(d)).toThrow();
});

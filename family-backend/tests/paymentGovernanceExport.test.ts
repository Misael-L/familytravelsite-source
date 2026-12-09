import fixture from "./paymentGovernanceSqlFixture.json";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  readFamilyExportDocument,
  parseFamilyFinancialExport,
} from "../src/data/supabase/familyExport";
const actual: any = process.env.FAMILY_PAYMENT_GOVERNANCE_SQL_FIXTURE
    ? JSON.parse(
        readFileSync(process.env.FAMILY_PAYMENT_GOVERNANCE_SQL_FIXTURE, "utf8"),
      )
    : fixture,
  r = actual.records,
  baseline = r.export_document;
const counts = (d: any) => {
  for (const [k, v] of Object.entries(d.tables))
    d.row_counts[k] = (v as any[]).length;
};
it("reads actual managed format9 bytes with requester privacy and preserved decisions", () => {
  const p = readFamilyExportDocument(r.export_text);
  expect(p.schemaVersion).toBe(9);
  expect(p.snapshot).toEqual(baseline);
  if (p.schemaVersion === 1) throw Error("Exact export required");
  expect(p.paymentGovernanceEvidence?.resolutions.length).toBeGreaterThan(0);
  expect(p.paymentGovernanceEvidence?.quoteIds.length).toBeGreaterThan(0);
  for (const key of ["restore", "submit", "authority", "replay"])
    expect(p).not.toHaveProperty(key);
});
const mutations: Record<string, (d: any) => void> = {
  "missing parent reference": (d) =>
    (d.tables.payment_proposal_references_v1 = []),
  "duplicate parent reference": (d) =>
    d.tables.payment_proposal_references_v1.push(
      d.tables.payment_proposal_references_v1[0],
    ),
  "missing decision": (d) => d.tables.payment_proposal_resolutions_v1.pop(),
  "duplicate decision": (d) =>
    d.tables.payment_proposal_resolutions_v1.push(
      d.tables.payment_proposal_resolutions_v1[0],
    ),
  "missing published governance effect": (d) =>
    d.tables.payment_governance_effects_v1.pop(),
  "duplicate published effect": (d) =>
    d.tables.payment_governance_effects_v1.push(
      d.tables.payment_governance_effects_v1[0],
    ),
  "wrong approval execution": (d) =>
    (d.tables.payment_proposal_resolutions_v1.find(
      (x: any) => x.decision === "approved",
    ).execution_payment_operation_id = d.requester_person_id),
  "approval missing payment receipt": (d) => (d.tables.payment_effects_v1 = []),
  "wrong decision actor": (d) => {
    const e = d.tables.payment_governance_effects_v1.find(
      (e: any) => e.acknowledgement.decision === "approved",
    );
    e.actor_person_id = d.tables.payment_proposal_references_v1.find(
      (p: any) => p.id === e.proposal_id,
    ).author_person_id;
  },
  "unknown private author": (d) =>
    (d.tables.payment_governance_operations_v1[0].actor_user_id =
      d.requester_person_id),
  "changed original command": (d) =>
    (d.tables.payment_governance_operations_v1[0].command.operation_id =
      d.requester_person_id),
  "changed original hash": (d) =>
    (d.tables.payment_governance_operations_v1[0].request_sha256 = "bad"),
  "missing historical Person links": (d) =>
    (d.tables.payment_governance_people_v1 = []),
  "duplicate Person link": (d) =>
    d.tables.payment_governance_people_v1.push(
      d.tables.payment_governance_people_v1[0],
    ),
  "pending provider quote lost": (d) => {
    const c =
      r.pending_provider_command.context.business.desired.fx_selection
        .provenance.quote_id;
    d.tables.expense_fx_provider_quotes_v1 =
      d.tables.expense_fx_provider_quotes_v1.filter(
        (q: any) => q.quote_id !== c,
      );
  },
  "pending provider quote repriced": (d) => {
    const c =
      r.pending_provider_command.context.business.desired.fx_selection
        .provenance.quote_id;
    d.tables.expense_fx_provider_quotes_v1.find(
      (q: any) => q.quote_id === c,
    ).rate = "9.99";
  },
  "replay enabled": (d) => (d.payment_restore_policy.replay_allowed = true),
  "wrong financial format": (d) =>
    (d.financial_format = "family.financial-export.v7"),
  "new graph grafted into old envelope": (d) => (d.schema_version = 8),
  "private scope disclosed in public reference": (d) =>
    (d.tables.payment_proposal_references_v1[0].scope =
      r.propose_command.scope),
};
it.each(Object.keys(mutations))(
  "rejects %s with matching row counts",
  (key) => {
    const d = structuredClone(baseline);
    mutations[key](d);
    counts(d);
    expect(() => parseFamilyFinancialExport(d)).toThrow();
  },
);
it("retains approval and delete decisions even after the live payment disappeared", () => {
  const id = r.propose_ack.payment_id;
  expect(
    baseline.tables.trip_expense_settlements.some((p: any) => p.id === id),
  ).toBe(false);
  expect(
    baseline.tables.payment_governance_effects_v1.filter(
      (p: any) => p.payment_id === id,
    ).length,
  ).toBe(3);
  expect(() => parseFamilyFinancialExport(baseline)).not.toThrow();
});

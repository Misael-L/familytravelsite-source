import fixture from "./settlementGovernanceSqlFixture.json";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  readFamilyExportDocument,
  parseFamilyFinancialExport,
} from "../src/data/supabase/familyExport";
const actual: any = process.env.FAMILY_SETTLEMENT_GOVERNANCE_SQL_FIXTURE
    ? JSON.parse(
        readFileSync(
          process.env.FAMILY_SETTLEMENT_GOVERNANCE_SQL_FIXTURE,
          "utf8",
        ),
      )
    : fixture,
  r = actual.records,
  baseline = r.export_document;
const counts = (d: any) => {
  for (const [k, v] of Object.entries(d.tables))
    d.row_counts[k] = (v as any[]).length;
};
it("reads exact managed format10 bytes with complete decision and batch closure", () => {
  const p = readFamilyExportDocument(r.export_text);
  expect(p.schemaVersion).toBe(10);
  expect(p.snapshot).toEqual(baseline);
  if (p.schemaVersion === 1) throw Error("Exact export required");
  expect(p.settlementGovernanceEvidence?.resolutions.length).toBeGreaterThan(0);
  for (const key of ["restore", "submit", "authority", "replay"])
    expect(p).not.toHaveProperty(key);
});
const mutations: Record<string, (d: any) => void> = {
  "missing proposal parent": (d) =>
    (d.tables.settlement_proposal_references_v1 = []),
  "duplicate parent": (d) =>
    d.tables.settlement_proposal_references_v1.push(
      d.tables.settlement_proposal_references_v1[0],
    ),
  "missing terminal decision": (d) =>
    d.tables.settlement_proposal_resolutions_v1.pop(),
  "duplicate decision": (d) =>
    d.tables.settlement_proposal_resolutions_v1.push(
      d.tables.settlement_proposal_resolutions_v1[0],
    ),
  "missing public decision effect": (d) =>
    d.tables.settlement_governance_effects_v1.pop(),
  "duplicate decision effect": (d) =>
    d.tables.settlement_governance_effects_v1.push(
      d.tables.settlement_governance_effects_v1[0],
    ),
  "wrong canonical execution": (d) =>
    (d.tables.settlement_proposal_resolutions_v1.find(
      (x: any) => x.decision === "approved",
    ).execution_settlement_batch_id = d.requester_person_id),
  "missing canonical batch effect": (d) =>
    (d.tables.payment_batch_effects_v1 = []),
  "wrong approver": (d) => {
    const e = d.tables.settlement_governance_effects_v1.find(
      (e: any) => e.acknowledgement.decision === "approved",
    );
    e.actor_person_id = d.tables.settlement_proposal_references_v1.find(
      (p: any) => p.id === e.proposal_id,
    ).author_person_id;
  },
  "wrong private author": (d) =>
    (d.tables.settlement_governance_operations_v1[0].actor_user_id =
      d.requester_person_id),
  "changed original": (d) =>
    (d.tables.settlement_governance_operations_v1[0].command.operation_id =
      d.requester_person_id),
  "invalid original hash": (d) =>
    (d.tables.settlement_governance_operations_v1[0].request_sha256 = "bad"),
  "missing historical Person links": (d) =>
    (d.tables.settlement_governance_people_v1 = []),
  "duplicate Person link": (d) =>
    d.tables.settlement_governance_people_v1.push(
      d.tables.settlement_governance_people_v1[0],
    ),
  "partial child receipt": (d) =>
    d.tables.settlement_governance_effects_v1
      .find((x: any) => x.acknowledgement.result?.payment_count > 0)
      .acknowledgement.result.payments.pop(),
  "replay admission": (d) => (d.payment_restore_policy.replay_allowed = true),
  "wrong financial format": (d) =>
    (d.financial_format = "family.financial-export.v8"),
  "grafted new graph into old envelope": (d) => (d.schema_version = 9),
  "private scope leaked in public reference": (d) =>
    (d.tables.settlement_proposal_references_v1[0].scope =
      r.propose_command.scope),
  "unmatched public mode": (d) =>
    (d.tables.settlement_proposal_references_v1.find(
      (x: any) => x.id === r.propose_ack.proposal_id,
    ).mode = "all"),
};
it.each(Object.keys(mutations))(
  "rejects %s with corrected row counts",
  (key) => {
    const d = structuredClone(baseline);
    mutations[key](d);
    counts(d);
    expect(() => parseFamilyFinancialExport(d)).toThrow();
  },
);
it("retains approved batch origin and links after a generated live payment is deleted", () => {
  const id = r.review_ack.result.payments[0].id;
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
it("requires uninvolved balances in quick approval historical Person coverage", () => {
  const d = structuredClone(baseline),
    e = d.tables.settlement_governance_effects_v1.find(
      (x: any) => x.proposal_id === r.propose_ack.proposal_id,
    ),
    paid = new Set(
      e.acknowledgement.result.payments.flatMap((p: any) => [
        p.from_person_id,
        p.to_person_id,
        e.actor_person_id,
      ]),
    ),
    other = e.acknowledgement.result.money_before.money.balances.find(
      (p: any) => !paid.has(p.person_id),
    );
  expect(other).toBeDefined();
  d.tables.settlement_governance_people_v1 =
    d.tables.settlement_governance_people_v1.filter(
      (p: any) => p.operation_id !== e.id || p.person_id !== other.person_id,
    );
  counts(d);
  expect(() => parseFamilyFinancialExport(d)).toThrow();
});

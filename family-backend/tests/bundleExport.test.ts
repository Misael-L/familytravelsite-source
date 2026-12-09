import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import wire from "./bundleExportSqlFixture.json";
import receiptWire from "./receiptPortabilitySqlFixture.json";
import {
  parseFamilyFinancialExport,
  readFamilyExportDocument,
} from "../src/data/supabase/familyExport";
const source = process.env.FAMILY_BUNDLE_EXPORT_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_BUNDLE_EXPORT_FIXTURE, "utf8"))
  : wire;
type Row = Record<string, any>;
const snapshot = (): Row => structuredClone(source.snapshot);
const author = (d: Row, status = "committed") =>
  d.tables.expense_command_intents_v1.find(
    (r: Row) =>
      r.command.format === "family.expense-bundle-command.v1" &&
      r.status === status,
  );
const reviewer = (d: Row) =>
  d.tables.expense_command_intents_v1.find(
    (r: Row) =>
      r.command.format === "family.expense-bundle-review.v1" &&
      r.status === "committed",
  );
const counts = (d: Row) => {
  for (const [k, v] of Object.entries(d.tables))
    d.row_counts[k] = (v as unknown[]).length;
};
it("reads the actual format4 SQL wire as immutable exact data, never a replay or current authority", () => {
  const d = snapshot(),
    result = parseFamilyFinancialExport(d);
  expect(result.schemaVersion).toBe(4);
  expect(result.exactFinancial).toBe(true);
  expect(
    result.expenses.some((e) => e.total_minor === "9007199254740993"),
  ).toBe(true);
  expect(result.bundleEvidence?.proposalHolds).toHaveLength(2);
  expect(result.snapshot).toEqual(d);
  expect(readFamilyExportDocument(JSON.stringify(d))).toEqual(result);
  expect(Object.isFrozen(result.bundleEvidence?.proposalHolds[0])).toBe(true);
  expect(result).not.toHaveProperty("submit");
  expect(result).not.toHaveProperty("restore");
  expect(result).not.toHaveProperty("authority");
  const pending = author(d, "proposed");
  expect(result.expenses.some((e) => e.id === pending.expense_id)).toBe(false);
});
it("keeps historical commits independent of later current receipt links and metadata", () => {
  const d = snapshot();
  d.tables.trip_expense_receipts = [];
  d.file_inventory[0].original_name = "Renamed after the original commit.pdf";
  counts(d);
  const result = parseFamilyFinancialExport(d);
  expect(result.receiptEvidence?.associations).toHaveLength(0);
  expect(result.bundleEvidence?.proposalHolds).toHaveLength(2);
  expect(result.financialTables.expense_command_intents_v1).toEqual(
    d.tables.expense_command_intents_v1,
  );
});
it.each([
  "missing-holds",
  "duplicate-hold",
  "missing-one-file",
  "extra-file",
  "foreign-file",
  "foreign-trip",
  "unknown-parent",
  "resolved-hold",
  "foreign-author",
  "foreign-person",
  "changed-scope",
  "wrong-kind",
  "duplicate-operation",
  "author-ack-operation",
  "author-ack-graph",
  "author-file-hash",
  "pending-file-set",
  "pending-target",
  "cancelled-ack",
  "review-target",
  "review-decision",
  "review-ack-graph",
  "review-original-operation",
  "review-format",
  "review-result-action",
  "review-result-before",
  "missing-reference",
  "reference-hash",
  "reference-operation",
  "private-reference",
  "missing-resolution",
  "resolution-review",
  "resolution-withdrawal-role",
  "withdrawal-ack",
  "withdrawal-session",
  "withdrawal-timestamp",
  "withdrawal-zero-year",
  "retained-resolved-hold",
  "counts",
  "wrong-format",
  "wrong-version",
  "downgrade-to3",
  "downgrade-to2",
  "non-string-money",
  "unknown-command",
] as const)(
  "refuses %s without dropping, rewriting or replaying evidence",
  (kind) => {
    const d = snapshot(),
      t = d.tables,
      a = author(d),
      p = author(d, "proposed"),
      r = reviewer(d);
    const h = t.expense_bundle_file_holds_v1[0],
      ref = t.expense_proposal_references_v1.find(
        (x: Row) => x.id === r.proposal_id,
      );
    const withdrawal = t.expense_command_resolutions_v1.find(
      (x: Row) => x.decision === "withdrawn",
    );
    if (kind === "missing-holds") delete t.expense_bundle_file_holds_v1;
    if (kind === "duplicate-hold")
      t.expense_bundle_file_holds_v1.push({ ...h });
    if (kind === "missing-one-file") t.expense_bundle_file_holds_v1.pop();
    if (kind === "extra-file")
      t.expense_bundle_file_holds_v1.push({
        ...h,
        file_id: crypto.randomUUID(),
      });
    if (kind === "foreign-file") h.file_id = crypto.randomUUID();
    if (kind === "foreign-trip") h.trip_id = crypto.randomUUID();
    if (kind === "unknown-parent") h.proposal_id = crypto.randomUUID();
    if (kind === "resolved-hold") h.proposal_id = withdrawal.proposal_id;
    if (kind === "foreign-author") a.actor_user_id = crypto.randomUUID();
    if (kind === "foreign-person") a.actor_person_id = crypto.randomUUID();
    if (kind === "changed-scope")
      a.command.scope.session_id = crypto.randomUUID();
    if (kind === "wrong-kind") a.kind = "review";
    if (kind === "duplicate-operation")
      t.expense_command_intents_v1.push({ ...a, id: crypto.randomUUID() });
    if (kind === "author-ack-operation")
      a.acknowledgement.operation_id = crypto.randomUUID();
    if (kind === "author-ack-graph")
      a.acknowledgement.receipt_state_sha256_after = null;
    if (kind === "author-file-hash")
      a.command.receipt_files[0].state_sha256 = "not-a-digest";
    if (kind === "pending-file-set") p.command.receipt_files.pop();
    if (kind === "pending-target") h.proposal_id = a.id;
    if (kind === "cancelled-ack")
      t.expense_command_intents_v1.find(
        (x: Row) => x.status === "cancelled",
      ).acknowledgement = a.acknowledgement;
    if (kind === "review-target")
      r.acknowledgement.result.expense_id = crypto.randomUUID();
    if (kind === "review-decision")
      r.acknowledgement.decision = r.command.accept ? "rejected" : "approved";
    if (kind === "review-ack-graph")
      r.acknowledgement.result.receipt_state_sha256_after = r.command.accept
        ? null
        : "0".repeat(64);
    if (kind === "review-original-operation")
      r.acknowledgement.result.operation_id = crypto.randomUUID();
    if (kind === "review-format")
      r.acknowledgement.format = "family.expense-review-receipt.v1";
    if (kind === "review-result-action")
      r.acknowledgement.result.action = "replace";
    if (kind === "review-result-before")
      r.acknowledgement.result.expense_revision_before = "1";
    if (kind === "missing-reference")
      t.expense_proposal_references_v1 =
        t.expense_proposal_references_v1.filter(
          (x: Row) => x.id !== r.proposal_id,
        );
    if (kind === "reference-hash") ref.command_sha256 = "0".repeat(64);
    if (kind === "reference-operation") delete ref.operation_id;
    if (kind === "private-reference") ref.command = structuredClone(a.command);
    if (kind === "missing-resolution")
      t.expense_command_resolutions_v1 =
        t.expense_command_resolutions_v1.filter(
          (x: Row) => x.proposal_id !== r.proposal_id,
        );
    if (kind === "resolution-review")
      t.expense_command_resolutions_v1.find(
        (x: Row) => x.proposal_id === r.proposal_id,
      ).review_intent_id = crypto.randomUUID();
    if (kind === "resolution-withdrawal-role") withdrawal.decision = "approved";
    if (kind === "withdrawal-ack")
      withdrawal.acknowledgement.status = "committed";
    if (kind === "withdrawal-session")
      withdrawal.withdrawn_session_id = "not-a-session";
    if (kind === "withdrawal-timestamp")
      withdrawal.recorded_at = "2026-02-31T00:00:00Z";
    if (kind === "withdrawal-zero-year")
      withdrawal.recorded_at = "0000-01-01T00:00:00Z";
    if (kind === "retained-resolved-hold")
      t.expense_bundle_file_holds_v1.push({
        ...h,
        proposal_id: withdrawal.proposal_id,
      });
    if (kind === "counts") d.row_counts.expense_bundle_file_holds_v1++;
    if (kind === "wrong-format")
      d.financial_format = "family.financial-export.v2";
    if (kind === "wrong-version") d.schema_version = 5;
    if (kind === "downgrade-to3") {
      d.schema_version = 3;
      d.financial_format = "family.financial-export.v2";
    }
    if (kind === "downgrade-to2") {
      d.schema_version = 2;
      d.financial_format = "family.financial-export.v1";
    }
    if (kind === "non-string-money")
      t.trip_expenses[0].total_minor = Number(t.trip_expenses[0].total_minor);
    if (kind === "unknown-command")
      a.command.format = "family.expense-bundle-command.future";
    if (kind !== "counts") counts(d);
    const unchanged = structuredClone(d);
    expect(() => parseFamilyFinancialExport(d)).toThrow();
    expect(d).toEqual(unchanged);
  },
);
it("retains receipt-only history in format4 and binds review acknowledgements to redacted operation IDs", () => {
  const d: Row = structuredClone(receiptWire.snapshot);
  d.schema_version = 4;
  d.financial_format = "family.financial-export.v3";
  d.tables.expense_bundle_file_holds_v1 = [];
  for (const ref of d.tables.expense_proposal_references_v1) {
    const review = d.tables.expense_command_intents_v1.find(
      (r: Row) => r.proposal_id === ref.id && r.status === "committed",
    );
    ref.operation_id = review.acknowledgement.result.operation_id;
  }
  counts(d);
  const result = parseFamilyFinancialExport(d);
  expect(result.receiptEvidence?.associations).toHaveLength(1);
  expect(result.bundleEvidence?.proposalHolds).toEqual([]);
  const review = d.tables.expense_command_intents_v1.find(
    (r: Row) => r.kind === "review",
  );
  review.acknowledgement.result.operation_id = crypto.randomUUID();
  expect(() => parseFamilyFinancialExport(d)).toThrow();
});

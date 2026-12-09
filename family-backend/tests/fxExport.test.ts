import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import wire from "./fxExportSqlFixture.json";
import previous from "./bundleExportSqlFixture.json";
import {
  parseFamilyFinancialExport,
  readFamilyExportDocument,
} from "../src/data/supabase/familyExport";
const source = process.env.FAMILY_FX_EXPORT_SQL_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_FX_EXPORT_SQL_FIXTURE, "utf8"))
  : wire;
type Row = Record<string, any>;
const snapshot = (author = false): Row =>
  structuredClone(
    source.records[author ? "author_snapshot" : "reviewer_snapshot"],
  );
const counts = (d: Row) => {
  for (const [k, v] of Object.entries(d.tables))
    d.row_counts[k] = (v as unknown[]).length;
};
const own = (
  d: Row,
  format = "family.expense-fx-command.v1",
  status = "committed",
) =>
  d.tables.expense_command_intents_v1.find(
    (r: Row) => r.command.format === format && r.status === status,
  );
it.each([false, true])(
  "reads actual SQL format5 as exact immutable data with requester privacy (author=%s)",
  (author) => {
    const d = snapshot(author),
      r = parseFamilyFinancialExport(d);
    expect(r.schemaVersion).toBe(5);
    expect(r.exactFinancial).toBe(true);
    expect(r.snapshot).toEqual(d);
    expect(readFamilyExportDocument(JSON.stringify(d))).toEqual(r);
    expect(r.fxEvidence?.facts).toHaveLength(d.tables.trip_expenses.length);
    expect(Object.isFrozen(r.fxEvidence?.facts[0])).toBe(true);
    expect(r).not.toHaveProperty("submit");
    expect(r).not.toHaveProperty("restore");
    expect(r).not.toHaveProperty("authority");
    expect(
      d.tables.expense_command_intents_v1.every(
        (i: Row) => i.actor_user_id === d.requester_user_id,
      ),
    ).toBe(true);
    expect(d.tables.expense_fx_provider_quotes_v1).toHaveLength(author ? 1 : 2);
    if (author) {
      expect(r.fxEvidence?.outcomes).toHaveLength(4);
      expect(r.fxEvidence?.effects).toHaveLength(0);
    } else {
      expect(r.fxEvidence?.effects).toHaveLength(3);
      expect(r.fxEvidence?.copies).toHaveLength(1);
      expect(r.expenses.some((e) => e.total_minor === "9007199254740993")).toBe(
        true,
      );
    }
  },
);
it("keeps historical acknowledgements, copy snapshots and file names independent of later current data", () => {
  const d = snapshot();
  d.tables.trip_expense_receipts = [];
  d.file_inventory.forEach((f: Row) => {
    f.original_name = "Renamed later.pdf";
  });
  counts(d);
  const r = parseFamilyFinancialExport(d);
  expect(r.receiptEvidence?.associations).toHaveLength(0);
  expect(r.fxEvidence?.copies).toHaveLength(1);
});
it("keeps retained format4 readable and explicitly refuses FX tables grafted into it", () => {
  const d: Row = structuredClone(previous.snapshot);
  expect(parseFamilyFinancialExport(d).schemaVersion).toBe(4);
  d.tables.expense_fx_facts_v1 = [];
  counts(d);
  expect(() => parseFamilyFinancialExport(d)).toThrow();
});
it.each([
  "missing-facts",
  "duplicate-fact",
  "missing-quote",
  "extra-quote",
  "quote-rate",
  "quote-direction",
  "quote-metadata",
  "quote-money-number",
  "fact-rate",
  "fact-source",
  "fact-target",
  "fact-expense",
  "foreign-intent",
  "changed-scope",
  "cancelled-ack",
  "review-operation",
  "review-parent",
  "review-hash",
  "review-private-context",
  "review-money",
  "review-receipts",
  "review-decision",
  "delete-effect-missing",
  "delete-effect-actor",
  "delete-effect-operation",
  "delete-effect-command",
  "delete-effect-fx",
  "delete-effect-transaction",
  "copy-origin-missing",
  "copy-origin-rate",
  "copy-origin-actor",
  "copy-origin-money",
  "copy-origin-count",
  "hold-missing",
  "hold-duplicate",
  "hold-trip",
  "hold-parent",
  "hold-file",
  "wrong-format",
  "downgrade4",
  "counts",
] as const)(
  "rejects %s instead of silently dropping export evidence",
  (kind) => {
    const d = snapshot(),
      t = d.tables,
      a = own(d),
      r = d.tables.expense_command_intents_v1.find(
        (i: Row) =>
          i.command.format === "family.expense-fx-review.v1" &&
          i.status === "committed" &&
          i.command.accept,
      ),
      cancelled = own(d, "family.expense-fx-command.v1", "cancelled"),
      f = t.expense_fx_facts_v1.find(
        (x: Row) => x.provenance.kind === "provider",
      ),
      q = t.expense_fx_provider_quotes_v1.find(
        (q: Row) => q.quote_id === f.provenance.quote_id,
      ),
      effect = t.expense_fx_delete_effects_v1.find(
        (x: Row) =>
          own(d, "family.expense-fx-delete.v1").operation_id === x.operation_id,
      ),
      copy = t.expense_fx_copy_origins_v1[0],
      h = t.expense_bundle_file_holds_v1[0];
    const mutations: Record<typeof kind, () => void> = {
      "missing-facts": () => {
        t.expense_fx_facts_v1.pop();
      },
      "duplicate-fact": () => {
        t.expense_fx_facts_v1.push(structuredClone(f));
      },
      "missing-quote": () => {
        t.expense_fx_provider_quotes_v1 = [];
      },
      "extra-quote": () => {
        t.expense_fx_provider_quotes_v1.push({
          ...q,
          quote_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        });
      },
      "quote-rate": () => {
        q.rate = "1.26";
      },
      "quote-direction": () => {
        [q.source, q.target] = [q.target, q.source];
      },
      "quote-metadata": () => {
        q.payload_sha256 = "c".repeat(64);
      },
      "quote-money-number": () => {
        q.rate = 1.25;
      },
      "fact-rate": () => {
        f.rate = "2";
      },
      "fact-source": () => {
        f.source.currency_code = "GBP";
      },
      "fact-target": () => {
        f.target.currency_code = "GBP";
      },
      "fact-expense": () => {
        f.expense_id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
      },
      "foreign-intent": () => {
        a.actor_user_id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
      },
      "changed-scope": () => {
        a.command.scope.session_id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
      },
      "cancelled-ack": () => {
        cancelled.acknowledgement = a.acknowledgement;
      },
      "review-operation": () => {
        r.acknowledgement.result.operation_id = r.operation_id;
      },
      "review-parent": () => {
        r.proposal_id = a.id;
      },
      "review-hash": () => {
        r.command.command_sha256 = "c".repeat(64);
      },
      "review-private-context": () => {
        t.expense_proposal_references_v1.find(
          (x: Row) => x.id === r.proposal_id,
        ).command = a.command;
      },
      "review-money": () => {
        r.acknowledgement.result.state_after.expense.total_minor = "1";
      },
      "review-receipts": () => {
        r.acknowledgement.result.state_after.receipts.push({
          expense_id: a.expense_id,
          file_id: h.file_id,
          attached_at: "2020-01-01T00:00:00Z",
        });
      },
      "review-decision": () => {
        r.acknowledgement.decision = "rejected";
      },
      "delete-effect-missing": () => {
        t.expense_fx_delete_effects_v1 = [];
      },
      "delete-effect-actor": () => {
        effect.actor_user_id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
      },
      "delete-effect-operation": () => {
        effect.operation_id = a.operation_id;
      },
      "delete-effect-command": () => {
        effect.command_sha256 = "c".repeat(64);
      },
      "delete-effect-fx": () => {
        effect.fx_sha256 = "c".repeat(64);
      },
      "delete-effect-transaction": () => {
        effect.transaction_id = 9007199254740992;
      },
      "copy-origin-missing": () => {
        t.expense_fx_copy_origins_v1 = [];
      },
      "copy-origin-rate": () => {
        copy.source_fx.rate = "2";
      },
      "copy-origin-actor": () => {
        copy.actor_user_id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
      },
      "copy-origin-money": () => {
        t.expense_copy_origins_v1[0].template_snapshot.currency_code = "JPY";
      },
      "copy-origin-count": () => {
        t.expense_copy_operations_v1[0].result.financial.origin_count = 2;
      },
      "hold-missing": () => {
        t.expense_bundle_file_holds_v1 = [];
      },
      "hold-duplicate": () => {
        t.expense_bundle_file_holds_v1.push(structuredClone(h));
      },
      "hold-trip": () => {
        h.trip_id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
      },
      "hold-parent": () => {
        h.proposal_id = a.id;
      },
      "hold-file": () => {
        h.file_id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
      },
      "wrong-format": () => {
        d.financial_format = "family.financial-export.v3";
      },
      downgrade4: () => {
        d.schema_version = 4;
        d.financial_format = "family.financial-export.v3";
      },
      counts: () => {
        d.row_counts.expense_fx_facts_v1 = 100;
      },
    };
    mutations[kind]();
    if (kind !== "counts") counts(d);
    expect(() => parseFamilyFinancialExport(d)).toThrow();
  },
);
it.each([
  "missing",
  "duplicate",
  "wrong-author",
  "decision",
  "operation",
  "status",
  "withdrawal",
  "historical-rate",
] as const)("rejects incomplete author outcome %s", (kind) => {
  const d = snapshot(true),
    t = d.tables,
    o = t.expense_fx_proposal_outcomes_v1.find(
      (x: Row) =>
        x.decision === "approved" &&
        x.acknowledgement.format === "family.expense-fx-ack.v1",
    ),
    w = t.expense_fx_proposal_outcomes_v1.find(
      (x: Row) => x.decision === "withdrawn",
    );
  if (kind === "missing") t.expense_fx_proposal_outcomes_v1 = [];
  if (kind === "duplicate")
    t.expense_fx_proposal_outcomes_v1.push(structuredClone(o));
  if (kind === "wrong-author")
    o.proposal_id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  if (kind === "decision") o.decision = "rejected";
  if (kind === "operation")
    o.acknowledgement.operation_id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  if (kind === "status") o.acknowledgement.status = "proposed";
  if (kind === "withdrawal") w.acknowledgement.context_sha256 = "c".repeat(64);
  if (kind === "historical-rate") o.acknowledgement.state_after.fx.rate = "2";
  counts(d);
  expect(() => parseFamilyFinancialExport(d)).toThrow();
});

it("retains an empty FX-copy receipt without inventing origins or conversion evidence", () => {
  const d = structuredClone(source.records.empty_snapshot);
  const r = parseFamilyFinancialExport(d);
  expect(r.fxEvidence?.facts).toHaveLength(0);
  expect(r.fxEvidence?.copies).toHaveLength(0);
  expect(r.financialTables.expense_copy_operations_v1).toHaveLength(1);
  expect(r.snapshot).toEqual(d);
});

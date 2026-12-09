import { readFileSync } from "node:fs";
import fixture from "./expenseBundleSqlFixture.json";
import { expect, it } from "vitest";
import {
  parseExpenseCommand,
  parseExpenseReceipt,
} from "../src/lib/costs/expenseContract";
import {
  parseExpenseBundleCommand,
  parseExpenseBundleContext,
  parseExpenseBundleOriginal,
  parseExpenseBundleAck,
  parseExpenseBundleOutcome,
  parseExpenseBundleProposal,
  parseExpenseBundleReview,
  parseExpenseBundleReviewAck,
  parseExpenseBundleReviewOutcome,
} from "../src/lib/costs/expenseBundle";
const wire = process.env.FAMILY_EXPENSE_BUNDLE_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_EXPENSE_BUNDLE_FIXTURE, "utf8"))
  : fixture;
const data = wire.fixtures;
type Row = Record<string, any>;
const sample = (key: string): Row => structuredClone(data[key]);
const direct = () =>
  parseExpenseBundleCommand(sample("bundle_direct_original"));
const review = () => parseExpenseBundleReview(sample("bundle_approved_review"));
const proposal = () =>
  parseExpenseBundleProposal(sample("bundle_reviewer_detail"));

it("reads the actual SQL command and closed context without enabling transport or replay", () => {
  const c = direct(),
    context = parseExpenseBundleContext(sample("bundle_context"));
  expect(c.receipt_files).toHaveLength(2);
  expect(c.desired?.total).toBe("10.01");
  expect(context.state).toBeNull();
  expect(context.admission).toEqual({
    dispatch: false,
    native_controls: false,
  });
  expect(Object.isFrozen(c.receipt_files[0])).toBe(true);
  expect(c).not.toHaveProperty("submit");
  expect(c).not.toHaveProperty("replay");
});
it("preserves a complete source-bound author original as data only", () => {
  const original = {
    format: "family.expense-bundle-intent.v1",
    source_url: "https://owned.example.test",
    command: direct(),
  };
  expect(parseExpenseBundleOriginal(original)).toEqual(original);
  expect(
    parseExpenseBundleOriginal(JSON.parse(JSON.stringify(original))),
  ).toEqual(original);
});
it("binds a committed graph acknowledgement and author recovery to the exact original", () => {
  const c = direct(),
    ack = parseExpenseBundleAck(sample("bundle_direct_ack"), c);
  expect(ack.receipt_state_sha256_after).toMatch(/^[a-f0-9]{64}$/);
  expect(
    parseExpenseBundleOutcome(sample("bundle_direct_outcome"), c)
      .acknowledgement,
  ).toEqual(ack);
});
it("keeps proposal receipt holds separate from published expense state", () => {
  const c = parseExpenseBundleCommand(sample("bundle_proposal_original"));
  expect(parseExpenseBundleAck(sample("bundle_proposal_ack"), c).status).toBe(
    "proposed",
  );
  const p = proposal();
  expect(p.current_state).toEqual({ expense: null, receipts: [] });
  expect(p.original.receipt_files).toHaveLength(2);
  expect(p.original).not.toHaveProperty("scope");
});
it("checks the reviewer decision against the redacted business original without inventing author scope", () => {
  const r = review(),
    p = proposal(),
    ack = parseExpenseBundleReviewAck(sample("bundle_approved_ack"), r, p);
  expect(ack.decision).toBe("approved");
  expect(ack.result.status).toBe("committed");
  expect(
    parseExpenseBundleReviewOutcome(sample("bundle_approved_outcome"), r, p)
      .acknowledgement,
  ).toEqual(ack);
});
it("reads later current proposal state independently from historical acceptance proof", () => {
  const p = parseExpenseBundleProposal(sample("bundle_approved_detail"));
  expect(p.resolution).toBe("approved");
  expect(p.current_state.expense?.id).toBe(p.original.expense_id);
  expect(p.current_state.receipts).toHaveLength(2);
});
it("allows successor-session data inspection while binding the same account, person, Family and Trip", () => {
  const c = direct(),
    o = sample("bundle_direct_outcome");
  o.current_scope.session_id = crypto.randomUUID();
  expect(parseExpenseBundleOutcome(o, c).status).toBe("committed");
});
it("retains an explicitly cancelled original without fabricating an acceptance", () => {
  const c = parseExpenseBundleCommand(sample("bundle_original"));
  expect(
    parseExpenseBundleOutcome(sample("bundle_cancelled_outcome"), c).status,
  ).toBe("cancelled");
});
it("preserves exact monetary strings above JavaScript safe integer precision", () => {
  const c = sample("bundle_direct_original");
  c.desired.total = c.desired.payers[0].amount = "90071992547409.93";
  expect(parseExpenseBundleCommand(c).desired?.total).toBe("90071992547409.93");
});
it("never reinterprets bundle data as a retained version1 command or receipt", () => {
  expect(() => parseExpenseCommand(sample("bundle_direct_original"))).toThrow();
  expect(() => parseExpenseReceipt(sample("bundle_direct_ack"))).toThrow();
});
it.each([
  "old-format",
  "replace",
  "numeric-total",
  "operation-target",
  "file-target",
  "empty",
  "too-many",
  "duplicate",
  "reverse",
  "file-extra",
  "file-hash",
  "top-extra",
])("refuses malformed original %s", (kind) => {
  const c = sample("bundle_direct_original");
  if (kind === "old-format") c.format = "family.expense-command.v1";
  if (kind === "replace") c.action = "replace";
  if (kind === "numeric-total") c.desired.total = 10.01;
  if (kind === "operation-target") c.operation_id = c.expense_id;
  if (kind === "file-target") c.receipt_files[0].file_id = c.expense_id;
  if (kind === "empty") c.receipt_files = [];
  if (kind === "too-many")
    c.receipt_files = Array(129).fill(c.receipt_files[0]);
  if (kind === "duplicate") c.receipt_files[1] = c.receipt_files[0];
  if (kind === "reverse") c.receipt_files.reverse();
  if (kind === "file-extra") c.receipt_files[0].storage_path = "unqualified";
  if (kind === "file-hash") c.receipt_files[0].state_sha256 = "X".repeat(64);
  if (kind === "top-extra") c.hidden = true;
  expect(() => parseExpenseBundleCommand(c)).toThrow();
});
it.each(["file-missing", "existing", "old-format"])(
  "refuses incomplete or inapplicable context %s",
  (kind) => {
    const c = sample("bundle_context");
    if (kind === "file-missing") delete c.receipt_files;
    if (kind === "old-format") c.format = "family.expense-command-context.v1";
    if (kind === "existing") {
      c.state = sample("bundle_approved_detail").current_state.expense;
      c.expense_id = c.state.id;
      c.observation.expense_revision = c.state.expense_revision;
    }
    expect(() => parseExpenseBundleContext(c)).toThrow();
  },
);
it.each([
  "target",
  "operation",
  "trip",
  "generation",
  "receipt-hash",
  "missing-hash",
  "read-current",
  "extra",
])("refuses unrelated or incomplete accepted proof %s", (kind) => {
  const a = sample("bundle_direct_ack");
  if (kind === "target") a.expense_id = crypto.randomUUID();
  if (kind === "operation") a.operation_id = crypto.randomUUID();
  if (kind === "trip") a.trip_id = crypto.randomUUID();
  if (kind === "generation") a.trip_revision_before++;
  if (kind === "receipt-hash") a.receipt_state_sha256_after = null;
  if (kind === "missing-hash") delete a.receipt_state_sha256_after;
  if (kind === "read-current") a.read_current_required = false;
  if (kind === "extra") a.signed_url = "https://unqualified.example.test";
  expect(() => parseExpenseBundleAck(a, direct())).toThrow();
});
it.each(["user_id", "person_id", "family_id", "trip_id"])(
  "refuses recovery from another %s",
  (key) => {
    const o = sample("bundle_direct_outcome");
    o.current_scope[key] = crypto.randomUUID();
    expect(() => parseExpenseBundleOutcome(o, direct())).toThrow();
  },
);
it.each([
  "scope-injection",
  "duplicate-file",
  "orphan-receipt",
  "timestamp",
  "receipt-extra",
])("refuses malformed redacted proposal %s", (kind) => {
  const p = sample("bundle_approved_detail");
  if (kind === "scope-injection") p.original.scope = p.scope;
  if (kind === "duplicate-file")
    p.original.receipt_files[1] = p.original.receipt_files[0];
  if (kind === "orphan-receipt") p.current_state.expense = null;
  if (kind === "timestamp")
    p.current_state.receipts[0].attached_at = "2026-02-31T12:00:00Z";
  if (kind === "receipt-extra")
    p.current_state.receipts[0].signed_url = "unqualified";
  expect(() => parseExpenseBundleProposal(p)).toThrow();
});
it.each([
  "hash",
  "proposal",
  "review-operation",
  "decision",
  "result-target",
  "result-hash",
])("refuses review proof substitution %s", (kind) => {
  const r = structuredClone(review()),
    a = sample("bundle_approved_ack");
  if (kind === "hash") r.command_sha256 = "0".repeat(64);
  if (kind === "proposal") a.proposal_id = crypto.randomUUID();
  if (kind === "review-operation") a.operation_id = crypto.randomUUID();
  if (kind === "decision") a.decision = "rejected";
  if (kind === "result-target") a.result.expense_id = crypto.randomUUID();
  if (kind === "result-hash") a.result.receipt_state_sha256_after = null;
  expect(() => parseExpenseBundleReviewAck(a, r, proposal())).toThrow();
});
it.each([
  "https://user:password@owned.example.test",
  "https://owned.example.test/path",
  "https://owned.example.test?token=x",
])("refuses an inapplicable source URL %s", (source_url) => {
  expect(() =>
    parseExpenseBundleOriginal({
      format: "family.expense-bundle-intent.v1",
      source_url,
      command: direct(),
    }),
  ).toThrow();
});

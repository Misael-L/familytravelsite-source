import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import reference from "./expenseFxCommandSqlFixture.json";
import {
  parseExpenseFxAck,
  parseExpenseFxCommand,
  parseExpenseFxOriginal,
  parseExpenseFxOutcome,
  parseExpenseFxReview,
  parseExpenseFxReviewAck,
  parseExpenseFxReviewOutcome,
  prepareExpenseFxOriginal,
} from "../src/lib/costs/expenseFxCommand";
const records: typeof reference.records = process.env
  .FAMILY_FX_COMMAND_SQL_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_FX_COMMAND_SQL_FIXTURE, "utf8"))
      .records
  : reference.records;
const id = "fc270000-0000-4000-8000-000000000099";
const command = () => structuredClone(records.create_command) as any;
const ack = () => structuredClone(records.create_ack) as any;
describe("atomic FX command wire and retained original", () => {
  it.each([
    "create",
    "preserve",
    "replace",
    "provider",
    "proposal",
    "identity",
  ] as const)("reads the actual SQL %s command and acknowledgement", (kind) => {
    const c = parseExpenseFxCommand(records[`${kind}_command`]);
    const a = parseExpenseFxAck(records[`${kind}_ack`], c);
    expect(a).toEqual(records[`${kind}_ack`]);
    expect(Object.isFrozen(a.state_after?.fx ?? a)).toBe(true);
  });
  it("separates a provider confirmation from money and receipt changes", () => {
    const a = parseExpenseFxAck(
      records.provider_ack,
      parseExpenseFxCommand(records.provider_command),
    );
    expect([a.money_changed, a.fx_changed, a.receipts_changed]).toEqual([
      false,
      true,
      false,
    ]);
  });
  it("keeps the historical pair when the trip's current target is the source currency", () => {
    const c = parseExpenseFxCommand(records.preserve_command);
    expect(c.context.selection.mode).toBe("preserve");
    const a = parseExpenseFxAck(records.preserve_ack, c);
    expect(a.state_after?.fx).toEqual(c.context.fx_state);
    expect(a.fx_changed).toBe(false);
  });
  it("prepares an immutable source-bound original without a dispatch method", () => {
    const c = parseExpenseFxCommand(command());
    const d = {
      format: "family.expense-fx-draft.v1" as const,
      source_url: "https://fixture.invalid",
      operation_id: c.operation_id,
      publication: c.publication,
      context: c.context,
    };
    const original = prepareExpenseFxOriginal(d);
    expect(original.command).toEqual(c);
    expect(Object.isFrozen(original.command.context.receipt_files)).toBe(true);
    expect((original as any).save).toBeUndefined();
    expect(
      parseExpenseFxOriginal(JSON.parse(JSON.stringify(original))),
    ).toEqual(original);
  });
  it.each([
    "extra",
    "action",
    "expense",
    "scope",
    "session",
    "operation",
    "authority",
    "numericRate",
    "openAdmission",
    "missingObservation",
  ])("refuses a changed or malformed %s command", (kind) => {
    const c = command();
    if (kind === "extra") c.preview = true;
    if (kind === "action") c.action = "delete";
    if (kind === "expense") c.expense_id = id;
    if (kind === "scope") c.scope.trip_id = id;
    if (kind === "session") c.context.money.scope.session_id = id;
    if (kind === "operation") c.operation_id = c.expense_id;
    if (kind === "authority") c.context.money.authority.direct = false;
    if (kind === "numericRate") c.context.selection.rate = 1.25;
    if (kind === "openAdmission") c.context.admission.commands = true;
    if (kind === "missingObservation")
      delete c.context.observation.targets_sha256;
    expect(() => parseExpenseFxCommand(c)).toThrow();
  });
  it.each([
    "https://user:secret@fixture.invalid",
    "ftp://fixture.invalid",
    "https://fixture.invalid/?token=secret",
    "https://fixture.invalid/#credentials",
  ])("refuses unsafe source identity %s", (source) => {
    expect(() =>
      parseExpenseFxOriginal({
        format: "family.expense-fx-intent.v1",
        source_url: source,
        command: command(),
      }),
    ).toThrow();
  });
  it.each([
    "total",
    "rate",
    "pair",
    "recorder",
    "payers",
    "receipt",
    "flags",
    "floatRevision",
    "extra",
    "proposedLeak",
    "proposalID",
  ])("refuses altered %s acknowledgement", (kind) => {
    const a = ack(),
      c = parseExpenseFxCommand(command());
    if (kind === "total") a.state_after.expense.total_minor = "1002";
    if (kind === "rate") a.state_after.fx.rate = "1.5";
    if (kind === "pair") a.state_after.fx.target.currency_code = "GBP";
    if (kind === "recorder") a.state_after.fx.recorded_by_person_id = id;
    if (kind === "payers")
      a.state_after.expense.payers[0].amount_minor = "1002";
    if (kind === "receipt") a.state_after.receipts = [];
    if (kind === "flags") a.fx_changed = false;
    if (kind === "floatRevision") a.collection_revision_after = 3.5;
    if (kind === "extra") a.saved = true;
    if (kind === "proposedLeak") a.status = "proposed";
    if (kind === "proposalID") a.proposal_id = id;
    expect(() => parseExpenseFxAck(a, c)).toThrow();
  });
  it("requires the saved provider quote identity and rejects a forged replacement", () => {
    const c = parseExpenseFxCommand(records.provider_command),
      a = structuredClone(records.provider_ack) as any;
    a.state_after.fx.provenance.quote_id = id;
    expect(() => parseExpenseFxAck(a, c)).toThrow();
  });
  it("refuses silently rewriting a preserved fact", () => {
    const c = parseExpenseFxCommand(records.preserve_command),
      a = structuredClone(records.preserve_ack) as any;
    a.state_after.fx.revision = (
      BigInt(a.state_after.fx.revision) + 1n
    ).toString();
    a.fx_changed = true;
    expect(() => parseExpenseFxAck(a, c)).toThrow();
  });
});
describe("FX outcomes and independent proposal review", () => {
  it.each([
    ["create_outcome", "create_command"],
    ["cancel_outcome", "cancel_command"],
    ["unknown_outcome", "cancel_command"],
    ["approved_author_outcome", "proposal_command"],
  ] as const)("reads SQL %s", (outcome, original) => {
    expect(
      parseExpenseFxOutcome(
        records[outcome],
        parseExpenseFxCommand(records[original]),
      ),
    ).toEqual(records[outcome]);
  });
  it.each([
    ["review_ack", "review_command", "proposal_command"],
    ["reject_ack", "reject_review", "reject_parent"],
  ] as const)("reads SQL %s", (ackKey, review, parent) => {
    expect(
      parseExpenseFxReviewAck(
        records[ackKey],
        parseExpenseFxReview(records[review]),
        parseExpenseFxCommand(records[parent]),
      ),
    ).toEqual(records[ackKey]);
  });
  it("accepts the stored review outcome", () => {
    expect(
      parseExpenseFxReviewOutcome(
        records.review_outcome,
        parseExpenseFxReview(records.review_command),
        parseExpenseFxCommand(records.proposal_command),
      ),
    ).toEqual(records.review_outcome);
  });
  it.each(["cancelled", "superseded"] as const)(
    "reads the SQL %s review outcome without fabricating an acknowledgement",
    (kind) => {
      expect(
        parseExpenseFxReviewOutcome(
          records[`${kind}_review_outcome`],
          parseExpenseFxReview(records[`${kind}_review`]),
          parseExpenseFxCommand(records.recovery_parent),
        ),
      ).toEqual(records[`${kind}_review_outcome`]);
    },
  );
  it("allows a successor session to inspect the original, retaining the original scope", () => {
    const c = parseExpenseFxCommand(records.create_command),
      o = structuredClone(records.create_outcome) as any;
    o.current_scope.session_id = id;
    expect(parseExpenseFxOutcome(o, c)).toEqual(o);
    expect(c.scope.session_id).not.toBe(id);
  });
  it.each(["trip_id", "family_id"] as const)(
    "refuses a cancelled review paired with an unrelated %s original",
    (key) => {
      const parent = structuredClone(records.recovery_parent) as any;
      parent.scope[key] = id;
      parent.context.money.scope[key] = id;
      expect(() =>
        parseExpenseFxReviewOutcome(
          records.cancelled_review_outcome,
          parseExpenseFxReview(records.cancelled_review),
          parent,
        ),
      ).toThrow();
    },
  );
  it.each(["trip", "family", "person", "user", "missingAck", "wrongStatus"])(
    "refuses an unrelated or inconsistent %s outcome",
    (kind) => {
      const c = parseExpenseFxCommand(records.create_command),
        o = structuredClone(records.create_outcome) as any;
      if (kind === "trip") o.current_scope.trip_id = id;
      if (kind === "family") o.current_scope.family_id = id;
      if (kind === "person") o.current_scope.person_id = id;
      if (kind === "user") o.current_scope.user_id = id;
      if (kind === "missingAck") o.acknowledgement = null;
      if (kind === "wrongStatus") o.status = "cancelled";
      expect(() => parseExpenseFxOutcome(o, c)).toThrow();
    },
  );
  it.each(["recorder", "proposal", "decision", "scope", "missingResult"])(
    "refuses a mismatched %s review result",
    (kind) => {
      const r = structuredClone(records.review_command) as any,
        a = structuredClone(records.review_ack) as any;
      if (kind === "recorder")
        a.result.state_after.fx.recorded_by_person_id = id;
      if (kind === "proposal") a.result.proposal_id = id;
      if (kind === "decision") a.decision = "rejected";
      if (kind === "scope") r.scope.family_id = id;
      if (kind === "missingResult") a.result = null;
      expect(() =>
        parseExpenseFxReviewAck(
          a,
          r,
          parseExpenseFxCommand(records.proposal_command),
        ),
      ).toThrow();
    },
  );
});

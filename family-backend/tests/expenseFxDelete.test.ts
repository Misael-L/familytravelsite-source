import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import reference from "./expenseFxDeleteSqlFixture.json";
import {
  parseExpenseFxDeleteContext,
  parseExpenseFxDeleteCommand,
  parseExpenseFxDeleteOriginal,
  prepareExpenseFxDeleteOriginal,
  parseExpenseFxDeleteAck,
  parseExpenseFxDeleteOutcome,
  parseExpenseFxDeleteReview,
  parseExpenseFxDeleteReviewAck,
  parseExpenseFxDeleteReviewOutcome,
} from "../src/lib/costs/expenseFxDelete";
const records: typeof reference.records = process.env
  .FAMILY_FX_DELETE_SQL_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_FX_DELETE_SQL_FIXTURE, "utf8"))
      .records
  : reference.records;
const id = "fc271000-0000-4000-8000-000000000099";
const command = () => structuredClone(records.direct_command) as any;
describe("observed FX deletion contracts", () => {
  it.each(["direct", "proposal"] as const)(
    "reads actual SQL %s command and acknowledgement",
    (kind) => {
      const c = parseExpenseFxDeleteCommand(records[`${kind}_command`]);
      expect(parseExpenseFxDeleteAck(records[`${kind}_ack`], c)).toEqual(
        records[`${kind}_ack`],
      );
      expect(Object.isFrozen(c.context.fx_state)).toBe(true);
    },
  );
  it("retains the exact frozen provider fact, money and receipt links in the original", () => {
    const c = parseExpenseFxDeleteCommand(command());
    expect(c.context.fx_state.provenance.kind).toBe("provider");
    expect(c.context.money.state?.total_minor).toBe("1001");
    expect(c.context.receipts).toHaveLength(1);
    expect(parseExpenseFxDeleteAck(records.direct_ack, c).state_after).toEqual({
      expense: null,
      fx: null,
      receipts: [],
    });
  });
  it("prepares a frozen source-bound original without opening a transport", () => {
    const c = parseExpenseFxDeleteCommand(command()),
      o = prepareExpenseFxDeleteOriginal({
        source_url: "https://fixture.invalid",
        operation_id: c.operation_id,
        publication: c.publication,
        context: c.context,
      });
    expect(o.command).toEqual(c);
    expect(parseExpenseFxDeleteOriginal(JSON.parse(JSON.stringify(o)))).toEqual(
      o,
    );
    expect(Object.isFrozen(o.command.context.money.state)).toBe(true);
    expect((o as any).save).toBeUndefined();
  });
  it.each([
    "extra",
    "action",
    "operation",
    "scope",
    "expense",
    "authority",
    "missingFx",
    "wrongFxSource",
    "wrongFxExpense",
    "missingObservation",
    "duplicateReceipt",
    "wrongReceiptExpense",
    "badTime",
    "admission",
    "wrongTarget",
  ])("refuses malformed %s original", (kind) => {
    const c = command();
    if (kind === "extra") c.execute = true;
    if (kind === "action") c.action = "replace";
    if (kind === "operation") c.operation_id = c.expense_id;
    if (kind === "scope") c.scope.session_id = id;
    if (kind === "expense") c.expense_id = id;
    if (kind === "authority") c.context.money.authority.direct = false;
    if (kind === "missingFx") c.context.fx_state = null;
    if (kind === "wrongFxSource")
      c.context.fx_state.source.currency_code = "JPY";
    if (kind === "wrongFxExpense") c.context.fx_state.expense_id = id;
    if (kind === "missingObservation") delete c.context.observation.fx_sha256;
    if (kind === "duplicateReceipt")
      c.context.receipts.push(c.context.receipts[0]);
    if (kind === "wrongReceiptExpense") c.context.receipts[0].expense_id = id;
    if (kind === "badTime")
      c.context.receipts[0].attached_at = "2026-02-30T00:00:00.000000Z";
    if (kind === "admission") c.context.admission.commands = true;
    if (kind === "wrongTarget") c.context.money.targets.currency_code = "GBP";
    expect(() => parseExpenseFxDeleteCommand(c)).toThrow();
  });
  it("allows historical target evidence independent of today’s Trip currency", () => {
    const c = parseExpenseFxDeleteContext(records.direct_command.context);
    expect(c.fx_state.target?.currency_code).toBe("USD");
    expect(c.money.targets.currency_code).toBe("EUR");
  });
  it.each([
    "https://user:secret@fixture.invalid",
    "ftp://fixture.invalid",
    "https://fixture.invalid/?token=secret",
    "https://fixture.invalid/#secret",
  ])("refuses unsafe retained source %s", (source_url) => {
    expect(() =>
      parseExpenseFxDeleteOriginal({
        format: "family.expense-fx-delete-intent.v1",
        source_url,
        command: command(),
      }),
    ).toThrow();
  });
  it.each([
    "format",
    "operation",
    "trip",
    "publication",
    "liveExpense",
    "liveFx",
    "receipt",
    "moneyFlag",
    "fxFlag",
    "receiptFlag",
    "revision",
    "floatCollection",
    "proposal",
    "hash",
    "proposedLeak",
  ])("refuses altered %s receipt", (kind) => {
    const c = parseExpenseFxDeleteCommand(command()),
      a = structuredClone(records.direct_ack) as any;
    if (kind === "format") a.format = "family.expense-fx-ack.v1";
    if (kind === "operation") a.operation_id = id;
    if (kind === "trip") a.trip_id = id;
    if (kind === "publication") a.publication = "propose";
    if (kind === "liveExpense") a.state_after.expense = c.context.money.state;
    if (kind === "liveFx") a.state_after.fx = c.context.fx_state;
    if (kind === "receipt") a.state_after.receipts = c.context.receipts;
    if (kind === "moneyFlag") a.money_changed = false;
    if (kind === "fxFlag") a.fx_changed = false;
    if (kind === "receiptFlag") a.receipts_changed = false;
    if (kind === "revision") a.trip_revision_after = 0;
    if (kind === "floatCollection") a.collection_revision_after = 1.5;
    if (kind === "proposal") a.proposal_id = id;
    if (kind === "hash") a.context_sha256 = "claimed";
    if (kind === "proposedLeak") a.status = "proposed";
    expect(() => parseExpenseFxDeleteAck(a, c)).toThrow();
  });
});
describe("FX deletion recovery and independent review", () => {
  it.each([
    ["unknown_outcome", "direct_command"],
    ["direct_outcome", "direct_command"],
    ["successor_outcome", "direct_command"],
    ["cancel_outcome", "cancel_command"],
    ["author_outcome", "proposal_command"],
  ] as const)("reads actual SQL %s", (outcome, parent) => {
    expect(
      parseExpenseFxDeleteOutcome(
        records[outcome],
        parseExpenseFxDeleteCommand(records[parent]),
      ),
    ).toEqual(records[outcome]);
  });
  it.each([
    ["review_ack", "review_command", "proposal_command"],
    ["reject_ack", "reject_review", "recovery_parent"],
  ] as const)("reads actual SQL %s", (ack, review, parent) => {
    expect(
      parseExpenseFxDeleteReviewAck(
        records[ack],
        parseExpenseFxDeleteReview(records[review]),
        parseExpenseFxDeleteCommand(records[parent]),
      ),
    ).toEqual(records[ack]);
  });
  it.each([
    ["review_outcome", "review_command", "proposal_command"],
    ["cancelled_review_outcome", "cancelled_review", "recovery_parent"],
    ["superseded_review_outcome", "superseded_review", "recovery_parent"],
  ] as const)("reads actual SQL %s", (outcome, review, parent) => {
    expect(
      parseExpenseFxDeleteReviewOutcome(
        records[outcome],
        parseExpenseFxDeleteReview(records[review]),
        parseExpenseFxDeleteCommand(records[parent]),
      ),
    ).toEqual(records[outcome]);
  });
  it.each(["user_id", "person_id", "family_id", "trip_id"] as const)(
    "refuses outcome from unrelated %s",
    (key) => {
      const o = structuredClone(records.direct_outcome) as any;
      o.current_scope[key] = id;
      expect(() =>
        parseExpenseFxDeleteOutcome(o, parseExpenseFxDeleteCommand(command())),
      ).toThrow();
    },
  );
  it.each(["proposal", "decision", "result", "parent"])(
    "refuses a mismatched %s review acknowledgement",
    (kind) => {
      const a = structuredClone(records.review_ack) as any,
        p = structuredClone(records.proposal_command) as any;
      if (kind === "proposal") a.result.proposal_id = id;
      if (kind === "decision") a.decision = "rejected";
      if (kind === "result")
        a.result.state_after.expense = p.context.money.state;
      if (kind === "parent") {
        p.scope.family_id = id;
        p.context.money.scope.family_id = id;
      }
      expect(() =>
        parseExpenseFxDeleteReviewAck(
          a,
          parseExpenseFxDeleteReview(records.review_command),
          p,
        ),
      ).toThrow();
    },
  );
  it("requires a compatible parent even for an uncommitted review outcome", () => {
    const p = structuredClone(records.recovery_parent) as any;
    p.scope.family_id = id;
    p.context.money.scope.family_id = id;
    expect(() =>
      parseExpenseFxDeleteReviewOutcome(
        records.cancelled_review_outcome,
        parseExpenseFxDeleteReview(records.cancelled_review),
        p,
      ),
    ).toThrow();
  });
});

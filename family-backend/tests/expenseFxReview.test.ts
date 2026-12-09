import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import reference from "./expenseFxReviewSqlFixture.json";
import {
  parseExpenseFxAck,
  parseExpenseFxCommand,
} from "../src/lib/costs/expenseFxCommand";
import {
  parseExpenseFxDeleteAck,
  parseExpenseFxDeleteCommand,
} from "../src/lib/costs/expenseFxDelete";
import {
  parseExpenseFxProposal,
  parseExpenseFxProposalList,
  parseExpenseFxReviewOriginal,
  parseExpenseFxReviewerAck,
  parseExpenseFxReviewerOutcome,
} from "../src/lib/costs/expenseFxReview";
import { createExpenseFxReviewClient } from "../src/lib/costs/expenseFxReviewClient";
import { expenseFxReviewPort } from "../src/data/supabase/expenseFxRpc";
import type { ExpenseClientOwner } from "../src/lib/costs/expenseCommandClient";
type Row = Record<string, any>;
const records: Row = process.env.FAMILY_FX_REVIEW_SQL_FIXTURE
  ? JSON.parse(readFileSync(process.env.FAMILY_FX_REVIEW_SQL_FIXTURE, "utf8"))
      .records
  : reference.records;
const id = "fc274000-0000-4000-8000-000000000099";
const cases = [false, true].flatMap((del) =>
  ["approved", "rejected", "withdrawn", "cancelled"].map((label) => ({
    del,
    label,
    prefix: `${del ? "delete" : "save"}_${label}`,
  })),
);
function harness(del = false, label = "approved") {
  const prefix = `${del ? "delete" : "save"}_${label}`,
    access = structuredClone(records[`${prefix}_detail`]);
  const command = structuredClone(records[`${prefix}_review`]);
  const state = {
    scope: structuredClone(command.scope),
    source: "https://fixture.invalid",
    disposed: false,
    surface: "web" as "web" | "native",
  };
  const owner: ExpenseClientOwner = {
    scope: () => state.scope,
    source: () => state.source,
    assertCurrent: () => {
      if (state.disposed) throw Error("disposed");
    },
    get surface() {
      return state.surface;
    },
  };
  const port = {
    list: vi.fn().mockResolvedValue(records[`${prefix}_list`]),
    detail: vi.fn().mockResolvedValue(access),
    review: vi.fn().mockResolvedValue(records[`${prefix}_ack`]),
    outcome: vi.fn().mockResolvedValue(records[`${prefix}_outcome`]),
  };
  const client = createExpenseFxReviewClient(port, owner, del);
  const prepare = () =>
    client.prepare(access, {
      operation_id: command.operation_id,
      accept: command.accept,
      note: command.note,
    });
  return { prefix, access, command, state, port, client, prepare };
}
it.each(cases)(
  "validates actual redacted $prefix detail, queue, resolution and successor evidence",
  ({ del, prefix }) => {
    const a = records[`${prefix}_detail`],
      p = parseExpenseFxProposal(a.payload, del),
      r = records[`${prefix}_review`];
    expect(
      parseExpenseFxProposalList(
        records[`${prefix}_list`].payload,
        del,
      ).proposals.some((x) => x.proposal_id === p.proposal_id),
    ).toBe(true);
    expect(
      parseExpenseFxProposal(records[`${prefix}_resolved_detail`].payload, del)
        .original_business,
    ).toEqual(p.original_business);
    expect(
      parseExpenseFxReviewerOutcome(records[`${prefix}_unknown`], r, p).status,
    ).toBe("unknown");
    expect(
      parseExpenseFxReviewerOutcome(records[`${prefix}_outcome`], r, p),
    ).toEqual(records[`${prefix}_outcome`]);
    expect(
      parseExpenseFxReviewerOutcome(
        records[`${prefix}_successor_outcome`],
        r,
        p,
      ),
    ).toEqual(records[`${prefix}_successor_outcome`]);
    const original = harness(del, prefix.split("_")[1]).prepare();
    expect(original.command).toEqual(r);
    expect(Object.isFrozen(original.proposal.original_business.context)).toBe(
      true,
    );
    const author = records[`${prefix}_author_command`].scope;
    const business = JSON.stringify(original.proposal.original_business);
    for (const k of ["user_id", "session_id"])
      expect(business).not.toContain(author[k]);
    expect(business).not.toContain('"scope"');
  },
);
it.each(cases.filter((x) => ["approved", "rejected"].includes(x.label)))(
  "uses the same complete business evidence checks for $prefix without an author scope",
  ({ del, prefix }) => {
    const p = parseExpenseFxProposal(records[`${prefix}_detail`].payload),
      r = records[`${prefix}_review`],
      a = records[`${prefix}_ack`];
    expect(parseExpenseFxReviewerAck(a, r, p)).toEqual(a);
    const full = records[`${prefix}_author_command`];
    expect(
      del
        ? parseExpenseFxDeleteAck(a.result, parseExpenseFxDeleteCommand(full))
        : parseExpenseFxAck(
            a.result,
            parseExpenseFxCommand(full),
            r.scope.person_id,
          ),
    ).toEqual(a.result);
    const alternate = records[`${prefix}_alternate_review`];
    expect(
      parseExpenseFxReviewerOutcome(
        records[`${prefix}_alternate_outcome`],
        alternate,
        p,
      ).status,
    ).toBe("superseded");
  },
);
it("keeps historical published evidence valid after the live expense is deleted", () => {
  const p = parseExpenseFxProposal(
    records.save_approved_after_delete_detail.payload,
  );
  expect(p.current_state.expense).toBeNull();
  expect(
    parseExpenseFxReviewerAck(
      records.save_approved_ack,
      records.save_approved_review,
      p,
    ),
  ).toEqual(records.save_approved_ack);
});
it.each([false, true])(
  "lists, observes and reviews through the dedicated port (delete=%s)",
  async (del) => {
    const h = harness(del),
      o = h.prepare(),
      trip = o.command.scope.trip_id;
    expect(await h.client.list(trip)).toEqual(records[`${h.prefix}_list`]);
    expect(await h.client.detail(trip, o.command.proposal_id)).toEqual(
      h.access,
    );
    expect(await h.client.review(o, h.access)).toEqual(
      records[`${h.prefix}_ack`],
    );
    expect(h.port.review).toHaveBeenCalledExactlyOnceWith(o.command);
    expect(o.proposal.admission.commands).toBe(false);
  },
);
it.each([false, true])(
  "successor/native recovery does not dispatch the retained reviewer command (delete=%s)",
  async (del) => {
    const h = harness(del),
      o = JSON.parse(JSON.stringify(h.prepare()));
    h.state.scope.session_id = id;
    h.state.surface = "native";
    const result = {
      ...records[`${h.prefix}_outcome`],
      current_scope: h.state.scope,
    };
    h.port.outcome.mockResolvedValue(result);
    expect(
      await createExpenseFxReviewClient(
        h.port,
        {
          scope: () => h.state.scope,
          source: () => h.state.source,
          assertCurrent: () => {
            if (h.state.disposed) throw Error("disposed");
          },
          surface: "native",
        },
        del,
      ).outcome(o, true),
    ).toEqual(result);
    expect(h.port.outcome).toHaveBeenCalledExactlyOnceWith(o.command, true);
    await expect(h.client.review(o, h.access)).rejects.toThrow();
    expect(h.port.review).not.toHaveBeenCalled();
  },
);
it.each([
  "closed",
  "native",
  "source",
  "user",
  "person",
  "family",
  "trip",
  "session",
  "disposed",
  "resolved",
  "changed-business",
  "wrong-detail",
  "wrong-dialect",
  "changed-hash",
] as const)("refuses %s before review I/O", async (kind) => {
  const h = harness(),
    o = structuredClone(h.prepare()),
    a = structuredClone(h.access);
  if (kind === "closed") a.admission.commands = false;
  if (kind === "native") h.state.surface = "native";
  if (kind === "source") h.state.source = "https://other.invalid";
  if (["user", "person", "family", "trip", "session"].includes(kind))
    h.state.scope[`${kind}_id` as keyof typeof h.state.scope] = id as never;
  if (kind === "disposed") h.state.disposed = true;
  if (kind === "resolved") a.payload.resolution = "approved";
  if (kind === "changed-business")
    a.payload.original_business.context.desired.name = "Changed";
  if (kind === "wrong-detail") a.payload.proposal_id = id;
  if (kind === "changed-hash") a.payload.command_sha256 = "a".repeat(64);
  if (kind === "wrong-dialect")
    a.payload.format = "family.expense-fx-delete-proposal.v1";
  await expect(h.client.review(o, a)).rejects.toThrow();
  expect(h.port.review).not.toHaveBeenCalled();
});
it.each([
  "scope",
  "business-scope",
  "extra",
  "admission",
  "negative-authority",
  "wrong-trip",
  "sparse-list",
  "duplicate-list",
  "wrong-recorder",
  "wrong-money",
  "wrong-fx",
  "wrong-receipts",
  "wrong-hash",
  "wrong-operation",
  "changed-proposal",
  "wrong-current-scope",
] as const)("rejects malformed %s wire evidence", (kind) => {
  const h = harness(),
    p = structuredClone(h.access.payload),
    a = structuredClone(records.save_approved_ack),
    r = structuredClone(h.command);
  if (kind === "scope") delete p.scope.session_id;
  if (kind === "business-scope")
    p.original_business.scope = records.save_approved_author_command.scope;
  if (kind === "extra") p.original_business.observed_author_user_id = id;
  if (kind === "admission") p.admission.commands = true;
  if (kind === "negative-authority")
    p.original_business.context.money.authority.propose = false;
  if (kind === "wrong-trip") {
    const d = structuredClone(records.delete_approved_detail.payload);
    d.scope.trip_id = id;
    expect(() => parseExpenseFxProposal(d)).toThrow();
    return;
  }
  if (kind === "sparse-list" || kind === "duplicate-list") {
    const list = structuredClone(records.save_approved_list.payload);
    list.proposals =
      kind === "sparse-list"
        ? new Array(1)
        : [list.proposals[0], list.proposals[0]];
    expect(() => parseExpenseFxProposalList(list)).toThrow();
    return;
  }
  if (
    [
      "scope",
      "business-scope",
      "extra",
      "admission",
      "negative-authority",
      "wrong-trip",
    ].includes(kind)
  ) {
    expect(() => parseExpenseFxProposal(p)).toThrow();
    return;
  }
  if (kind === "wrong-recorder")
    a.result.state_after.fx.recorded_by_person_id = id;
  if (kind === "wrong-money") a.result.state_after.expense.total_minor = "1";
  if (kind === "wrong-fx") a.result.state_after.fx.rate = "2.00000000";
  if (kind === "wrong-receipts")
    a.result.receipt_state_sha256_after = "a".repeat(64);
  if (kind === "wrong-hash") r.command_sha256 = "a".repeat(64);
  if (kind === "wrong-operation") a.operation_id = id;
  if (kind === "changed-proposal") r.proposal_id = id;
  if (kind === "wrong-current-scope") {
    const out = structuredClone(records.save_approved_outcome);
    out.current_scope.user_id = id;
    expect(() => parseExpenseFxReviewerOutcome(out, r, p)).toThrow();
    return;
  }
  expect(() => parseExpenseFxReviewerAck(a, r, p)).toThrow();
});
it.each(["source", "identity", "surface", "disposed"] as const)(
  "fences a %s change across a response",
  async (kind) => {
    const h = harness(),
      o = h.prepare();
    h.port.review.mockImplementation(async () => {
      if (kind === "source") h.state.source = "https://other.invalid";
      if (kind === "identity") h.state.scope.session_id = id;
      if (kind === "surface") h.state.surface = "native";
      if (kind === "disposed") h.state.disposed = true;
      return records.save_approved_ack;
    });
    await expect(h.client.review(o, h.access)).rejects.toThrow();
  },
);
it.each([false, true])(
  "routes only the selected reviewer dialect (delete=%s)",
  async (del) => {
    const h = harness(del),
      call = vi.fn().mockResolvedValue(null),
      port = expenseFxReviewPort(call, del),
      trip = h.command.scope.trip_id;
    await port.list(trip);
    await port.detail(trip, h.command.proposal_id);
    await port.review(h.command);
    await port.outcome(h.command, true);
    const names = del
      ? [
          "get_family_expense_fx_delete_proposals_v1",
          "get_family_expense_fx_delete_proposal_v1",
          "review_family_expense_fx_delete_v1",
          "get_family_expense_fx_delete_review_outcome_v1",
        ]
      : [
          "get_family_expense_fx_proposals_v1",
          "get_family_expense_fx_proposal_v1",
          "review_family_expense_fx_command_v1",
          "get_family_expense_fx_review_outcome_v1",
        ];
    expect(call.mock.calls.map((x) => x[0])).toEqual(names);
    expect(call.mock.calls[3][1]).toEqual({
      p_command: h.command,
      p_cancel: true,
    });
    const other = harness(!del).command;
    expect(() => port.review(other)).toThrow();
    expect(call).toHaveBeenCalledTimes(4);
  },
);
it.each([
  "https://fixture.invalid/path",
  "https://name:password@fixture.invalid",
  "https://fixture.invalid?x=1",
  "https://fixture.invalid/#x",
])("refuses non-source intent URL %s", (source_url) => {
  const p = structuredClone(harness().prepare());
  p.source_url = source_url;
  expect(() => parseExpenseFxReviewOriginal(p)).toThrow();
});

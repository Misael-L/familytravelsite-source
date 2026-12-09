import fixture from "./settlementGovernanceSqlFixture.json";
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { calculateSettlementSnapshot } from "../src/lib/costs/settlementSnapshot";
import { parseSettlementMoney } from "../src/lib/costs/settlementBatch";
import {
  parseSettlementProposalContext,
  parseSettlementProposal,
  parseSettlementProposals,
  parseSettlementGovernanceCommand,
  parseSettlementGovernanceAck,
  parseSettlementGovernanceOriginal,
  parseSettlementGovernanceOutcome,
  createSettlementGovernanceClient,
} from "../src/lib/costs/settlementGovernance";
import {
  createExpenseFxRpc,
  settlementGovernancePort,
} from "../src/data/supabase/expenseFxRpc";
const actual: any = process.env.FAMILY_SETTLEMENT_GOVERNANCE_SQL_FIXTURE
    ? JSON.parse(
        readFileSync(
          process.env.FAMILY_SETTLEMENT_GOVERNANCE_SQL_FIXTURE,
          "utf8",
        ),
      )
    : fixture,
  r = actual.records,
  c = parseSettlementGovernanceCommand(r.propose_command),
  review = parseSettlementGovernanceCommand(r.review_command),
  source = "http://127.0.0.1:58071";
if (c.kind !== "propose") throw Error("Author fixture required");
const context = c.context,
  query = {
    trip_id: c.scope.trip_id,
    mode: context.business.mode,
    selection: context.business.selection,
    metadata: context.business.metadata,
  };
const original = (command: any = c, proposal: any = null) =>
  parseSettlementGovernanceOriginal({
    format: "family.settlement-governance-original.v1",
    source_url: source,
    command,
    proposal,
  });
const config = vi.hoisted(() => ({
  source: "http://127.0.0.1:58071",
  client: {} as any,
  rpc: vi.fn(),
  auth: vi.fn(),
}));
vi.mock("../src/data/supabase/client", () => ({
  getSupabaseBrowserClient: () => config.client,
}));
vi.mock("../src/data/supabase/env", () => ({
  getSupabaseUrl: () => config.source,
}));
vi.mock("../src/data/supabase/stayRpc", () => ({
  stayAuthIdentity: () => config.auth(),
}));
beforeEach(() => {
  config.source = source;
  config.rpc.mockReset();
  config.auth
    .mockReset()
    .mockResolvedValue({
      user_id: c.scope.user_id,
      session_id: c.scope.session_id,
    });
  config.client = { rpc: config.rpc };
});
it.each(Object.keys(actual.cohorts))(
  "matches PostgreSQL and TypeScript on the actual %s cohort",
  (key) => {
    const p = actual.cohorts[key],
      m = calculateSettlementSnapshot(p.snapshot);
    expect(parseSettlementMoney(p.money)).toEqual({
      format: "family.settlement-money.v1",
      currency: m.currency,
      status: m.status,
      reasons: m.reasons,
      money: m.money,
    });
  },
);
it("preserves immutable author context and independently scoped reviewer data", () => {
  expect(parseSettlementProposalContext(context)).toEqual(context);
  expect(parseSettlementProposal(r.proposal)).toEqual(r.proposal);
  expect(parseSettlementProposals(r.proposal_list)).toEqual(r.proposal_list);
  expect(r.proposal.scope.user_id).not.toBe(c.scope.user_id);
  expect(r.proposal.original_business).toEqual(context.business);
  expect(JSON.stringify(r.proposal.original_business)).not.toMatch(
    /session_id|user_id|scope/,
  );
  expect(
    parseSettlementGovernanceOriginal(JSON.parse(JSON.stringify(original()))),
  ).toEqual(original());
  expect(Object.isFrozen(original().command.scope)).toBe(true);
});
it.each(["propose", "review", "reject", "withdraw"])(
  "binds actual %s acknowledgement",
  (kind) => {
    const cmd = r[kind + "_command"],
      ack = r[kind + "_ack"];
    expect(cmd).toBeDefined();
    expect(ack).toBeDefined();
    expect(
      parseSettlementGovernanceAck(
        ack,
        cmd,
        kind === "review"
          ? r.proposal
          : kind === "withdraw"
            ? r.withdraw_proposal
            : undefined,
      ),
    ).toEqual(ack);
  },
);
it.each(["all", "noop", "multi", "cent", "wide"])(
  "binds actual %s approval to complete immutable business",
  (kind) => {
    const cmd = r[kind + "_review_command"],
      ack = r[kind + "_review_ack"],
      p = r[kind + "_proposal"];
    expect(cmd).toBeDefined();
    expect(ack).toBeDefined();
    expect(p).toBeDefined();
    expect(parseSettlementGovernanceAck(ack, cmd, p)).toEqual(ack);
  },
);
const invalid: Record<string, (p: any) => void> = {
  "unknown kind": (p) => (p.kind = "settle"),
  "wrong scope": (p) => (p.scope.session_id = p.operation_id),
  "native admission": (p) => (p.context.admission.native_controls = true),
  "extra business Auth": (p) => (p.context.business.scope = p.scope),
  "numeric minor amount": (p) =>
    (p.context.business.transfers[0].amount_minor = 1581),
  "client authored amount": (p) =>
    (p.context.business.transfers[0].amount_minor = "1580"),
  "wrong Trip": (p) => (p.context.business.trip_id = p.operation_id),
  "bad observation": (p) =>
    (p.context.business.observation.cohort_sha256 = "bad"),
  "float collection clock": (p) =>
    (p.context.business.observation.payment_collection_revision = 1),
  "wrong mode": (p) => (p.context.business.mode = "batch"),
  "all with quick selection": (p) => (p.context.business.mode = "all"),
  "invalid actual day": (p) =>
    (p.context.business.metadata.settled_on = "2026-02-30"),
  "oversized note": (p) =>
    (p.context.business.metadata.note = "x".repeat(20001)),
  "lost remaining debt": (p) => {
    p.context.business.money.money.balances = [];
    p.context.business.money.money.flows = [];
  },
  "extra replay control": (p) => (p.replay = true),
};
it.each(Object.keys(invalid))("refuses %s original before dispatch", (key) => {
  const p = structuredClone(c);
  invalid[key](p);
  expect(() => parseSettlementGovernanceCommand(p)).toThrow();
});
it.each(["blocked_context", "unknown_context"])(
  "preserves %s for reading while refusing an author command",
  (key) => {
    const q = parseSettlementProposalContext(r[key]);
    expect(q.admission.commands).toBe(false);
    expect(() => original({ ...c, scope: q.scope, context: q })).toThrow();
  },
);
it.each([
  "accept",
  "note",
  "missing choice",
  "identity",
  "hash",
  "extra",
] as const)("refuses invalid reviewer %s", (kind) => {
  const p: any = structuredClone(review);
  if (kind === "accept") p.accept = "true";
  if (kind === "note") p.note = "x".repeat(20001);
  if (kind === "missing choice") delete p.accept;
  if (kind === "identity") p.operation_id = p.proposal_id;
  if (kind === "hash") p.command_sha256 = "bad";
  if (kind === "extra") p.transfers = context.business.transfers;
  expect(() => parseSettlementGovernanceCommand(p)).toThrow();
});
it.each([
  "mode",
  "amount",
  "date",
  "note",
  "actor",
  "clock",
  "decision",
  "operation",
  "missing result",
  "missing child",
  "partial money",
  "proposal",
] as const)("refuses changed approval %s", (kind) => {
  const a = structuredClone(r.review_ack);
  if (kind === "mode") a.mode = "all";
  if (kind === "amount") a.result.payments[0].source.amount_minor = "1580";
  if (kind === "date") a.result.payments[0].settled_on = "2026-02-04";
  if (kind === "note") a.result.payments[0].note = "Changed";
  if (kind === "actor")
    a.result.payments[0].created_by_person_id = c.scope.person_id;
  if (kind === "clock") a.result.payment_collection_revision_after = "999";
  if (kind === "decision") a.decision = "rejected";
  if (kind === "operation") a.operation_id = c.operation_id;
  if (kind === "missing result") a.result = null;
  if (kind === "missing child") a.result.payments = [];
  if (kind === "partial money") {
    a.result.money_after.money.balances = [];
    a.result.money_after.money.flows = [];
  }
  if (kind === "proposal") a.proposal_id = c.operation_id;
  expect(() => parseSettlementGovernanceAck(a, review, r.proposal)).toThrow();
});
it("a proposal cannot claim a published batch result", () => {
  const a = structuredClone(r.propose_ack);
  a.result = r.review_ack.result;
  expect(() => parseSettlementGovernanceAck(a, c)).toThrow();
});
it.each(["unknown_outcome", "successor_review_outcome", "superseded_outcome"])(
  "parses actual %s without replay",
  (key) => {
    const cmd =
      key === "unknown_outcome"
        ? c
        : key === "superseded_outcome"
          ? r.superseded_command
          : review;
    expect(
      parseSettlementGovernanceOutcome(
        r[key],
        cmd,
        key === "unknown_outcome" ? undefined : r.proposal,
      ),
    ).toEqual(r[key]);
  },
);
it("foreign recovery scope refuses", () => {
  const o = structuredClone(r.successor_review_outcome);
  o.current_scope.user_id = c.scope.user_id;
  expect(() =>
    parseSettlementGovernanceOutcome(o, review, r.proposal),
  ).toThrow();
});
it("transport maps exact context, author, outcome, list, detail and export routes", async () => {
  const call = createExpenseFxRpc(),
    port = settlementGovernancePort(call);
  config.rpc.mockResolvedValue({ data: context, error: null });
  expect(await port.context(query)).toEqual(context);
  expect(config.rpc).toHaveBeenLastCalledWith(
    "get_family_settlement_proposal_context_v1",
    {
      p_trip_id: query.trip_id,
      p_mode: query.mode,
      p_selection: query.selection,
      p_metadata: query.metadata,
    },
  );
  config.rpc.mockResolvedValue({ data: r.propose_ack, error: null });
  expect(await port.save(c)).toEqual(r.propose_ack);
  expect(config.rpc).toHaveBeenLastCalledWith(
    "save_family_settlement_governance_v1",
    { p_command: c },
  );
  await port.outcome(c, false);
  expect(config.rpc).toHaveBeenLastCalledWith(
    "get_family_settlement_governance_outcome_v1",
    { p_command: c, p_cancel: false },
  );
  await port.list(query.trip_id);
  expect(config.rpc).toHaveBeenLastCalledWith(
    "get_family_settlement_proposals_v1",
    { p_trip_id: query.trip_id },
  );
  await port.detail(query.trip_id, r.propose_ack.proposal_id);
  expect(config.rpc).toHaveBeenLastCalledWith(
    "get_family_settlement_proposal_v1",
    { p_trip_id: query.trip_id, p_proposal_id: r.propose_ack.proposal_id },
  );
  await call("request_family_settlement_governance_export_v1", {
    p_family_id: c.scope.family_id,
  });
  expect(config.rpc).toHaveBeenLastCalledWith(
    "request_family_settlement_governance_export_v1",
    { p_family_id: c.scope.family_id },
  );
});
it("invalid commands refuse before authentication", async () => {
  await expect(
    settlementGovernancePort(createExpenseFxRpc()).save({
      ...c,
      kind: "other",
    } as any),
  ).rejects.toThrow();
  expect(config.auth).not.toHaveBeenCalled();
  expect(config.rpc).not.toHaveBeenCalled();
});
it("successor transport may inspect but cannot save the reviewer original", async () => {
  config.auth.mockResolvedValue({
    user_id: review.scope.user_id,
    session_id: r.successor_review_outcome.current_scope.session_id,
  });
  await expect(
    settlementGovernancePort(createExpenseFxRpc()).save(review),
  ).rejects.toThrow();
  expect(config.rpc).not.toHaveBeenCalled();
  config.rpc.mockResolvedValue({
    data: r.successor_review_outcome,
    error: null,
  });
  expect(
    await settlementGovernancePort(createExpenseFxRpc()).outcome(review, false),
  ).toEqual(r.successor_review_outcome);
});
it.each(["source", "client", "identity"])(
  "drops late transport result after %s changes",
  async (key) => {
    config.rpc.mockImplementation(async () => {
      if (key === "source") config.source = "https://changed.invalid";
      if (key === "client") config.client = {};
      if (key === "identity")
        config.auth.mockResolvedValue({
          user_id: c.operation_id,
          session_id: c.scope.session_id,
        });
      return { data: r.propose_ack, error: null };
    });
    await expect(
      settlementGovernancePort(createExpenseFxRpc()).save(c),
    ).rejects.toThrow();
    expect(config.rpc).toHaveBeenCalledTimes(1);
  },
);
function setup(reviewer = false) {
  let live = true,
    url = source,
    scope = structuredClone(reviewer ? review.scope : c.scope);
  const owner = {
      source: () => url,
      scope: () => scope,
      surface: "web" as const,
      assertCurrent: () => {
        if (!live) throw Error("Retired");
      },
    },
    port = {
      context: vi.fn().mockResolvedValue(context),
      list: vi.fn().mockResolvedValue(r.proposal_list),
      detail: vi.fn().mockResolvedValue(r.proposal),
      save: vi.fn().mockResolvedValue(reviewer ? r.review_ack : r.propose_ack),
      outcome: vi.fn().mockResolvedValue(r.successor_review_outcome),
    };
  return {
    port,
    client: createSettlementGovernanceClient(port, owner),
    retire: () => {
      live = false;
    },
    change: () => {
      url = "https://changed.invalid";
    },
    successor: () => {
      scope = structuredClone(r.successor_review_outcome.current_scope);
    },
  };
}
it("prepares without publication and never retries a lost reply automatically", async () => {
  const x = setup(),
    o = await x.client.prepare(query, c.operation_id);
  expect(o).toEqual(original());
  expect(x.port.save).not.toHaveBeenCalled();
  x.port.save.mockRejectedValue(Error("Lost reply"));
  await expect(x.client.dispatch(o)).rejects.toThrow("Lost reply");
  expect(x.port.save).toHaveBeenCalledTimes(1);
  expect(x.port.outcome).not.toHaveBeenCalled();
});
it("cold successor recovers retained review without rebuilding or dispatching", async () => {
  const x = setup(true),
    o = JSON.parse(JSON.stringify(original(review, r.proposal)));
  x.successor();
  expect((await x.client.inspect(o)).acknowledgement).toEqual(r.review_ack);
  await expect(x.client.dispatch(o)).rejects.toThrow();
  expect(x.port.context).not.toHaveBeenCalled();
  expect(x.port.detail).not.toHaveBeenCalled();
  expect(x.port.save).not.toHaveBeenCalled();
});
it("prepares a decision only for the matching eligible descriptor", () => {
  const x = setup(true);
  expect(
    x.client.prepareDecision(r.proposal, review.operation_id, {
      accept: true,
      note: "Reviewed exactly",
    }),
  ).toEqual(original(review, r.proposal));
  const p = structuredClone(r.proposal);
  p.can_review = false;
  expect(() =>
    x.client.prepareDecision(p, review.operation_id, {
      accept: true,
      note: null,
    }),
  ).toThrow();
});
it.each(["retirement", "source"])(
  "suppresses pending author result after %s",
  async (key) => {
    const x = setup();
    x.port.save.mockImplementation(async () => {
      if (key === "retirement") x.retire();
      else x.change();
      return r.propose_ack;
    });
    await expect(x.client.dispatch(original())).rejects.toThrow();
  },
);

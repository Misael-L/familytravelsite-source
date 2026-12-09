import fixture from "./paymentGovernanceSqlFixture.json";
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import {
  parsePaymentProposalContext,
  parsePaymentProposal,
  parsePaymentProposals,
  parsePaymentGovernanceCommand,
  parsePaymentGovernanceAck,
  parsePaymentGovernanceOriginal,
  parsePaymentGovernanceOutcome,
  createPaymentGovernanceClient,
} from "../src/lib/costs/paymentGovernance";
import {
  createExpenseFxRpc,
  paymentGovernancePort,
} from "../src/data/supabase/expenseFxRpc";
const actual: any = process.env.FAMILY_PAYMENT_GOVERNANCE_SQL_FIXTURE
    ? JSON.parse(
        readFileSync(process.env.FAMILY_PAYMENT_GOVERNANCE_SQL_FIXTURE, "utf8"),
      )
    : fixture,
  r = actual.records,
  c = parsePaymentGovernanceCommand(r.propose_command),
  review = parsePaymentGovernanceCommand(r.review_command),
  source = "http://127.0.0.1:58071";
if (c.kind !== "propose") throw Error("Propose fixture required");
const context = c.context;
const original = (command: any = c, proposal: any = null) =>
  parsePaymentGovernanceOriginal({
    format: "family.payment-governance-original.v1",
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
it("preserves immutable author context and independently scoped reviewer descriptor", () => {
  expect(parsePaymentProposalContext(context)).toEqual(context);
  expect(parsePaymentProposal(r.proposal)).toEqual(r.proposal);
  expect(parsePaymentProposals(r.proposal_list)).toEqual(r.proposal_list);
  expect(r.proposal.scope.user_id).not.toBe(c.scope.user_id);
  expect(r.proposal.original_business).toEqual(context.business);
  expect(JSON.stringify(r.proposal.original_business)).not.toMatch(
    /session_id|user_id|scope/,
  );
  expect(
    parsePaymentGovernanceOriginal(JSON.parse(JSON.stringify(original()))),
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
      parsePaymentGovernanceAck(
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
it.each(["replace", "delete", "legacy", "fault"])(
  "binds actual %s approval to immutable business",
  (kind) => {
    const cmd = r[kind + "_review_command"],
      ack = r[kind + "_review_ack"],
      proposal = r[kind + "_proposal"];
    expect(cmd).toBeDefined();
    expect(ack).toBeDefined();
    expect(proposal).toBeDefined();
    expect(parsePaymentGovernanceAck(ack, cmd, proposal)).toEqual(ack);
  },
);
const invalid: Record<string, (p: any) => void> = {
  "unknown kind": (p) => (p.kind = "settle_all"),
  "wrong scope": (p) => (p.scope.session_id = p.operation_id),
  "native admission": (p) => (p.context.admission.native_controls = true),
  "extra business Auth": (p) => (p.context.business.scope = p.scope),
  "numeric amount": (p) => (p.context.business.desired.amount = 1.23),
  "invalid day": (p) => (p.context.business.desired.settled_on = "2026-02-30"),
  "wrong Trip": (p) => (p.context.business.trip_id = p.operation_id),
  "invalid observation": (p) =>
    (p.context.business.observation.cohort_sha256 = "bad"),
  "float collection clock": (p) =>
    (p.context.business.observation.payment_collection_revision = 1),
  "incoherent action": (p) => (p.context.business.action = "delete"),
  "unknown source precision": (p) =>
    (p.context.business.desired.fx_selection.source.minor_unit = 99),
  "payment key as operation": (p) =>
    (p.operation_id = p.context.business.payment_id),
  "extra replay control": (p) => (p.replay = true),
};
it.each(Object.keys(invalid))("refuses %s original before dispatch", (key) => {
  const p = structuredClone(c);
  invalid[key](p);
  expect(() => parsePaymentGovernanceCommand(p)).toThrow();
});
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
  if (kind === "extra") p.payment_id = context.business.payment_id;
  expect(() => parsePaymentGovernanceCommand(p)).toThrow();
});
it.each([
  "payment",
  "amount",
  "date",
  "actor",
  "clock",
  "decision",
  "operation",
  "missing result",
  "proposal",
] as const)("refuses changed approval %s", (kind) => {
  const a = structuredClone(r.review_ack);
  if (kind === "payment") a.result.payment_id = c.operation_id;
  if (kind === "amount") a.result.state_after.source.amount_minor = "122";
  if (kind === "date") a.result.state_after.settled_on = "2026-02-04";
  if (kind === "actor")
    a.result.state_after.created_by_person_id = c.scope.person_id;
  if (kind === "clock") a.result.payment_collection_revision_after = "999";
  if (kind === "decision") a.decision = "rejected";
  if (kind === "operation") a.operation_id = c.operation_id;
  if (kind === "missing result") a.result = null;
  if (kind === "proposal") a.proposal_id = c.operation_id;
  expect(() => parsePaymentGovernanceAck(a, review, r.proposal)).toThrow();
});
it("a proposal receipt cannot claim a published financial result", () => {
  const a = structuredClone(r.propose_ack);
  a.result = r.review_ack.result;
  expect(() => parsePaymentGovernanceAck(a, c)).toThrow();
});
it.each(["unknown_outcome", "successor_review_outcome", "superseded_outcome"])(
  "parses actual %s without replay",
  (key) => {
    const command =
      key === "unknown_outcome"
        ? c
        : key === "superseded_outcome"
          ? r.superseded_command
          : review;
    expect(
      parsePaymentGovernanceOutcome(
        r[key],
        command,
        key === "unknown_outcome" ? undefined : r.proposal,
      ),
    ).toEqual(r[key]);
  },
);
it("foreign recovery scope refuses", () => {
  const o = structuredClone(r.successor_review_outcome);
  o.current_scope.user_id = c.scope.user_id;
  expect(() => parsePaymentGovernanceOutcome(o, review, r.proposal)).toThrow();
});
it("transport dispatches only the explicit proposal endpoints", async () => {
  const port = paymentGovernancePort(createExpenseFxRpc());
  config.rpc.mockResolvedValue({ data: context, error: null });
  expect(
    await port.context(
      c.scope.trip_id,
      context.business.payment_id,
      context.business.desired,
    ),
  ).toEqual(context);
  expect(config.rpc).toHaveBeenLastCalledWith(
    "get_family_payment_proposal_context_v1",
    {
      p_trip_id: c.scope.trip_id,
      p_payment_id: context.business.payment_id,
      p_desired: context.business.desired,
    },
  );
  config.rpc.mockResolvedValue({ data: r.propose_ack, error: null });
  expect(await port.save(c)).toEqual(r.propose_ack);
  expect(config.rpc).toHaveBeenLastCalledWith(
    "save_family_payment_governance_v1",
    { p_command: c },
  );
});
it("invalid commands refuse before authentication", async () => {
  await expect(
    paymentGovernancePort(createExpenseFxRpc()).save({
      ...c,
      kind: "other",
    } as any),
  ).rejects.toThrow();
  expect(config.auth).not.toHaveBeenCalled();
  expect(config.rpc).not.toHaveBeenCalled();
});
it("successor transport may inspect the reviewer original but cannot save it", async () => {
  config.auth.mockResolvedValue({
    user_id: review.scope.user_id,
    session_id: r.successor_review_outcome.current_scope.session_id,
  });
  await expect(
    paymentGovernancePort(createExpenseFxRpc()).save(review),
  ).rejects.toThrow();
  expect(config.rpc).not.toHaveBeenCalled();
  config.rpc.mockResolvedValue({
    data: r.successor_review_outcome,
    error: null,
  });
  expect(
    await paymentGovernancePort(createExpenseFxRpc()).outcome(review, false),
  ).toEqual(r.successor_review_outcome);
});
it.each(["source", "client", "identity"])(
  "discards late transport result after %s changes",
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
      paymentGovernancePort(createExpenseFxRpc()).save(c),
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
    client: createPaymentGovernanceClient(port, owner),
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
it("prepares author original without publishing and never retries a lost reply", async () => {
  const x = setup(),
    o = await x.client.prepare(
      c.scope.trip_id,
      context.business.payment_id,
      context.business.desired,
      c.operation_id,
    );
  expect(o).toEqual(original());
  expect(x.port.save).not.toHaveBeenCalled();
  x.port.save.mockRejectedValue(Error("Lost reply"));
  await expect(x.client.dispatch(o)).rejects.toThrow("Lost reply");
  expect(x.port.save).toHaveBeenCalledTimes(1);
  expect(x.port.outcome).not.toHaveBeenCalled();
});
it("cold successor recovers review without rebuilding or dispatching", async () => {
  const x = setup(true),
    o = JSON.parse(JSON.stringify(original(review, r.proposal)));
  x.successor();
  expect((await x.client.inspect(o)).acknowledgement).toEqual(r.review_ack);
  await expect(x.client.dispatch(o)).rejects.toThrow();
  expect(x.port.context).not.toHaveBeenCalled();
  expect(x.port.detail).not.toHaveBeenCalled();
  expect(x.port.save).not.toHaveBeenCalled();
});
it("prepares a decision only for the retained matching reviewer descriptor", () => {
  const x = setup(true);
  const o = x.client.prepareDecision(r.proposal, review.operation_id, {
    accept: true,
    note: "Reviewed exactly",
  });
  expect(o).toEqual(original(review, r.proposal));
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
  "suppresses pending author receipt after %s",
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

import sqlWire from "./settlementBatchesSqlFixture.json";
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import { calculateSettlementSnapshot } from "../src/lib/costs/settlementSnapshot";
import {
  parseSettlementMoney,
  parseSettlementContext,
  parseSettlementBatchCommand,
  parseSettlementBatchAck,
  parseSettlementBatchOutcome,
  parseSettlementBatchOriginal,
  prepareSettlementBatchOriginal,
  createSettlementBatchClient,
} from "../src/lib/costs/settlementBatch";
import {
  createExpenseFxRpc,
  settlementBatchPort,
} from "../src/data/supabase/expenseFxRpc";
const actual: any = process.env.FAMILY_SETTLEMENT_BATCH_SQL_FIXTURE
  ? JSON.parse(
      readFileSync(process.env.FAMILY_SETTLEMENT_BATCH_SQL_FIXTURE, "utf8"),
    )
  : sqlWire;
const records = actual.records,
  c = parseSettlementBatchCommand(records.quick_command),
  ack = records.quick_ack;
const source = "http://127.0.0.1:58071";
const original = () =>
  prepareSettlementBatchOriginal(source, c.operation_id, c.context);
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
  config.auth.mockReset().mockResolvedValue({
    user_id: c.scope.user_id,
    session_id: c.scope.session_id,
  });
  config.client = { rpc: config.rpc };
});
it.each(Object.keys(actual.cohorts))(
  "matches PostgreSQL and TypeScript for the actual %s cohort",
  (key) => {
    const pair = actual.cohorts[key],
      computed = calculateSettlementSnapshot(pair.snapshot);
    expect(parseSettlementMoney(pair.money)).toEqual({
      format: "family.settlement-money.v1",
      currency: computed.currency,
      status: computed.status,
      reasons: computed.reasons,
      money: computed.money,
    });
  },
);
it.each(["quick", "all", "multi", "noop", "high", "cent"])(
  "binds the complete actual %s receipt",
  (key) => {
    expect(records[key + "_command"]).toBeDefined();
    expect(records[key + "_ack"]).toBeDefined();
    expect(parseSettlementBatchCommand(records[key + "_command"])).toEqual(
      records[key + "_command"],
    );
    expect(
      parseSettlementBatchAck(records[key + "_ack"], records[key + "_command"]),
    ).toEqual(records[key + "_ack"]);
  },
);
it("preserves immutable source-bound originals across a cold JSON restart", () => {
  const o = original();
  expect(parseSettlementBatchOriginal(JSON.parse(JSON.stringify(o)))).toEqual(
    o,
  );
  expect(Object.isFrozen(o.command.context.money.money!.balances)).toBe(true);
  expect(o).not.toHaveProperty("replay");
});
const badCommand: Record<string, (p: any) => void> = {
  "authored transfer amount": (p) =>
    (p.context.transfers[0].amount_minor = "1580"),
  "number amount": (p) => (p.context.transfers[0].amount_minor = 1581),
  "scope mismatch": (p) => (p.scope.session_id = p.operation_id),
  "unknown money": (p) => (p.context.money.money = null),
  "wrong mode": (p) => (p.context.mode = "batch"),
  "all with selection": (p) => (p.context.mode = "all"),
  "same participant": (p) =>
    (p.context.selection.to_person_id = p.context.selection.from_person_id),
  "invented flow": (p) => (p.context.selection.from_person_id = p.operation_id),
  "float generation": (p) =>
    (p.context.observation.payment_collection_revision = 0),
  "negative generation": (p) =>
    (p.context.observation.expense_collection_revision = "-1"),
  "bad observation": (p) => (p.context.observation.cohort_sha256 = "bad"),
  "invalid date": (p) => (p.context.metadata.settled_on = "2026-02-30"),
  "oversize note": (p) => (p.context.metadata.note = "x".repeat(20001)),
  "native UI admission": (p) => (p.context.admission.native_controls = true),
  "blocked command": (p) => {
    p.context.blockers = [
      {
        person_id: p.context.transfers[0].from_person_id,
        reason: "inactive_or_removed",
      },
    ];
    p.context.admission.commands = false;
  },
  "extra field": (p) => (p.replay_allowed = true),
  "unbalanced vector": (p) =>
    (p.context.money.money.balances[0].amount_minor = "1"),
  "invented subtotal": (p) => (p.context.money.money.projected_minor = "1"),
  "duplicate Person": (p) =>
    p.context.money.money.balances.push(p.context.money.money.balances[0]),
};
it.each(Object.keys(badCommand))("refuses %s before dispatch", (key) => {
  const p = structuredClone(c);
  badCommand[key](p);
  expect(() => parseSettlementBatchCommand(p)).toThrow();
});
const badAck: Record<string, (a: any) => void> = {
  "missing child": (a) => (a.payments = []),
  "changed amount": (a) => (a.payments[0].source.amount_minor = "1580"),
  "changed currency": (a) => (a.payments[0].source.currency_code = "EUR"),
  "wrong pair": (a) => (a.payments[0].to_person_id = c.operation_id),
  "duplicate child": (a) => a.payments.push(a.payments[0]),
  "wrong Trip": (a) => (a.trip_id = c.operation_id),
  "wrong operation": (a) => (a.operation_id = c.scope.trip_id),
  "nonidentity FX": (a) => (a.payments[0].fx.provenance.kind = "manual"),
  "nonidentity rate": (a) => (a.payments[0].fx.rate = "1.25"),
  "wrong actor": (a) => (a.payments[0].created_by_person_id = c.operation_id),
  "wrong date": (a) => (a.payments[0].settled_on = "2026-02-04"),
  "changed note": (a) => (a.payments[0].note = "Changed after capture"),
  "wrong Trip revision": (a) => a.trip_revision_after++,
  "wrong payment clock": (a) => (a.payment_collection_revision_after = "0"),
  "wrong expense clock": (a) => (a.expense_collection_revision = "0"),
  "wrong paid total": (a) => (a.money_after.money.payments_minor = "0"),
  "lost remaining debt": (a) => {
    a.money_after.money.balances = [];
    a.money_after.money.flows = [];
  },
  "changed original subtotal": (a) =>
    (a.money_before.money.projected_minor = "0"),
  "replay authority": (a) => (a.replay = true),
};
it.each(Object.keys(badAck))("refuses a %s receipt", (key) => {
  const a = structuredClone(ack);
  badAck[key](a);
  expect(() => parseSettlementBatchAck(a, c)).toThrow();
});
it("retains removed participant debt as a blocked context", () => {
  const context = parseSettlementContext(records.inactive_context);
  expect(context.admission.commands).toBe(false);
  expect(context.money.money!.flows[0].amount_minor).toBe("100");
  expect(() =>
    prepareSettlementBatchOriginal(source, c.operation_id, context),
  ).toThrow();
});
it.each(["unknown_outcome", "successor_outcome", "cancel_outcome"])(
  "parses actual %s without issuing a new command",
  (key) => {
    const cmd = key === "cancel_outcome" ? records.cancel_command : c;
    expect(parseSettlementBatchOutcome(records[key], cmd)).toEqual(
      records[key],
    );
  },
);
it("refuses a foreign account inspecting the old original", () => {
  const o = structuredClone(records.successor_outcome);
  o.current_scope.user_id = c.operation_id;
  expect(() => parseSettlementBatchOutcome(o, c)).toThrow();
});
it("maps the exact four settlement RPC routes with session fencing", async () => {
  const port = settlementBatchPort(createExpenseFxRpc());
  const q = {
    trip_id: c.scope.trip_id,
    mode: c.context.mode,
    selection: c.context.selection,
    metadata: c.context.metadata,
  };
  config.rpc.mockResolvedValue({ data: c.context, error: null });
  expect(await port.context(q)).toEqual(c.context);
  expect(config.rpc).toHaveBeenLastCalledWith(
    "get_family_settlement_batch_context_v1",
    {
      p_trip_id: q.trip_id,
      p_mode: q.mode,
      p_selection: q.selection,
      p_metadata: q.metadata,
    },
  );
  config.rpc.mockResolvedValue({ data: ack, error: null });
  expect(await port.save(c)).toEqual(ack);
  expect(config.rpc).toHaveBeenLastCalledWith(
    "save_family_settlement_batch_v1",
    { p_command: c },
  );
  config.rpc.mockResolvedValue({ data: records.unknown_outcome, error: null });
  await port.outcome(c, false);
  expect(config.rpc).toHaveBeenLastCalledWith(
    "get_family_settlement_batch_outcome_v1",
    { p_command: c, p_cancel: false },
  );
  config.rpc.mockResolvedValue({ data: null, error: null });
  await createExpenseFxRpc()("request_family_settlement_export_v1", {
    p_family_id: c.scope.family_id,
  });
  expect(config.rpc).toHaveBeenLastCalledWith(
    "request_family_settlement_export_v1",
    { p_family_id: c.scope.family_id },
  );
});
it("invalid transport input refuses before authentication", async () => {
  await expect(
    createExpenseFxRpc()("save_family_settlement_batch_v1", {
      p_command: { ...c, format: "bad" } as any,
    }),
  ).rejects.toThrow();
  expect(config.auth).not.toHaveBeenCalled();
  expect(config.rpc).not.toHaveBeenCalled();
});
it("successor transport may inspect but cannot redispatch", async () => {
  config.auth.mockResolvedValue({
    user_id: c.scope.user_id,
    session_id: records.successor_outcome.current_scope.session_id,
  });
  await expect(
    settlementBatchPort(createExpenseFxRpc()).save(c),
  ).rejects.toThrow();
  expect(config.rpc).not.toHaveBeenCalled();
  config.rpc.mockResolvedValue({
    data: records.successor_outcome,
    error: null,
  });
  expect(
    await settlementBatchPort(createExpenseFxRpc()).outcome(c, false),
  ).toEqual(records.successor_outcome);
});
it.each(["source", "client", "identity"])(
  "drops a late transport reply after %s changes",
  async (key) => {
    config.rpc.mockImplementation(async () => {
      if (key === "source") config.source = "https://changed.invalid";
      if (key === "client") config.client = {};
      if (key === "identity")
        config.auth.mockResolvedValue({
          user_id: c.operation_id,
          session_id: c.scope.session_id,
        });
      return { data: ack, error: null };
    });
    await expect(
      settlementBatchPort(createExpenseFxRpc()).save(c),
    ).rejects.toThrow();
    expect(config.rpc).toHaveBeenCalledTimes(1);
  },
);
function setup() {
  let live = true,
    url = source,
    scope = structuredClone(c.scope);
  const owner = {
      source: () => url,
      scope: () => scope,
      surface: "web" as const,
      assertCurrent: () => {
        if (!live) throw Error("Retired");
      },
    },
    port = {
      context: vi.fn().mockResolvedValue(c.context),
      save: vi.fn().mockResolvedValue(ack),
      outcome: vi.fn().mockResolvedValue(records.successor_outcome),
    };
  return {
    port,
    client: createSettlementBatchClient(port, owner),
    retire: () => {
      live = false;
    },
    change: () => {
      url = "https://changed.invalid";
    },
    successor: () => {
      scope = structuredClone(records.successor_outcome.current_scope);
    },
  };
}
it("cold successor recovers the persisted original without rebuilding or saving", async () => {
  const x = setup();
  x.successor();
  expect(
    (await x.client.inspect(JSON.parse(JSON.stringify(original()))))
      .acknowledgement,
  ).toEqual(ack);
  await expect(x.client.dispatch(original())).rejects.toThrow();
  expect(x.port.context).not.toHaveBeenCalled();
  expect(x.port.save).not.toHaveBeenCalled();
});
it("lost reply requires explicit inspection and never retries automatically", async () => {
  const x = setup(),
    q = {
      trip_id: c.scope.trip_id,
      mode: c.context.mode,
      selection: c.context.selection,
      metadata: c.context.metadata,
    };
  const o = await x.client.prepare(q, c.operation_id);
  expect(o).toEqual(original());
  x.port.save.mockRejectedValue(Error("Lost reply"));
  await expect(x.client.dispatch(o)).rejects.toThrow("Lost reply");
  expect(x.port.save).toHaveBeenCalledTimes(1);
  expect(x.port.outcome).not.toHaveBeenCalled();
});
it.each(["retirement", "source"])(
  "suppresses pending result after %s changes",
  async (key) => {
    const x = setup();
    x.port.save.mockImplementation(async () => {
      if (key === "retirement") x.retire();
      else x.change();
      return ack;
    });
    await expect(x.client.dispatch(original())).rejects.toThrow();
  },
);

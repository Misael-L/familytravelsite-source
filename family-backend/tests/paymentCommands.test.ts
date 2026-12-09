import sqlWire from "./paymentCommandsSqlFixture.json";
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import {
  parsePaymentDesired,
  parsePaymentContext,
  parsePaymentCommand,
  parsePaymentAck,
  parsePaymentOriginal,
  parsePaymentOutcome,
  preparePaymentOriginal,
  createPaymentClient,
} from "../src/lib/costs/paymentCommand";
import {
  createExpenseFxRpc,
  paymentCommandPort,
} from "../src/data/supabase/expenseFxRpc";
const records: Record<string, any> = process.env
  .FAMILY_PAYMENT_COMMAND_SQL_FIXTURE
  ? JSON.parse(
      readFileSync(process.env.FAMILY_PAYMENT_COMMAND_SQL_FIXTURE, "utf8"),
    ).records
  : sqlWire.records;
const c = parsePaymentCommand(records.create_command),
  ack = records.create_ack;
const original = () =>
  preparePaymentOriginal("http://127.0.0.1:58071", c.operation_id, c.context);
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
  config.source = "http://127.0.0.1:58071";
  config.rpc.mockReset();
  config.auth.mockReset().mockResolvedValue({
    user_id: c.scope.user_id,
    session_id: c.scope.session_id,
  });
  config.client = { rpc: config.rpc };
});
it("preserves exact immutable originals across a cold JSON round trip", () => {
  const o = original();
  expect(parsePaymentOriginal(JSON.parse(JSON.stringify(o)))).toEqual(o);
  expect(Object.isFrozen(o.command.context.desired)).toBe(true);
  expect(parsePaymentAck(ack, c)).toEqual(ack);
  expect(o).not.toHaveProperty("replay");
});
it.each(["create", "replace", "delete", "noop", "legacy", "manual", "high"])(
  "binds actual SQL %s receipts when present",
  (kind) => {
    if (!records[kind + "_command"]) return;
    expect(
      parsePaymentAck(records[kind + "_ack"], records[kind + "_command"]),
    ).toEqual(records[kind + "_ack"]);
  },
);
const invalid: Record<string, (p: any) => void> = {
  "number money": (p) => {
    p.desired.amount = 5;
  },
  "wrong payment": (p) => {
    p.payment_id = p.operation_id;
  },
  scope: (p) => {
    p.scope = { ...p.scope, session_id: p.operation_id };
  },
  desire: (p) => {
    p.desired = { ...p.desired, note: "Edited later" };
  },
  "state action": (p) => {
    p.action = "replace";
  },
  native: (p) => {
    p.context.admission.native_controls = true;
  },
  propose: (p) => {
    p.context.authority.propose = true;
  },
  "future field": (p) => {
    p.unqualified = true;
  },
  generation: (p) => {
    p.context.observation.payment_collection_revision = "-1";
  },
  "float generation": (p) => {
    p.context.observation.expense_collection_revision = 0;
  },
  "bad hash": (p) => {
    p.context.observation.cohort_sha256 = "bad";
  },
  "bad day": (p) => {
    p.desired.settled_on = "2026-02-30";
    p.context.desired = structuredClone(p.desired);
  },
  "future batch": (p) => {
    p.action = "settle_all";
  },
};
it.each(Object.keys(invalid))("rejects %s command data", (key) => {
  const p = structuredClone(c);
  invalid[key](p);
  expect(() => parsePaymentCommand(p)).toThrow();
});
it.each([
  "identity",
  "money",
  "revision",
  "generation",
  "trip generation",
  "date",
  "FX",
  "metadata origin",
  "missing state",
] as const)("refuses changed %s receipt", (kind) => {
  const a = structuredClone(ack);
  if (kind === "identity") a.payment_id = c.operation_id;
  if (kind === "money") a.state_after.source.amount_minor = "501";
  if (kind === "revision") a.state_after.revision = "2";
  if (kind === "generation") a.payment_collection_revision_after = "2";
  if (kind === "trip generation") a.trip_revision_after++;
  if (kind === "date") a.state_after.settled_on = "2026-02-30";
  if (kind === "FX") a.state_after.fx.target.currency_code = "EUR";
  if (kind === "metadata origin")
    a.state_after.created_by_person_id = "invalid";
  if (kind === "missing state") a.state_after = null;
  expect(() => parsePaymentAck(a, c)).toThrow();
});
it("only a matching successor account may inspect an old original", () => {
  expect(
    parsePaymentOutcome(records.successor_outcome, c).acknowledgement,
  ).toEqual(ack);
  const r = structuredClone(records.successor_outcome);
  r.current_scope.user_id = c.operation_id;
  expect(() => parsePaymentOutcome(r, c)).toThrow();
});
it("dispatches exact new endpoints with authenticated source/session fencing", async () => {
  const call = createExpenseFxRpc(),
    port = paymentCommandPort(call);
  config.rpc.mockResolvedValue({ data: c.context, error: null });
  expect(await port.context(c.scope.trip_id, c.payment_id, c.desired)).toEqual(
    c.context,
  );
  expect(config.rpc).toHaveBeenLastCalledWith("get_family_payment_context_v1", {
    p_trip_id: c.scope.trip_id,
    p_payment_id: c.payment_id,
    p_desired: c.desired,
  });
  config.rpc.mockResolvedValue({ data: ack, error: null });
  expect(await port.save(c)).toEqual(ack);
  expect(config.rpc).toHaveBeenLastCalledWith(
    "save_family_payment_command_v1",
    { p_command: c },
  );
});
it("transport refuses invalid command input before authentication", async () => {
  await expect(
    createExpenseFxRpc()("save_family_payment_command_v1", {
      p_command: { ...c, action: "settle_all" } as any,
    }),
  ).rejects.toThrow();
  expect(config.auth).not.toHaveBeenCalled();
  expect(config.rpc).not.toHaveBeenCalled();
});
it("transport successor can inspect but cannot dispatch", async () => {
  config.auth.mockResolvedValue({
    user_id: c.scope.user_id,
    session_id: records.successor_outcome.current_scope.session_id,
  });
  await expect(
    createExpenseFxRpc()("save_family_payment_command_v1", { p_command: c }),
  ).rejects.toThrow();
  expect(config.rpc).not.toHaveBeenCalled();
  config.rpc.mockResolvedValue({
    data: records.successor_outcome,
    error: null,
  });
  await createExpenseFxRpc()("get_family_payment_outcome_v1", {
    p_command: c,
    p_cancel: false,
  });
  expect(config.rpc).toHaveBeenCalledExactlyOnceWith(
    "get_family_payment_outcome_v1",
    { p_command: c, p_cancel: false },
  );
});
it.each(["source", "client", "identity"] as const)(
  "drops transport reply after %s changes",
  async (kind) => {
    config.rpc.mockImplementation(async () => {
      if (kind === "source") config.source = "https://changed.invalid";
      if (kind === "client") config.client = {};
      if (kind === "identity")
        config.auth.mockResolvedValue({
          user_id: c.operation_id,
          session_id: c.scope.session_id,
        });
      return { data: ack, error: null };
    });
    await expect(
      createExpenseFxRpc()("save_family_payment_command_v1", { p_command: c }),
    ).rejects.toThrow();
    expect(config.rpc).toHaveBeenCalledTimes(1);
  },
);
function setup() {
  let live = true,
    source = "http://127.0.0.1:58071",
    current = structuredClone(c.scope);
  const port = {
    context: vi.fn().mockResolvedValue(c.context),
    save: vi.fn().mockResolvedValue(ack),
    outcome: vi.fn().mockResolvedValue(records.successor_outcome),
  };
  const owner = {
    source: () => source,
    scope: () => current,
    assertCurrent: () => {
      if (!live) throw Error("Retired");
    },
    surface: "web" as const,
  };
  return {
    port,
    owner,
    client: createPaymentClient(port, owner),
    retire: () => {
      live = false;
    },
    change: () => {
      source = "https://changed.invalid";
    },
    successor: () => {
      current = structuredClone(records.successor_outcome.current_scope);
    },
  };
}
it("cold client inspects the persisted original without rebuilding or saving", async () => {
  const x = setup();
  x.successor();
  const inspected = await x.client.inspect(
    JSON.parse(JSON.stringify(original())),
  );
  expect(inspected.acknowledgement).toEqual(ack);
  await expect(x.client.dispatch(original())).rejects.toThrow();
  expect(x.port.context).not.toHaveBeenCalled();
  expect(x.port.save).not.toHaveBeenCalled();
});
it("prepares from matching observation and never retries a lost reply automatically", async () => {
  const x = setup();
  const o = await x.client.prepare(
    c.scope.trip_id,
    c.payment_id,
    c.desired,
    c.operation_id,
  );
  expect(o).toEqual(original());
  x.port.save.mockRejectedValue(Error("Lost reply"));
  await expect(x.client.dispatch(o)).rejects.toThrow("Lost reply");
  expect(x.port.save).toHaveBeenCalledTimes(1);
  expect(x.port.outcome).not.toHaveBeenCalled();
});
it.each(["retirement", "source"] as const)(
  "suppresses late receipt after %s",
  async (kind) => {
    const x = setup();
    x.port.save.mockImplementation(async () => {
      if (kind === "retirement") x.retire();
      else x.change();
      return ack;
    });
    await expect(x.client.dispatch(original())).rejects.toThrow();
  },
);

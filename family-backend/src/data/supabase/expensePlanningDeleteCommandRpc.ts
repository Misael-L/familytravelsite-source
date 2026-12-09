import { expenseId, expenseIdentity } from "../../lib/costs/expenseContract";
import {
  parseExpensePlanningDeleteCommand,
  parseExpensePlanningDeleteReview,
  type ExpensePlanningDeleteCommand,
  type ExpensePlanningDeleteReview,
  type ExpensePlanningDeletePort,
} from "../../lib/costs/expensePlanningDeleteCommand";
import { getSupabaseBrowserClient } from "./client";
import { getSupabaseUrl } from "./env";
import { captureFamilyOperation } from "./operationContext";
import { stayAuthIdentity, type StayAuthIdentity } from "./stayRpc";
export type ExpensePlanningDeleteCommandRpcArgs = {
  save_family_expense_fx_delete_v2: { p_command: ExpensePlanningDeleteCommand };
  review_family_expense_fx_delete_v2: {
    p_command: ExpensePlanningDeleteReview;
  };
  get_family_expense_fx_delete_outcome_v2: {
    p_command: ExpensePlanningDeleteCommand | ExpensePlanningDeleteReview;
    p_cancel_unknown: boolean;
  };
  get_family_expense_fx_delete_proposal_v2: {
    p_trip_id: string;
    p_proposal_id: string;
  };
  get_family_expense_fx_delete_proposals_v2: { p_trip_id: string };
};
export type ExpensePlanningDeleteCommandRpc = <
  N extends keyof ExpensePlanningDeleteCommandRpcArgs,
>(
  name: N,
  args: ExpensePlanningDeleteCommandRpcArgs[N],
) => Promise<unknown>;
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid planning-aware removal RPC request or owner");
}
function fields(v: unknown, keys: string) {
  check(v && typeof v === "object" && !Array.isArray(v));
  const p = v as Record<string, unknown>;
  check(Object.keys(p).sort().join(",") === keys.split(" ").sort().join(","));
  return p;
}
function input(name: keyof ExpensePlanningDeleteCommandRpcArgs, args: unknown) {
  if (name === "get_family_expense_fx_delete_proposal_v2") {
    const p = fields(args, "p_trip_id p_proposal_id");
    return {
      p_trip_id: expenseId(p.p_trip_id),
      p_proposal_id: expenseId(p.p_proposal_id),
    };
  }
  if (name === "get_family_expense_fx_delete_proposals_v2") {
    const p = fields(args, "p_trip_id");
    return { p_trip_id: expenseId(p.p_trip_id) };
  }
  const recovery = name === "get_family_expense_fx_delete_outcome_v2";
  check(
    recovery ||
      name === "save_family_expense_fx_delete_v2" ||
      name === "review_family_expense_fx_delete_v2",
  );
  const p = fields(args, recovery ? "p_command p_cancel_unknown" : "p_command");
  if (recovery) check(typeof p.p_cancel_unknown === "boolean");
  let command: ExpensePlanningDeleteCommand | ExpensePlanningDeleteReview;
  if (
    name === "review_family_expense_fx_delete_v2" ||
    (recovery &&
      (p.p_command as Record<string, unknown>)?.format ===
        "family.expense-fx-delete-review.v2")
  )
    command = parseExpensePlanningDeleteReview(p.p_command);
  else command = parseExpensePlanningDeleteCommand(p.p_command);
  return {
    p_command: command,
    ...(recovery ? { p_cancel_unknown: p.p_cancel_unknown as boolean } : {}),
  };
}
/** Fixed five-RPC transport. PostgreSQL checks current AAL/session/tenant authority;
 * this adapter additionally fences captured host/client/source and live sign-in identity. */
export function createExpensePlanningDeleteCommandRpc(
  expectedIdentity?: StayAuthIdentity,
): ExpensePlanningDeleteCommandRpc {
  const expected = expectedIdentity
    ? {
        user_id: expenseId(expectedIdentity.user_id),
        session_id: expenseId(expectedIdentity.session_id),
      }
    : undefined;
  return async (name, args) => {
    const p = input(name, args),
      owner = captureFamilyOperation(),
      source = getSupabaseUrl(),
      client = getSupabaseBrowserClient();
    const current = () => {
      owner.assertCurrent();
      check(
        source === getSupabaseUrl() && client === getSupabaseBrowserClient(),
      );
    };
    current();
    const opening = await owner.perform(() => stayAuthIdentity());
    current();
    if (expected) check(expenseIdentity(expected) === expenseIdentity(opening));
    if ("p_command" in p) {
      const c = p.p_command;
      check(
        c.scope.user_id === opening.user_id &&
          (name === "get_family_expense_fx_delete_outcome_v2" ||
            c.scope.session_id === opening.session_id),
      );
    }
    const fence = async () => {
      current();
      const identity = await owner.perform(() => stayAuthIdentity());
      current();
      check(expenseIdentity(identity) === expenseIdentity(opening));
    };
    await fence();
    let response;
    try {
      response = await owner.perform(() => client.rpc(name, p));
    } finally {
      await fence();
    }
    if (response.error) throw response.error;
    return response.data as unknown;
  };
}
export function expensePlanningDeleteCommandPort(
  call: ExpensePlanningDeleteCommandRpc,
): ExpensePlanningDeletePort {
  return {
    save: (p) => call("save_family_expense_fx_delete_v2", { p_command: p }),
    review: (p) => call("review_family_expense_fx_delete_v2", { p_command: p }),
    outcome: (p, cancel) =>
      call("get_family_expense_fx_delete_outcome_v2", {
        p_command: p,
        p_cancel_unknown: cancel,
      }),
    proposal: (q) =>
      call("get_family_expense_fx_delete_proposal_v2", {
        p_trip_id: q.trip_id,
        p_proposal_id: q.proposal_id,
      }),
    proposals: (trip) =>
      call("get_family_expense_fx_delete_proposals_v2", { p_trip_id: trip }),
  };
}

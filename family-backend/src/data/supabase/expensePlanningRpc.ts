import {
  parseExpensePlanningDesired,
  type ExpensePlanningDesired,
} from "../../lib/costs/expensePlanning";
import type { ExpensePlanningQuery } from "../../lib/costs/expensePlanningContext";
import { expenseId, expenseIdentity } from "../../lib/costs/expenseContract";
import {
  parseExpensePlanningCommand,
  type ExpensePlanningCommand,
} from "../../lib/costs/expensePlanningCommand";
import { getSupabaseBrowserClient } from "./client";
import { getSupabaseUrl } from "./env";
import { captureFamilyOperation } from "./operationContext";
import { stayAuthIdentity, type StayAuthIdentity } from "./stayRpc";
type Query = {
  p_trip_id: string;
  p_expense_id: string;
  p_desired: ExpensePlanningDesired;
};
export type ExpensePlanningRpcArgs = {
  get_family_expense_planning_context_v1: Query;
  get_family_expense_planning_write_context_v1: Query;
  save_family_expense_planning_command_v1: {
    p_command: ExpensePlanningCommand;
  };
  get_family_expense_planning_outcome_v1: {
    p_command: ExpensePlanningCommand;
    p_cancel: boolean;
  };
};
export type ExpensePlanningRpc = <N extends keyof ExpensePlanningRpcArgs>(
  name: N,
  args: ExpensePlanningRpcArgs[N],
) => Promise<unknown>;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid expense-planning API request or owner");
}
function input(
  name: keyof ExpensePlanningRpcArgs,
  args: unknown,
): Record<string, any> {
  check(args && typeof args === "object" && !Array.isArray(args));
  const p = args as Record<string, any>;
  if (
    name === "get_family_expense_planning_write_context_v1" ||
    name === "get_family_expense_planning_context_v1"
  ) {
    check(
      Object.keys(p).sort().join(",") === "p_desired,p_expense_id,p_trip_id",
    );
    return {
      p_trip_id: expenseId(p.p_trip_id),
      p_expense_id: expenseId(p.p_expense_id),
      p_desired: parseExpensePlanningDesired(p.p_desired),
    };
  }
  check(
    name === "save_family_expense_planning_command_v1" ||
      name === "get_family_expense_planning_outcome_v1",
  );
  const recovery = name === "get_family_expense_planning_outcome_v1";
  check(
    Object.keys(p).sort().join(",") ===
      (recovery ? "p_cancel,p_command" : "p_command"),
  );
  if (recovery) check(typeof p.p_cancel === "boolean");
  return {
    p_command: parseExpensePlanningCommand(p.p_command),
    ...(recovery ? { p_cancel: p.p_cancel } : {}),
  };
}
/** Narrow independently authenticated adapter. Original successor recovery never
 * authorizes resubmission under a different sign-in. No raw-table fallback. */
export function createExpensePlanningRpc(
  expectedIdentity?: StayAuthIdentity,
): ExpensePlanningRpc {
  const expected = expectedIdentity
    ? structuredClone(expectedIdentity)
    : undefined;
  return async (name, args) => {
    const p = input(name, args),
      owner = captureFamilyOperation(),
      source = getSupabaseUrl(),
      client = getSupabaseBrowserClient();
    const checkCurrent = () => {
      owner.assertCurrent();
      check(
        source === getSupabaseUrl() && client === getSupabaseBrowserClient(),
      );
    };
    checkCurrent();
    const opening = await owner.perform(() => stayAuthIdentity());
    checkCurrent();
    if (expected) check(expenseIdentity(expected) === expenseIdentity(opening));
    const c = p.p_command as ExpensePlanningCommand | undefined;
    if (c)
      check(
        c.scope.user_id === opening.user_id &&
          (name === "get_family_expense_planning_outcome_v1" ||
            c.scope.session_id === opening.session_id),
      );
    const fence = async () => {
      checkCurrent();
      const current = await owner.perform(() => stayAuthIdentity());
      checkCurrent();
      check(expenseIdentity(current) === expenseIdentity(opening));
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
export function expensePlanningPort(call: ExpensePlanningRpc) {
  const query = (q: ExpensePlanningQuery) => ({
    p_trip_id: q.trip_id,
    p_expense_id: q.expense_id,
    p_desired: q.desired,
  });
  return {
    readContext: (q: ExpensePlanningQuery) =>
      call("get_family_expense_planning_context_v1", query(q)),
    context: (q: ExpensePlanningQuery) =>
      call("get_family_expense_planning_write_context_v1", query(q)),
    save: (command: ExpensePlanningCommand) =>
      call("save_family_expense_planning_command_v1", { p_command: command }),
    outcome: (command: ExpensePlanningCommand, cancel: boolean) =>
      call("get_family_expense_planning_outcome_v1", {
        p_command: command,
        p_cancel: cancel,
      }),
  };
}

import {
  parseExpensePlanningDesired,
  type ExpensePlanningDesired,
} from "../../lib/costs/expensePlanning";
import type { ExpensePlanningQuery } from "../../lib/costs/expensePlanningContext";
import { expenseId, expenseIdentity } from "../../lib/costs/expenseContract";
import {
  parsePlanningGovernanceCommand,
  type PlanningGovernanceCommand,
} from "../../lib/costs/expensePlanningGovernance";
import { getSupabaseBrowserClient } from "./client";
import { getSupabaseUrl } from "./env";
import { captureFamilyOperation } from "./operationContext";
import { stayAuthIdentity, type StayAuthIdentity } from "./stayRpc";
type Query = {
  p_trip_id: string;
  p_expense_id: string;
  p_desired: ExpensePlanningDesired;
};
export type PlanningGovernanceRpcArgs = {
  get_family_planning_proposal_context_v1: Query;
  get_family_planning_proposal_v1: { p_trip_id: string; p_proposal_id: string };
  get_family_planning_proposals_v1: { p_trip_id: string };
  save_family_planning_governance_v1: {
    p_command: PlanningGovernanceCommand;
  };
  get_family_planning_governance_outcome_v1: {
    p_command: PlanningGovernanceCommand;
    p_cancel: boolean;
  };
};
export type PlanningGovernanceRpc = <N extends keyof PlanningGovernanceRpcArgs>(
  name: N,
  args: PlanningGovernanceRpcArgs[N],
) => Promise<unknown>;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid planning-governance API request or owner");
}
function input(
  name: keyof PlanningGovernanceRpcArgs,
  args: unknown,
): Record<string, any> {
  check(args && typeof args === "object" && !Array.isArray(args));
  const p = args as Record<string, any>;
  if (name === "get_family_planning_proposal_context_v1") {
    check(
      Object.keys(p).sort().join(",") === "p_desired,p_expense_id,p_trip_id",
    );
    return {
      p_trip_id: expenseId(p.p_trip_id),
      p_expense_id: expenseId(p.p_expense_id),
      p_desired: parseExpensePlanningDesired(p.p_desired),
    };
  }
  if (
    name === "get_family_planning_proposal_v1" ||
    name === "get_family_planning_proposals_v1"
  ) {
    const detail = name === "get_family_planning_proposal_v1";
    check(
      Object.keys(p).sort().join(",") ===
        (detail ? "p_proposal_id,p_trip_id" : "p_trip_id"),
    );
    return {
      p_trip_id: expenseId(p.p_trip_id),
      ...(detail ? { p_proposal_id: expenseId(p.p_proposal_id) } : {}),
    };
  }
  check(
    name === "save_family_planning_governance_v1" ||
      name === "get_family_planning_governance_outcome_v1",
  );
  const recovery = name === "get_family_planning_governance_outcome_v1";
  check(
    Object.keys(p).sort().join(",") ===
      (recovery ? "p_cancel,p_command" : "p_command"),
  );
  if (recovery) check(typeof p.p_cancel === "boolean");
  return {
    p_command: parsePlanningGovernanceCommand(p.p_command),
    ...(recovery ? { p_cancel: p.p_cancel } : {}),
  };
}
/** Narrow independently authenticated adapter. Original successor recovery never
 * authorizes resubmission under a different sign-in. No raw-table fallback. */
export function createPlanningGovernanceRpc(
  expectedIdentity?: StayAuthIdentity,
): PlanningGovernanceRpc {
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
    const c = p.p_command as PlanningGovernanceCommand | undefined;
    if (c)
      check(
        c.scope.user_id === opening.user_id &&
          (name === "get_family_planning_governance_outcome_v1" ||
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
export function planningGovernancePort(call: PlanningGovernanceRpc) {
  const query = (q: ExpensePlanningQuery) => ({
    p_trip_id: q.trip_id,
    p_expense_id: q.expense_id,
    p_desired: q.desired,
  });
  return {
    detail: (trip: string, proposal: string) =>
      call("get_family_planning_proposal_v1", {
        p_trip_id: trip,
        p_proposal_id: proposal,
      }),
    list: (trip: string) =>
      call("get_family_planning_proposals_v1", { p_trip_id: trip }),
    context: (q: ExpensePlanningQuery) =>
      call("get_family_planning_proposal_context_v1", query(q)),
    save: (command: PlanningGovernanceCommand) =>
      call("save_family_planning_governance_v1", { p_command: command }),
    outcome: (command: PlanningGovernanceCommand, cancel: boolean) =>
      call("get_family_planning_governance_outcome_v1", {
        p_command: command,
        p_cancel: cancel,
      }),
  };
}

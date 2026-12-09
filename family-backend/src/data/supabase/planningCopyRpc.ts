import { expenseId, expenseIdentity } from "../../lib/costs/expenseContract";
import {
  parseTripPlanningCopyCommand,
  type TripPlanningCopyCommand,
} from "../../lib/costs/tripPlanningCopy";
import { getSupabaseBrowserClient } from "./client";
import { getSupabaseUrl } from "./env";
import { captureFamilyOperation } from "./operationContext";
import { stayAuthIdentity, type StayAuthIdentity } from "./stayRpc";
export type PlanningCopyRpcArgs = {
  get_family_trip_planning_copy_write_context_v1: { p_trip_id: string };
  copy_family_trip_with_planning_v1: { p_command: TripPlanningCopyCommand };
  get_family_trip_planning_copy_outcome_v2: {
    p_command: TripPlanningCopyCommand;
    p_cancel: boolean;
  };
};
export type PlanningCopyRpc = <N extends keyof PlanningCopyRpcArgs>(
  name: N,
  args: PlanningCopyRpcArgs[N],
) => Promise<unknown>;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid planning-copy API request or owner");
}
function input(
  name: keyof PlanningCopyRpcArgs,
  args: unknown,
): Record<string, any> {
  check(args && typeof args === "object" && !Array.isArray(args));
  const p = args as Record<string, any>;
  if (name === "get_family_trip_planning_copy_write_context_v1") {
    check(Object.keys(p).join(",") === "p_trip_id");
    return { p_trip_id: expenseId(p.p_trip_id) };
  }
  check(
    name === "copy_family_trip_with_planning_v1" ||
      name === "get_family_trip_planning_copy_outcome_v2",
  );
  const recovery = name === "get_family_trip_planning_copy_outcome_v2";
  check(
    Object.keys(p).sort().join(",") ===
      (recovery ? "p_cancel,p_command" : "p_command"),
  );
  if (recovery) check(typeof p.p_cancel === "boolean");
  return {
    p_command: parseTripPlanningCopyCommand(p.p_command),
    ...(recovery ? { p_cancel: p.p_cancel } : {}),
  };
}
/** Narrow independently authenticated adapter. Original successor recovery never
 * authorizes resubmission under a different sign-in. No raw-table fallback. */
export function createPlanningCopyRpc(
  expectedIdentity?: StayAuthIdentity,
): PlanningCopyRpc {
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
    const c = p.p_command as TripPlanningCopyCommand | undefined;
    if (c)
      check(
        c.scope.user_id === opening.user_id &&
          (name === "get_family_trip_planning_copy_outcome_v2" ||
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
export function planningCopyPort(call: PlanningCopyRpc) {
  return {
    writeContext: (trip: string) =>
      call("get_family_trip_planning_copy_write_context_v1", {
        p_trip_id: trip,
      }),
    save: (command: TripPlanningCopyCommand) =>
      call("copy_family_trip_with_planning_v1", { p_command: command }),
    outcome: (command: TripPlanningCopyCommand, cancel: boolean) =>
      call("get_family_trip_planning_copy_outcome_v2", {
        p_command: command,
        p_cancel: cancel,
      }),
  };
}

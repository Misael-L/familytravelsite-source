import {
  parseTripLifecycleCommand,
  type TripLifecycleCommand,
} from "../../lib/trips/lifecycle";
import { expenseId, expenseIdentity } from "../../lib/costs/expenseContract";
import { getSupabaseBrowserClient } from "./client";
import { getSupabaseUrl } from "./env";
import { captureFamilyOperation } from "./operationContext";
import { stayAuthIdentity, type StayAuthIdentity } from "./stayRpc";
export type TripLifecycleRpcArgs = {
  get_family_trip_lifecycle_context_v1: { p_trip_id: string };
  save_family_trip_lifecycle_v1: { p_command: TripLifecycleCommand };
  get_family_trip_lifecycle_outcome_v1: {
    p_command: TripLifecycleCommand;
    p_cancel: boolean;
  };
};
export type TripLifecycleRpc = <N extends keyof TripLifecycleRpcArgs>(
  name: N,
  args: TripLifecycleRpcArgs[N],
) => Promise<unknown>;
function check(value: unknown): asserts value {
  if (!value)
    throw Error("The original Trip lifecycle source or sign-in changed");
}
/** Captures source/SDK/host before awaiting; a successor sign-in can inspect, but cannot resend, an old original. */
export function createTripLifecycleRpc(
  expectedIdentity?: StayAuthIdentity,
): TripLifecycleRpc {
  const expected = expectedIdentity
    ? structuredClone(expectedIdentity)
    : undefined;
  const source = getSupabaseUrl(),
    client = getSupabaseBrowserClient();
  return async (name, raw) => {
    check(raw && typeof raw === "object" && !Array.isArray(raw));
    const recovery = name === "get_family_trip_lifecycle_outcome_v1";
    check(
      name === "get_family_trip_lifecycle_context_v1" ||
        name === "save_family_trip_lifecycle_v1" ||
        recovery,
    );
    check(
      Object.keys(raw).sort().join(",") ===
        (name === "get_family_trip_lifecycle_context_v1"
          ? "p_trip_id"
          : recovery
            ? "p_cancel,p_command"
            : "p_command"),
    );
    const p = raw as {
      p_trip_id?: unknown;
      p_command?: unknown;
      p_cancel?: unknown;
    };
    const command =
      name === "get_family_trip_lifecycle_context_v1"
        ? undefined
        : parseTripLifecycleCommand(p.p_command);
    if (recovery) check(typeof p.p_cancel === "boolean");
    const args = command
      ? {
          p_command: command,
          ...(recovery ? { p_cancel: p.p_cancel as boolean } : {}),
        }
      : { p_trip_id: expenseId(p.p_trip_id) };
    const owner = captureFamilyOperation();
    const current = () => {
      owner.assertCurrent();
      check(
        getSupabaseUrl() === source && getSupabaseBrowserClient() === client,
      );
    };
    current();
    const opening = await owner.perform(() => stayAuthIdentity());
    current();
    if (expected) check(expenseIdentity(opening) === expenseIdentity(expected));
    if (command)
      check(
        command.scope.user_id === opening.user_id &&
          (recovery || command.scope.session_id === opening.session_id),
      );
    const fence = async () => {
      current();
      const now = await owner.perform(() => stayAuthIdentity());
      current();
      check(expenseIdentity(now) === expenseIdentity(opening));
    };
    await fence();
    let result;
    try {
      result = await owner.perform(() => client.rpc(name, args));
    } finally {
      await fence();
    }
    if (result.error) throw result.error;
    return result.data;
  };
}
export function tripLifecyclePort(call: TripLifecycleRpc) {
  return {
    context: (trip: string) =>
      call("get_family_trip_lifecycle_context_v1", { p_trip_id: trip }),
    save: (command: TripLifecycleCommand) =>
      call("save_family_trip_lifecycle_v1", { p_command: command }),
    outcome: (command: TripLifecycleCommand, cancel: boolean) =>
      call("get_family_trip_lifecycle_outcome_v1", {
        p_command: command,
        p_cancel: cancel,
      }),
  };
}

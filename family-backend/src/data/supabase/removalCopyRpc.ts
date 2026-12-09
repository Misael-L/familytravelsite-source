import { expenseId, expenseIdentity } from "../../lib/costs/expenseContract";
import {
  parseRemovalCopyCommand,
  type RemovalCopyCommand,
} from "../../lib/costs/removalCopy";
import { getSupabaseBrowserClient } from "./client";
import { getSupabaseUrl } from "./env";
import { captureFamilyOperation } from "./operationContext";
import { stayAuthIdentity, type StayAuthIdentity } from "./stayRpc";
export type RemovalCopyRpcArgs = {
  get_family_trip_removal_copy_write_context_v2: { p_trip_id: string };
  copy_family_trip_with_removal_history_v2: { p_command: RemovalCopyCommand };
  get_family_trip_removal_copy_outcome_v2: { p_command: RemovalCopyCommand };
};
export type RemovalCopyRpc = <N extends keyof RemovalCopyRpcArgs>(
  name: N,
  args: RemovalCopyRpcArgs[N],
) => Promise<unknown>;
function check(v: unknown): asserts v {
  if (!v) throw Error("Removal-aware copy request or current sign-in changed");
}
export function createRemovalCopyRpc(
  expected?: StayAuthIdentity,
): RemovalCopyRpc {
  const expectedIdentity = expected ? structuredClone(expected) : undefined;
  return async (name, args) => {
    check(args && typeof args === "object" && !Array.isArray(args));
    check(
      [
        "get_family_trip_removal_copy_write_context_v2",
        "copy_family_trip_with_removal_history_v2",
        "get_family_trip_removal_copy_outcome_v2",
      ].includes(name),
    );
    const read = name === "get_family_trip_removal_copy_write_context_v2";
    check(Object.keys(args).join(",") === (read ? "p_trip_id" : "p_command"));
    const p = read
      ? { p_trip_id: expenseId((args as { p_trip_id: string }).p_trip_id) }
      : {
          p_command: parseRemovalCopyCommand(
            (args as { p_command: RemovalCopyCommand }).p_command,
          ),
        };
    const owner = captureFamilyOperation(),
      source = getSupabaseUrl(),
      sdk = getSupabaseBrowserClient();
    const current = () => {
      owner.assertCurrent();
      check(source === getSupabaseUrl() && sdk === getSupabaseBrowserClient());
    };
    current();
    const opening = await owner.perform(() => stayAuthIdentity());
    current();
    if (expectedIdentity)
      check(expenseIdentity(expectedIdentity) === expenseIdentity(opening));
    if ("p_command" in p)
      check(
        p.p_command.scope.user_id === opening.user_id &&
          (name === "get_family_trip_removal_copy_outcome_v2" ||
            p.p_command.scope.session_id === opening.session_id),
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
      result = await owner.perform(() => sdk.rpc(name, p));
    } finally {
      await fence();
    }
    if (result.error) throw result.error;
    return result.data as unknown;
  };
}
export function removalCopyPort(call: RemovalCopyRpc) {
  return {
    writeContext: (trip: string) =>
      call("get_family_trip_removal_copy_write_context_v2", {
        p_trip_id: trip,
      }),
    save: (command: RemovalCopyCommand) =>
      call("copy_family_trip_with_removal_history_v2", { p_command: command }),
    outcome: (command: RemovalCopyCommand) =>
      call("get_family_trip_removal_copy_outcome_v2", { p_command: command }),
  };
}

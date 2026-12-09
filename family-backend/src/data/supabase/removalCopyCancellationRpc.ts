import { expenseIdentity } from "../../lib/costs/expenseContract";
import {
  parseRemovalCopyCommand,
  type RemovalCopyCommand,
} from "../../lib/costs/removalCopy";
import { getSupabaseBrowserClient } from "./client";
import { getSupabaseUrl } from "./env";
import { captureFamilyOperation } from "./operationContext";
import { stayAuthIdentity, type StayAuthIdentity } from "./stayRpc";
export type RemovalCopyCancellationRpc = (
  command: RemovalCopyCommand,
  cancel: boolean,
) => Promise<unknown>;
function check(v: unknown): asserts v {
  if (!v) throw Error("Removal-copy cancellation request or owner changed");
}
/** One fixed route, explicit boolean, detached original and current SDK/source/
 * identity fences. A successor may inspect/cancel; this adapter never resends. */
export function createRemovalCopyCancellationRpc(
  expectedIdentity?: StayAuthIdentity,
): RemovalCopyCancellationRpc {
  const expected = expectedIdentity
    ? structuredClone(expectedIdentity)
    : undefined;
  return async (command, cancel) => {
    check(typeof cancel === "boolean");
    const p = parseRemovalCopyCommand(command),
      owner = captureFamilyOperation(),
      source = getSupabaseUrl(),
      sdk = getSupabaseBrowserClient();
    const current = () => {
      owner.assertCurrent();
      check(source === getSupabaseUrl() && sdk === getSupabaseBrowserClient());
    };
    current();
    const opening = await owner.perform(() => stayAuthIdentity());
    current();
    if (expected) check(expenseIdentity(expected) === expenseIdentity(opening));
    check(p.scope.user_id === opening.user_id);
    const fence = async () => {
      current();
      const now = await owner.perform(() => stayAuthIdentity());
      current();
      check(expenseIdentity(now) === expenseIdentity(opening));
    };
    await fence();
    let result;
    try {
      result = await owner.perform(() =>
        sdk.rpc("get_family_trip_removal_copy_outcome_v3", {
          p_command: p,
          p_cancel: cancel,
        }),
      );
    } finally {
      await fence();
    }
    if (result.error) throw result.error;
    return result.data as unknown;
  };
}
export function removalCopyCancellationPort(call: RemovalCopyCancellationRpc) {
  return {
    outcome: (command: RemovalCopyCommand, cancel: boolean) =>
      call(command, cancel),
  };
}

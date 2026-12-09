import { expenseId, expenseIdentity } from "../../lib/costs/expenseContract";
import { parseRemovalCopyContext } from "../../lib/costs/removalCopyContext";
import { getSupabaseBrowserClient } from "./client";
import { getSupabaseUrl } from "./env";
import { captureFamilyOperation } from "./operationContext";
import { stayAuthIdentity, type StayAuthIdentity } from "./stayRpc";
function check(v: unknown): asserts v {
  if (!v) throw Error("Removal-aware copy source or sign-in changed");
}
/** A single authenticated read; no copy command, fallback, retry or queue write. */
export function createRemovalCopyContextRpc(
  expectedIdentity?: StayAuthIdentity,
) {
  const expected = expectedIdentity
    ? structuredClone(expectedIdentity)
    : undefined;
  return async (trip: string) => {
    const tid = expenseId(trip),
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
        client.rpc("get_family_trip_planning_copy_context_v2", {
          p_trip_id: tid,
        }),
      );
    } finally {
      await fence();
    }
    if (result.error) throw result.error;
    const c = parseRemovalCopyContext(result.data);
    check(
      c.scope.trip_id === tid &&
        c.scope.user_id === opening.user_id &&
        c.scope.session_id === opening.session_id,
    );
    current();
    return c;
  };
}

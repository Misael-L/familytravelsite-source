import { expenseId, expenseIdentity } from "../../lib/costs/expenseContract";
import type { ExpensePlanningDeleteQuery } from "../../lib/costs/expensePlanningDeleteContext";
import { getSupabaseBrowserClient } from "./client";
import { getSupabaseUrl } from "./env";
import { captureFamilyOperation } from "./operationContext";
import { stayAuthIdentity, type StayAuthIdentity } from "./stayRpc";
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid planning-aware removal read or owner");
}
/** One read wrapper only. No deletion, review, lookup, cancellation or raw-table transport. */
export function createExpensePlanningDeleteContextRpc(
  expectedIdentity?: StayAuthIdentity,
) {
  const expected = expectedIdentity
    ? structuredClone(expectedIdentity)
    : undefined;
  return async (query: ExpensePlanningDeleteQuery): Promise<unknown> => {
    check(
      query &&
        typeof query === "object" &&
        !Array.isArray(query) &&
        Object.keys(query).sort().join(",") === "expense_id,trip_id",
    );
    const args = {
      p_trip_id: expenseId(query.trip_id),
      p_expense_id: expenseId(query.expense_id),
    };
    const owner = captureFamilyOperation(),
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
      const identity = await owner.perform(() => stayAuthIdentity());
      current();
      check(expenseIdentity(identity) === expenseIdentity(opening));
    };
    await fence();
    let response;
    try {
      response = await owner.perform(() =>
        client.rpc("get_family_expense_fx_delete_context_v2", args),
      );
    } finally {
      await fence();
    }
    if (response.error) throw response.error;
    return response.data as unknown;
  };
}

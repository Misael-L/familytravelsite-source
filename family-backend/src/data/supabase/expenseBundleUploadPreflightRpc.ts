import { expenseIdentity } from "../../lib/costs/expenseContract";
import {
  parseExpenseBundleUploadQuery,
  type ExpenseBundleUploadQuery,
} from "../../lib/costs/expenseBundleUploadPreflight";
import { getSupabaseBrowserClient } from "./client";
import { getSupabaseUrl } from "./env";
import { captureFamilyOperation } from "./operationContext";
import { stayAuthIdentity, type StayAuthIdentity } from "./stayRpc";
/** Authentication lifecycle fencing only. SQL checks actual Auth/MFA and all
 * current authorities. A preflight request never retains or uploads a file. */
export function createExpenseBundleUploadPreflightRpc(
  expected?: StayAuthIdentity,
) {
  const wanted = expected ? structuredClone(expected) : undefined;
  return async (query: ExpenseBundleUploadQuery): Promise<unknown> => {
    const q = parseExpenseBundleUploadQuery(query),
      operation = captureFamilyOperation(),
      source = getSupabaseUrl(),
      client = getSupabaseBrowserClient();
    const check = () => {
      operation.assertCurrent();
      if (source !== getSupabaseUrl() || client !== getSupabaseBrowserClient())
        throw Error("Upload preflight source changed");
    };
    check();
    const opening = await operation.perform(() => stayAuthIdentity());
    check();
    if (wanted && expenseIdentity(opening) !== expenseIdentity(wanted))
      throw Error("Upload preflight sign-in changed");
    const fence = async () => {
      check();
      const current = await operation.perform(() => stayAuthIdentity());
      check();
      if (expenseIdentity(current) !== expenseIdentity(opening))
        throw Error("Upload preflight sign-in changed");
    };
    await fence();
    let response;
    try {
      response = await operation.perform(() =>
        client.rpc("get_family_expense_bundle_upload_preflight_v1", {
          p_trip_id: q.trip_id,
          p_expense_id: q.expense_id,
          p_currency_code: q.currency_code,
          p_reservation_id: q.reservation_id,
          p_publication: q.publication,
        }),
      );
    } finally {
      await fence();
    }
    if (response.error) throw response.error;
    return response.data;
  };
}

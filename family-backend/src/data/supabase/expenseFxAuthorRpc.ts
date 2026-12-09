import { expenseIdentity } from "../../lib/costs/expenseContract";
import {
  parseExpenseFxAuthorQuery,
  parseExpenseFxAuthorHistoryQuery,
  type ExpenseFxAuthorQuery,
  type ExpenseFxAuthorHistoryQuery,
} from "../../lib/costs/expenseFxAuthorCommand";
import { getSupabaseBrowserClient } from "./client";
import { getSupabaseUrl } from "./env";
import { captureFamilyOperation } from "./operationContext";
import { stayAuthIdentity, type StayAuthIdentity } from "./stayRpc";
type AuthorAPI =
  | "get_family_expense_fx_author_command_v1"
  | "list_family_expense_fx_author_history_v1";
async function readAuthor(
  name: AuthorAPI,
  input: Record<string, unknown>,
  wanted?: StayAuthIdentity,
): Promise<unknown> {
  const operation = captureFamilyOperation(),
    source = getSupabaseUrl(),
    client = getSupabaseBrowserClient();
  const check = () => {
    operation.assertCurrent();
    if (source !== getSupabaseUrl() || client !== getSupabaseBrowserClient())
      throw Error("Author reader source changed");
  };
  check();
  const opening = await operation.perform(() => stayAuthIdentity());
  check();
  if (wanted && expenseIdentity(wanted) !== expenseIdentity(opening))
    throw Error("Author reader sign-in changed");
  const fence = async () => {
    check();
    const current = await operation.perform(() => stayAuthIdentity());
    check();
    if (expenseIdentity(current) !== expenseIdentity(opening))
      throw Error("Author reader sign-in changed");
  };
  let response;
  await fence();
  try {
    response = await operation.perform(() => client.rpc(name, input));
  } finally {
    await fence();
  }
  if (response.error) throw response.error;
  return response.data;
}
/** Read-only author endpoint; original historical session identifiers are never rewritten. */
export function createExpenseFxAuthorRpc(expected?: StayAuthIdentity) {
  const wanted = expected ? structuredClone(expected) : undefined;
  return async (query: ExpenseFxAuthorQuery): Promise<unknown> => {
    const q = parseExpenseFxAuthorQuery(query);
    return readAuthor(
      "get_family_expense_fx_author_command_v1",
      { p_trip_id: q.trip_id, p_proposal_id: q.proposal_id },
      wanted,
    );
  };
}
/** Bounded keyset pagination over the current author's own immutable proposal history. */
export function createExpenseFxAuthorHistoryRpc(expected?: StayAuthIdentity) {
  const wanted = expected ? structuredClone(expected) : undefined;
  return async (query: ExpenseFxAuthorHistoryQuery): Promise<unknown> => {
    const q = parseExpenseFxAuthorHistoryQuery(query);
    return readAuthor(
      "list_family_expense_fx_author_history_v1",
      {
        p_trip_id: q.trip_id,
        p_limit: q.limit,
        p_before_at: q.before?.recorded_at ?? null,
        p_before_id: q.before?.proposal_id ?? null,
      },
      wanted,
    );
  };
}

import { expenseId, expenseIdentity } from "../../lib/costs/expenseContract";
import {
  parseExpenseBundleCommand,
  parseExpenseBundleReview,
  type ExpenseBundleCommand,
  type ExpenseBundleReview,
} from "../../lib/costs/expenseBundle";
import {
  parseExpenseBundleContextQuery,
  type ExpenseBundleCommandPort,
  type ExpenseBundleReviewPort,
} from "../../lib/costs/expenseBundleClient";
import { getSupabaseBrowserClient } from "./client";
import { getSupabaseUrl } from "./env";
import { captureFamilyOperation } from "./operationContext";
import { stayAuthIdentity, type StayAuthIdentity } from "./stayRpc";

export type ExpenseBundleRpcArgs = {
  get_family_expense_bundle_context_v1: {
    p_trip_id: string;
    p_expense_id: string;
    p_currency_code: string;
    p_reservation_id: string | null;
    p_file_ids: string[];
  };
  save_family_expense_bundle_v1: { p_command: ExpenseBundleCommand };
  get_family_expense_bundle_outcome_v1: {
    p_command: ExpenseBundleCommand;
    p_cancel: boolean;
  };
  review_family_expense_bundle_v1: { p_command: ExpenseBundleReview };
  get_family_expense_bundle_review_outcome_v1: {
    p_command: ExpenseBundleReview;
    p_cancel: boolean;
  };
  get_family_expense_bundle_proposals_v1: { p_trip_id: string };
  get_family_expense_bundle_proposal_v1: {
    p_trip_id: string;
    p_proposal_id: string;
  };
};
export type ExpenseBundleRpc = <N extends keyof ExpenseBundleRpcArgs>(
  name: N,
  args: ExpenseBundleRpcArgs[N],
) => Promise<unknown>;
function requireValue(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid expense bundle RPC request");
}
function fields(value: unknown, keys: string) {
  requireValue(value && typeof value === "object" && !Array.isArray(value));
  const p = value as Record<string, unknown>;
  requireValue(Object.keys(p).sort().join(",") === keys);
  return p;
}
function request(name: keyof ExpenseBundleRpcArgs, raw: unknown) {
  let p: Record<string, unknown>;
  switch (name) {
    case "save_family_expense_bundle_v1":
    case "review_family_expense_bundle_v1":
    case "get_family_expense_bundle_outcome_v1":
    case "get_family_expense_bundle_review_outcome_v1": {
      const recovery = name.includes("outcome");
      p = fields(raw, recovery ? "p_cancel,p_command" : "p_command");
      if (recovery) requireValue(typeof p.p_cancel === "boolean");
      const command = name.includes("review")
        ? parseExpenseBundleReview(p.p_command)
        : parseExpenseBundleCommand(p.p_command);
      return structuredClone({
        p_command: command,
        ...(recovery ? { p_cancel: p.p_cancel } : {}),
      });
    }
    case "get_family_expense_bundle_context_v1":
      p = fields(
        raw,
        "p_currency_code,p_expense_id,p_file_ids,p_reservation_id,p_trip_id",
      );
      {
        const q = parseExpenseBundleContextQuery({
          trip_id: p.p_trip_id,
          expense_id: p.p_expense_id,
          currency_code: p.p_currency_code,
          reservation_id: p.p_reservation_id,
          file_ids: p.p_file_ids,
        });
        return {
          p_trip_id: q.trip_id,
          p_expense_id: q.expense_id,
          p_currency_code: q.currency_code,
          p_reservation_id: q.reservation_id,
          p_file_ids: [...q.file_ids],
        };
      }

    case "get_family_expense_bundle_proposals_v1":
      p = fields(raw, "p_trip_id");
      break;
    case "get_family_expense_bundle_proposal_v1":
      p = fields(raw, "p_proposal_id,p_trip_id");
      break;
    default:
      throw Error("Unsupported expense bundle RPC");
  }
  Object.values(p).forEach(expenseId);
  return structuredClone(p);
}
/** Lifecycle fencing only; SQL independently checks current Auth/MFA and Costs + Files authority. */
export function createExpenseBundleRpc(
  expectedIdentity?: StayAuthIdentity,
): ExpenseBundleRpc {
  const expected = expectedIdentity
    ? structuredClone(expectedIdentity)
    : undefined;
  return async (name, args) => {
    const input = request(name, args),
      owner = captureFamilyOperation(),
      source = getSupabaseUrl(),
      client = getSupabaseBrowserClient();
    const check = () => {
      owner.assertCurrent();
      if (source !== getSupabaseUrl() || client !== getSupabaseBrowserClient())
        throw Error("Expense bundle RPC source changed");
    };
    check();
    const opening = await owner.perform(() => stayAuthIdentity());
    check();
    if (expected && expenseIdentity(opening) !== expenseIdentity(expected))
      throw Error("Expense bundle RPC sign-in changed");
    const command = input.p_command as
      ExpenseBundleCommand | ExpenseBundleReview | undefined;
    if (
      command &&
      (command.scope.user_id !== opening.user_id ||
        ([
          "save_family_expense_bundle_v1",
          "review_family_expense_bundle_v1",
        ].includes(name) &&
          command.scope.session_id !== opening.session_id))
    )
      throw Error("Original expense bundle sign-in required for dispatch");
    const fence = async () => {
      check();
      const current = await owner.perform(() => stayAuthIdentity());
      check();
      if (expenseIdentity(current) !== expenseIdentity(opening))
        throw Error("Expense bundle RPC sign-in changed");
    };
    await fence();
    let response;
    try {
      response = await owner.perform(() => client.rpc(name, input));
    } finally {
      await fence();
    }
    if (response.error) throw response.error;
    return response.data as unknown;
  };
}
export const expenseBundleRpc: ExpenseBundleRpc = createExpenseBundleRpc();
export function expenseBundleCommandPort(
  call: ExpenseBundleRpc = expenseBundleRpc,
): ExpenseBundleCommandPort {
  return {
    context: (q) =>
      call("get_family_expense_bundle_context_v1", {
        p_trip_id: q.trip_id,
        p_expense_id: q.expense_id,
        p_currency_code: q.currency_code,
        p_reservation_id: q.reservation_id,
        p_file_ids: q.file_ids,
      }),
    save: (c) => call("save_family_expense_bundle_v1", { p_command: c }),
    outcome: (c, cancel) =>
      call("get_family_expense_bundle_outcome_v1", {
        p_command: c,
        p_cancel: cancel,
      }),
  };
}
export function expenseBundleReviewPort(
  call: ExpenseBundleRpc = expenseBundleRpc,
): ExpenseBundleReviewPort {
  return {
    detail: (trip, proposal) =>
      call("get_family_expense_bundle_proposal_v1", {
        p_trip_id: trip,
        p_proposal_id: proposal,
      }),
    review: (c) => call("review_family_expense_bundle_v1", { p_command: c }),
    outcome: (c, cancel) =>
      call("get_family_expense_bundle_review_outcome_v1", {
        p_command: c,
        p_cancel: cancel,
      }),
  };
}

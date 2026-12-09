import { expenseId, expenseIdentity } from "../../lib/costs/expenseContract";
import {
  parseReceiptCommand,
  parseReceiptReview,
  type ReceiptCommand,
  type ReceiptReview,
  type ReceiptCommandPort,
  type ReceiptReviewPort,
} from "../../lib/costs/receiptCommands";
import { getSupabaseBrowserClient } from "./client";
import { getSupabaseUrl } from "./env";
import { captureFamilyOperation } from "./operationContext";
import { stayAuthIdentity, type StayAuthIdentity } from "./stayRpc";

export type ReceiptRpcArgs = {
  get_family_expense_snapshot_v2: { p_trip_id: string };
  get_family_receipt_link_context_v1: {
    p_trip_id: string;
    p_expense_id: string;
    p_file_id: string;
  };
  save_family_receipt_link_command_v1: { p_command: ReceiptCommand };
  get_family_receipt_link_outcome_v1: {
    p_command: ReceiptCommand;
    p_cancel: boolean;
  };
  review_family_receipt_link_command_v1: { p_command: ReceiptReview };
  get_family_receipt_link_review_outcome_v1: {
    p_command: ReceiptReview;
    p_cancel: boolean;
  };
  get_family_receipt_link_proposals_v1: { p_trip_id: string };
  get_family_receipt_link_proposal_v1: {
    p_trip_id: string;
    p_proposal_id: string;
  };
};
export type ReceiptRpc = <N extends keyof ReceiptRpcArgs>(
  name: N,
  args: ReceiptRpcArgs[N],
) => Promise<unknown>;
function requireValue(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid receipt RPC request");
}
function fields(value: unknown, keys: string) {
  requireValue(value && typeof value === "object" && !Array.isArray(value));
  const p = value as Record<string, unknown>;
  requireValue(Object.keys(p).sort().join(",") === keys);
  return p;
}
function request(name: keyof ReceiptRpcArgs, raw: unknown) {
  let p: Record<string, unknown>;
  switch (name) {
    case "save_family_receipt_link_command_v1":
    case "review_family_receipt_link_command_v1":
    case "get_family_receipt_link_outcome_v1":
    case "get_family_receipt_link_review_outcome_v1": {
      const recovery = name.includes("outcome");
      p = fields(raw, recovery ? "p_cancel,p_command" : "p_command");
      if (recovery) requireValue(typeof p.p_cancel === "boolean");
      const command = name.includes("review")
        ? parseReceiptReview(p.p_command)
        : parseReceiptCommand(p.p_command);
      return structuredClone({
        p_command: command,
        ...(recovery ? { p_cancel: p.p_cancel } : {}),
      });
    }
    case "get_family_receipt_link_context_v1":
      p = fields(raw, "p_expense_id,p_file_id,p_trip_id");
      break;
    case "get_family_expense_snapshot_v2":
    case "get_family_receipt_link_proposals_v1":
      p = fields(raw, "p_trip_id");
      break;
    case "get_family_receipt_link_proposal_v1":
      p = fields(raw, "p_proposal_id,p_trip_id");
      break;
    default:
      throw Error("Unsupported receipt RPC");
  }
  Object.values(p).forEach(expenseId);
  return structuredClone(p);
}
/** Lifecycle fencing only; SQL independently checks current Auth/MFA and Costs + Files authority. */
export function createReceiptRpc(
  expectedIdentity?: StayAuthIdentity,
): ReceiptRpc {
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
        throw Error("Receipt RPC source changed");
    };
    check();
    const opening = await owner.perform(() => stayAuthIdentity());
    check();
    if (expected && expenseIdentity(opening) !== expenseIdentity(expected))
      throw Error("Receipt RPC sign-in changed");
    const command = input.p_command as
      ReceiptCommand | ReceiptReview | undefined;
    if (
      command &&
      (command.scope.user_id !== opening.user_id ||
        ([
          "save_family_receipt_link_command_v1",
          "review_family_receipt_link_command_v1",
        ].includes(name) &&
          command.scope.session_id !== opening.session_id))
    )
      throw Error("Original receipt sign-in required for dispatch");
    const fence = async () => {
      check();
      const current = await owner.perform(() => stayAuthIdentity());
      check();
      if (expenseIdentity(current) !== expenseIdentity(opening))
        throw Error("Receipt RPC sign-in changed");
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
export const receiptRpc: ReceiptRpc = createReceiptRpc();
export function receiptCommandPort(
  call: ReceiptRpc = receiptRpc,
): ReceiptCommandPort {
  return {
    context: (q) =>
      call("get_family_receipt_link_context_v1", {
        p_trip_id: q.trip_id,
        p_expense_id: q.expense_id,
        p_file_id: q.file_id,
      }),
    save: (c) => call("save_family_receipt_link_command_v1", { p_command: c }),
    outcome: (c, cancel) =>
      call("get_family_receipt_link_outcome_v1", {
        p_command: c,
        p_cancel: cancel,
      }),
  };
}
export function receiptReviewPort(
  call: ReceiptRpc = receiptRpc,
): ReceiptReviewPort {
  return {
    detail: (trip, proposal) =>
      call("get_family_receipt_link_proposal_v1", {
        p_trip_id: trip,
        p_proposal_id: proposal,
      }),
    review: (c) =>
      call("review_family_receipt_link_command_v1", { p_command: c }),
    outcome: (c, cancel) =>
      call("get_family_receipt_link_review_outcome_v1", {
        p_command: c,
        p_cancel: cancel,
      }),
  };
}

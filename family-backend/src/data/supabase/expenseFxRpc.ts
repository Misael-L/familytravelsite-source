import {
  parseSettlementGovernanceCommand,
  type SettlementGovernanceCommand,
  type SettlementGovernancePort,
} from "../../lib/costs/settlementGovernance";
import {
  parsePaymentGovernanceCommand,
  type PaymentGovernanceCommand,
  type PaymentGovernancePort,
} from "../../lib/costs/paymentGovernance";
import {
  parseSettlementContextQuery,
  parseSettlementBatchCommand,
  type SettlementBatchCommand,
  type SettlementBatchPort,
  type SettlementContextQuery,
} from "../../lib/costs/settlementBatch";
import {
  parsePaymentCommand,
  parsePaymentDesired,
  type PaymentCommand,
  type PaymentDesired,
} from "../../lib/costs/paymentCommand";
import type { TripFxCopyPort } from "../../lib/costs/tripFxCopyClient";
import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
  type ExpenseScope,
} from "../../lib/costs/expenseContract";
import {
  parseExpenseFxCommand,
  parseExpenseFxReview,
  type ExpenseFxCommand,
  type ExpenseFxReview,
} from "../../lib/costs/expenseFxCommand";
import {
  parseExpenseFxDeleteCommand,
  parseExpenseFxDeleteReview,
  type ExpenseFxDeleteCommand,
  type ExpenseFxDeleteReview,
} from "../../lib/costs/expenseFxDelete";
import {
  parseExpenseFxContextQuery,
  type ExpenseFxCommandPort,
  type ExpenseFxDeletePort,
  type ExpenseFxContextQuery,
} from "../../lib/costs/expenseFxClient";
import { getSupabaseBrowserClient } from "./client";
import { getSupabaseUrl } from "./env";
import { captureFamilyOperation } from "./operationContext";
import { stayAuthIdentity, type StayAuthIdentity } from "./stayRpc";
export type ExpenseFxRpcArgs = {
  get_family_settlement_proposal_context_v1: {
    p_trip_id: string;
    p_mode: SettlementContextQuery["mode"];
    p_selection: SettlementContextQuery["selection"];
    p_metadata: SettlementContextQuery["metadata"];
  };
  save_family_settlement_governance_v1: {
    p_command: SettlementGovernanceCommand;
  };
  get_family_settlement_governance_outcome_v1: {
    p_command: SettlementGovernanceCommand;
    p_cancel: boolean;
  };
  get_family_settlement_proposal_v1: {
    p_trip_id: string;
    p_proposal_id: string;
  };
  get_family_settlement_proposals_v1: { p_trip_id: string };
  request_family_settlement_governance_export_v1: { p_family_id: string };
  get_family_payment_proposal_context_v1: {
    p_trip_id: string;
    p_payment_id: string;
    p_desired: PaymentDesired | null;
  };
  save_family_payment_governance_v1: { p_command: PaymentGovernanceCommand };
  get_family_payment_governance_outcome_v1: {
    p_command: PaymentGovernanceCommand;
    p_cancel: boolean;
  };
  get_family_payment_proposal_v1: { p_trip_id: string; p_proposal_id: string };
  get_family_payment_proposals_v1: { p_trip_id: string };
  request_family_payment_governance_export_v1: { p_family_id: string };
  get_family_settlement_batch_context_v1: {
    p_trip_id: string;
    p_mode: SettlementContextQuery["mode"];
    p_selection: SettlementContextQuery["selection"];
    p_metadata: SettlementContextQuery["metadata"];
  };
  save_family_settlement_batch_v1: { p_command: SettlementBatchCommand };
  get_family_settlement_batch_outcome_v1: {
    p_command: SettlementBatchCommand;
    p_cancel: boolean;
  };
  request_family_settlement_export_v1: { p_family_id: string };
  get_family_expense_snapshot_v3: { p_trip_id: string };
  get_family_settlement_snapshot_v1: { p_trip_id: string };
  get_family_expense_fx_context_v1: {
    p_trip_id: string;
    p_expense_id: string;
    p_desired: ExpenseFxContextQuery["desired"];
    p_selection: ExpenseFxContextQuery["selection"];
    p_file_ids: string[];
  };
  get_family_expense_fx_delete_context_v1: {
    p_trip_id: string;
    p_expense_id: string;
  };
  save_family_expense_fx_command_v1: { p_command: ExpenseFxCommand };
  get_family_expense_fx_outcome_v1: {
    p_command: ExpenseFxCommand;
    p_cancel: boolean;
  };
  review_family_expense_fx_command_v1: { p_command: ExpenseFxReview };
  get_family_expense_fx_review_outcome_v1: {
    p_command: ExpenseFxReview;
    p_cancel: boolean;
  };
  get_family_expense_fx_proposals_v1: { p_trip_id: string };
  get_family_expense_fx_proposal_v1: {
    p_trip_id: string;
    p_proposal_id: string;
  };
  save_family_expense_fx_delete_v1: { p_command: ExpenseFxDeleteCommand };
  get_family_expense_fx_delete_outcome_v1: {
    p_command: ExpenseFxDeleteCommand;
    p_cancel: boolean;
  };
  review_family_expense_fx_delete_v1: { p_command: ExpenseFxDeleteReview };
  get_family_expense_fx_delete_review_outcome_v1: {
    p_command: ExpenseFxDeleteReview;
    p_cancel: boolean;
  };
  get_family_expense_fx_delete_proposals_v1: { p_trip_id: string };
  get_family_expense_fx_delete_proposal_v1: {
    p_trip_id: string;
    p_proposal_id: string;
  };
  copy_family_trip_with_fx_v2: {
    p_operation_id: string;
    p_source_trip_id: string;
    p_title: string;
    p_scope: ExpenseScope;
  };
  get_family_trip_fx_copy_outcome_v2: {
    p_operation_id: string;
    p_source_trip_id: string;
    p_scope: ExpenseScope;
  };
  request_family_fx_export_v1: { p_family_id: string };
  request_family_payment_export_v1: { p_family_id: string };
  request_family_payment_history_export_v1: { p_family_id: string };
  get_family_payment_context_v1: {
    p_trip_id: string;
    p_payment_id: string;
    p_desired: PaymentDesired | null;
  };
  save_family_payment_command_v1: { p_command: PaymentCommand };
  get_family_payment_outcome_v1: {
    p_command: PaymentCommand;
    p_cancel: boolean;
  };
};
export type ExpenseFxRpc = <N extends keyof ExpenseFxRpcArgs>(
  name: N,
  args: ExpenseFxRpcArgs[N],
) => Promise<unknown>;
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid FX API request");
}
function fields(v: unknown, keys: string) {
  check(v && typeof v === "object" && !Array.isArray(v));
  const p = v as Record<string, unknown>;
  check(Object.keys(p).sort().join(",") === keys.split(" ").sort().join(","));
  return p;
}
function request(
  name: keyof ExpenseFxRpcArgs,
  raw: unknown,
): Record<string, unknown> {
  let p: Record<string, unknown>;
  switch (name) {
    case "save_family_expense_fx_command_v1":
    case "get_family_expense_fx_outcome_v1":
    case "review_family_expense_fx_command_v1":
    case "get_family_expense_fx_review_outcome_v1":
    case "save_family_expense_fx_delete_v1":
    case "get_family_expense_fx_delete_outcome_v1":
    case "review_family_expense_fx_delete_v1":
    case "get_family_expense_fx_delete_review_outcome_v1": {
      const recovery = name.includes("outcome"),
        review = name.includes("review"),
        deletion = name.includes("fx_delete");
      p = fields(raw, recovery ? "p_cancel p_command" : "p_command");
      if (recovery) check(typeof p.p_cancel === "boolean");
      const c = review
        ? deletion
          ? parseExpenseFxDeleteReview(p.p_command)
          : parseExpenseFxReview(p.p_command)
        : deletion
          ? parseExpenseFxDeleteCommand(p.p_command)
          : parseExpenseFxCommand(p.p_command);
      return structuredClone({
        p_command: c,
        ...(recovery ? { p_cancel: p.p_cancel } : {}),
      });
    }
    case "get_family_expense_fx_context_v1": {
      p = fields(
        raw,
        "p_trip_id p_expense_id p_desired p_selection p_file_ids",
      );
      const q = parseExpenseFxContextQuery({
        trip_id: p.p_trip_id,
        expense_id: p.p_expense_id,
        desired: p.p_desired,
        selection: p.p_selection,
        file_ids: p.p_file_ids,
      });
      return {
        p_trip_id: q.trip_id,
        p_expense_id: q.expense_id,
        p_desired: q.desired,
        p_selection: q.selection,
        p_file_ids: q.file_ids,
      };
    }
    case "get_family_expense_fx_delete_context_v1":
      p = fields(raw, "p_trip_id p_expense_id");
      break;
    case "get_family_expense_snapshot_v3":
    case "get_family_settlement_snapshot_v1":
    case "get_family_expense_fx_proposals_v1":
    case "get_family_expense_fx_delete_proposals_v1":
      p = fields(raw, "p_trip_id");
      break;
    case "get_family_expense_fx_proposal_v1":
    case "get_family_expense_fx_delete_proposal_v1":
    case "get_family_payment_proposal_v1":
    case "get_family_settlement_proposal_v1":
      p = fields(raw, "p_trip_id p_proposal_id");
      break;

    case "request_family_fx_export_v1":
    case "request_family_payment_export_v1":
    case "request_family_payment_history_export_v1":
    case "request_family_settlement_export_v1":
    case "request_family_payment_governance_export_v1":
    case "request_family_settlement_governance_export_v1":
      p = fields(raw, "p_family_id");
      break;
    case "copy_family_trip_with_fx_v2":
    case "get_family_trip_fx_copy_outcome_v2": {
      const write = name === "copy_family_trip_with_fx_v2";
      p = fields(
        raw,
        write
          ? "p_operation_id p_source_trip_id p_title p_scope"
          : "p_operation_id p_source_trip_id p_scope",
      );
      expenseId(p.p_operation_id);
      expenseId(p.p_source_trip_id);
      const scope = parseExpenseScope(p.p_scope);
      check(scope.trip_id === p.p_source_trip_id);
      if (write)
        check(
          typeof p.p_title === "string" &&
            p.p_title.trim().length > 0 &&
            p.p_title.trim() === p.p_title &&
            p.p_title.length <= 512,
        );
      return structuredClone({ ...p, p_scope: scope });
    }
    case "get_family_payment_proposal_context_v1":
    case "get_family_payment_context_v1": {
      const q = fields(raw, "p_trip_id p_payment_id p_desired");
      expenseId(q.p_trip_id);
      expenseId(q.p_payment_id);
      return {
        p_trip_id: q.p_trip_id,
        p_payment_id: q.p_payment_id,
        p_desired: parsePaymentDesired(q.p_desired),
      };
    }
    case "save_family_payment_command_v1": {
      const q = fields(raw, "p_command");
      return { p_command: parsePaymentCommand(q.p_command) };
    }
    case "get_family_payment_outcome_v1": {
      const q = fields(raw, "p_command p_cancel");
      check(typeof q.p_cancel === "boolean");
      return {
        p_command: parsePaymentCommand(q.p_command),
        p_cancel: q.p_cancel,
      };
    }
    case "get_family_settlement_proposal_context_v1":
    case "get_family_settlement_batch_context_v1": {
      const rawQuery = fields(raw, "p_trip_id p_mode p_selection p_metadata"),
        q = parseSettlementContextQuery({
          trip_id: rawQuery.p_trip_id,
          mode: rawQuery.p_mode,
          selection: rawQuery.p_selection,
          metadata: rawQuery.p_metadata,
        });
      return {
        p_trip_id: q.trip_id,
        p_mode: q.mode,
        p_selection: q.selection,
        p_metadata: q.metadata,
      };
    }
    case "save_family_settlement_batch_v1": {
      const q = fields(raw, "p_command");
      return { p_command: parseSettlementBatchCommand(q.p_command) };
    }
    case "get_family_settlement_batch_outcome_v1": {
      const q = fields(raw, "p_command p_cancel");
      check(typeof q.p_cancel === "boolean");
      return {
        p_command: parseSettlementBatchCommand(q.p_command),
        p_cancel: q.p_cancel,
      };
    }
    case "get_family_settlement_proposals_v1":
    case "get_family_payment_proposals_v1":
      p = fields(raw, "p_trip_id");
      break;
    case "save_family_payment_governance_v1": {
      const q = fields(raw, "p_command");
      return { p_command: parsePaymentGovernanceCommand(q.p_command) };
    }
    case "get_family_payment_governance_outcome_v1": {
      const q = fields(raw, "p_command p_cancel");
      check(typeof q.p_cancel === "boolean");
      return {
        p_command: parsePaymentGovernanceCommand(q.p_command),
        p_cancel: q.p_cancel,
      };
    }
    case "save_family_settlement_governance_v1": {
      const q = fields(raw, "p_command");
      return { p_command: parseSettlementGovernanceCommand(q.p_command) };
    }
    case "get_family_settlement_governance_outcome_v1": {
      const q = fields(raw, "p_command p_cancel");
      check(typeof q.p_cancel === "boolean");
      return {
        p_command: parseSettlementGovernanceCommand(q.p_command),
        p_cancel: q.p_cancel,
      };
    }
    default:
      throw Error("Unsupported FX API request");
  }
  Object.values(p).forEach(expenseId);
  return structuredClone(p);
}
/** Exact wrapper allowlist and source/session fencing; current SQL Auth/MFA and business checks remain authoritative. */
export function createExpenseFxRpc(
  expectedIdentity?: StayAuthIdentity,
): ExpenseFxRpc {
  const expected = expectedIdentity
    ? structuredClone(expectedIdentity)
    : undefined;
  return async (name, args) => {
    const input = request(name, args),
      owner = captureFamilyOperation(),
      source = getSupabaseUrl(),
      client = getSupabaseBrowserClient();
    const checkCurrent = () => {
      owner.assertCurrent();
      if (source !== getSupabaseUrl() || client !== getSupabaseBrowserClient())
        throw Error("FX API source changed");
    };
    checkCurrent();
    const opening = await owner.perform(() => stayAuthIdentity());
    checkCurrent();
    if (expected && expenseIdentity(opening) !== expenseIdentity(expected))
      throw Error("FX API sign-in changed");
    // Copy binds to the current expected caller, independently of the saved
    // original's session. SQL compares the complete scope before execution.
    const copyScope = input.p_scope as ExpenseScope | undefined;
    if (
      copyScope &&
      (copyScope.user_id !== opening.user_id ||
        copyScope.session_id !== opening.session_id)
    )
      throw Error("Expected current copy sign-in required");
    const command = input.p_command as
      | ExpenseFxCommand
      | ExpenseFxDeleteCommand
      | ExpenseFxReview
      | ExpenseFxDeleteReview
      | PaymentCommand
      | SettlementGovernanceCommand
      | PaymentGovernanceCommand
      | SettlementBatchCommand
      | undefined;
    if (
      command &&
      (command.scope.user_id !== opening.user_id ||
        (!name.includes("outcome") &&
          command.scope.session_id !== opening.session_id))
    )
      throw Error("Original FX sign-in required for dispatch");
    const fence = async () => {
      checkCurrent();
      const current = await owner.perform(() => stayAuthIdentity());
      checkCurrent();
      if (expenseIdentity(current) !== expenseIdentity(opening))
        throw Error("FX API sign-in changed");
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
export const expenseFxRpc: ExpenseFxRpc = createExpenseFxRpc();
export function expenseFxCommandPort(
  call: ExpenseFxRpc = expenseFxRpc,
): ExpenseFxCommandPort {
  return {
    context: (q) =>
      call("get_family_expense_fx_context_v1", {
        p_trip_id: q.trip_id,
        p_expense_id: q.expense_id,
        p_desired: q.desired,
        p_selection: q.selection,
        p_file_ids: q.file_ids,
      }),
    save: (c) => call("save_family_expense_fx_command_v1", { p_command: c }),
    outcome: (c, cancel) =>
      call("get_family_expense_fx_outcome_v1", {
        p_command: c,
        p_cancel: cancel,
      }),
  };
}
export function expenseFxDeletePort(
  call: ExpenseFxRpc = expenseFxRpc,
): ExpenseFxDeletePort {
  return {
    context: (trip, expense) =>
      call("get_family_expense_fx_delete_context_v1", {
        p_trip_id: trip,
        p_expense_id: expense,
      }),
    save: (c) => call("save_family_expense_fx_delete_v1", { p_command: c }),
    outcome: (c, cancel) =>
      call("get_family_expense_fx_delete_outcome_v1", {
        p_command: c,
        p_cancel: cancel,
      }),
  };
}
/** Exact reviewer dialect; the SDK validates redacted business evidence separately. */
export function expenseFxReviewPort(
  call: ExpenseFxRpc = expenseFxRpc,
  deletion = false,
): import("../../lib/costs/expenseFxReviewClient").ExpenseFxReviewPort {
  return {
    list: (trip) =>
      deletion
        ? call("get_family_expense_fx_delete_proposals_v1", { p_trip_id: trip })
        : call("get_family_expense_fx_proposals_v1", { p_trip_id: trip }),
    detail: (trip, proposal) =>
      deletion
        ? call("get_family_expense_fx_delete_proposal_v1", {
            p_trip_id: trip,
            p_proposal_id: proposal,
          })
        : call("get_family_expense_fx_proposal_v1", {
            p_trip_id: trip,
            p_proposal_id: proposal,
          }),
    review: (c) =>
      deletion
        ? call("review_family_expense_fx_delete_v1", {
            p_command: parseExpenseFxDeleteReview(c),
          })
        : call("review_family_expense_fx_command_v1", {
            p_command: parseExpenseFxReview(c),
          }),
    outcome: (c, cancel) =>
      deletion
        ? call("get_family_expense_fx_delete_review_outcome_v1", {
            p_command: parseExpenseFxDeleteReview(c),
            p_cancel: cancel,
          })
        : call("get_family_expense_fx_review_outcome_v1", {
            p_command: parseExpenseFxReview(c),
            p_cancel: cancel,
          }),
  };
}

/** Scope-bound copy API only; no unbound predecessor or new-operation fallback. */
export function expenseFxCopyPort(call: ExpenseFxRpc): TripFxCopyPort {
  return {
    copy: (c, scope) =>
      call("copy_family_trip_with_fx_v2", {
        p_operation_id: c.operation_id,
        p_source_trip_id: c.scope.trip_id,
        p_title: c.title,
        p_scope: scope,
      }),
    outcome: (operation, scope) =>
      call("get_family_trip_fx_copy_outcome_v2", {
        p_operation_id: operation,
        p_source_trip_id: scope.trip_id,
        p_scope: scope,
      }),
  };
}

/** Qualified transport only; callers retain and fence originals separately. */
export function paymentCommandPort(call: ExpenseFxRpc) {
  return {
    context: (trip: string, payment: string, desired: PaymentDesired | null) =>
      call("get_family_payment_context_v1", {
        p_trip_id: trip,
        p_payment_id: payment,
        p_desired: desired,
      }),
    save: (command: PaymentCommand) =>
      call("save_family_payment_command_v1", { p_command: command }),
    outcome: (command: PaymentCommand, cancel: boolean) =>
      call("get_family_payment_outcome_v1", {
        p_command: command,
        p_cancel: cancel,
      }),
  };
}

export function settlementBatchPort(call: ExpenseFxRpc): SettlementBatchPort {
  return {
    context: (q) =>
      call("get_family_settlement_batch_context_v1", {
        p_trip_id: q.trip_id,
        p_mode: q.mode,
        p_selection: q.selection,
        p_metadata: q.metadata,
      }),
    save: (command) =>
      call("save_family_settlement_batch_v1", { p_command: command }),
    outcome: (command, cancel) =>
      call("get_family_settlement_batch_outcome_v1", {
        p_command: command,
        p_cancel: cancel,
      }),
  };
}

export function paymentGovernancePort(
  call: ExpenseFxRpc,
): PaymentGovernancePort {
  return {
    context: (trip, payment, desired) =>
      call("get_family_payment_proposal_context_v1", {
        p_trip_id: trip,
        p_payment_id: payment,
        p_desired: desired,
      }),
    list: (trip) =>
      call("get_family_payment_proposals_v1", { p_trip_id: trip }),
    detail: (trip, proposal) =>
      call("get_family_payment_proposal_v1", {
        p_trip_id: trip,
        p_proposal_id: proposal,
      }),
    save: (command) =>
      call("save_family_payment_governance_v1", { p_command: command }),
    outcome: (command, cancel) =>
      call("get_family_payment_governance_outcome_v1", {
        p_command: command,
        p_cancel: cancel,
      }),
  };
}

export function settlementGovernancePort(
  call: ExpenseFxRpc,
): SettlementGovernancePort {
  return {
    context: (q) =>
      call("get_family_settlement_proposal_context_v1", {
        p_trip_id: q.trip_id,
        p_mode: q.mode,
        p_selection: q.selection,
        p_metadata: q.metadata,
      }),
    list: (trip) =>
      call("get_family_settlement_proposals_v1", { p_trip_id: trip }),
    detail: (trip, proposal) =>
      call("get_family_settlement_proposal_v1", {
        p_trip_id: trip,
        p_proposal_id: proposal,
      }),
    save: (command) =>
      call("save_family_settlement_governance_v1", { p_command: command }),
    outcome: (command, cancel) =>
      call("get_family_settlement_governance_outcome_v1", {
        p_command: command,
        p_cancel: cancel,
      }),
  };
}

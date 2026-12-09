import {
  parseExpenseBundleAck,
  parseExpenseBundleCommand,
  parseExpenseBundleReview,
} from "../costs/expenseBundle";
import { expenseId, parseExpenseReceipt } from "../costs/expenseContract";

type Row = Record<string, unknown>;
function requireValue(value: unknown): asserts value {
  if (!value) throw Error("Invalid expense bundle export evidence");
}
function object(value: unknown): Row {
  requireValue(value && typeof value === "object" && !Array.isArray(value));
  return value as Row;
}
function rows(value: unknown): Row[] {
  requireValue(Array.isArray(value));
  return value.map(object);
}
function fields(value: unknown, keys: string) {
  const row = object(value);
  requireValue(Object.keys(row).sort().join(",") === keys);
  return row;
}
function digest(value: unknown) {
  requireValue(typeof value === "string" && /^[a-f0-9]{64}$/.test(value));
}
export function isBundleExportIntent(row: Row) {
  const format = object(row.command).format;
  return (
    format === "family.expense-bundle-command.v1" ||
    format === "family.expense-bundle-review.v1"
  );
}
/** A reviewer's private parent remains redacted. Validate the historical result,
 * without fabricating an author command or treating it as current authority. */
function historicalAck(value: unknown) {
  const r = fields(
    value,
    "action,changed,expense_id,expense_revision_after,expense_revision_before,expense_sha256_after,format,operation_id,proposal_id,read_current_required,receipt_state_sha256_after,status,trip_id,trip_revision_after,trip_revision_before",
  );
  requireValue(r.format === "family.expense-bundle-ack.v1");
  const { receipt_state_sha256_after, ...base } = r;
  const a = parseExpenseReceipt({
    ...base,
    format: "family.expense-receipt.v1",
  });
  requireValue(a.action === "create" && a.expense_revision_before === null);
  if (a.status === "committed") digest(receipt_state_sha256_after);
  else requireValue(receipt_state_sha256_after === null);
  return a;
}
export function checkedBundleExportIntent(
  row: Row,
  references: Map<unknown, Row>,
) {
  const review =
    object(row.command).format === "family.expense-bundle-review.v1";
  requireValue(row.kind === (review ? "review" : "expense"));
  const command = review
    ? parseExpenseBundleReview(row.command)
    : parseExpenseBundleCommand(row.command);
  const s = command.scope;
  requireValue(
    s.trip_id === row.trip_id &&
      s.family_id === row.family_id &&
      s.user_id === row.actor_user_id &&
      s.person_id === row.actor_person_id &&
      s.session_id === row.original_session_id &&
      command.operation_id === row.operation_id,
  );
  if (!review) {
    const c = parseExpenseBundleCommand(command);
    requireValue(
      c.expense_id === row.expense_id &&
        row.proposal_id === null &&
        ["committed", "proposed", "cancelled"].includes(row.status as string),
    );
    if (row.status === "cancelled") requireValue(row.acknowledgement === null);
    else
      requireValue(
        parseExpenseBundleAck(row.acknowledgement, c).status === row.status,
      );
    return;
  }
  const c = parseExpenseBundleReview(command),
    parent = references.get(c.proposal_id);
  requireValue(
    parent &&
      parent.trip_id === row.trip_id &&
      parent.expense_id === row.expense_id &&
      parent.command_sha256 === c.command_sha256 &&
      row.proposal_id === c.proposal_id,
  );
  requireValue(row.status === "committed" || row.status === "cancelled");
  if (row.status === "cancelled") {
    requireValue(row.acknowledgement === null);
    return;
  }
  const a = fields(
      row.acknowledgement,
      "decision,format,operation_id,proposal_id,read_current_required,result",
    ),
    result = historicalAck(a.result);
  requireValue(
    a.format === "family.expense-bundle-review-ack.v1" &&
      a.read_current_required === true &&
      a.operation_id === c.operation_id &&
      a.proposal_id === c.proposal_id &&
      a.decision === (c.accept ? "approved" : "rejected"),
  );
  requireValue(
    result.operation_id === parent.operation_id &&
      result.trip_id === row.trip_id &&
      result.expense_id === row.expense_id &&
      result.proposal_id === c.proposal_id &&
      result.status === (c.accept ? "committed" : "rejected"),
  );
}
/** Pending bundle holds refer to prospective expense identities in immutable
 * originals, never to fabricated published expense rows. Current links and
 * historical holds/results are intentionally independent graphs. */
export function checkedBundleExportGraph(snapshot: Row) {
  const tables = object(snapshot.tables),
    trips = new Map(rows(tables.trips).map((r) => [expenseId(r.id), r]));
  const inventory = new Map(
    rows(snapshot.file_inventory).map((r) => [expenseId(r.id), r]),
  );
  const intents = new Map(
    rows(tables.expense_command_intents_v1).map((r) => [expenseId(r.id), r]),
  );
  const resolutions = new Map(
    rows(tables.expense_command_resolutions_v1).map((r) => [
      expenseId(r.proposal_id),
      r,
    ]),
  );
  const holds = rows(tables.expense_bundle_file_holds_v1);
  const grouped = new Map<unknown, unknown[]>();
  requireValue(
    new Set(
      holds.map((h) => expenseId(h.proposal_id) + ":" + expenseId(h.file_id)),
    ).size === holds.length,
  );
  for (const raw of holds) {
    const group = grouped.get(raw.proposal_id) ?? [];
    group.push(raw.file_id);
    grouped.set(raw.proposal_id, group);
    const h = fields(raw, "file_id,proposal_id,trip_id"),
      trip = expenseId(h.trip_id),
      file = inventory.get(expenseId(h.file_id)),
      row = intents.get(expenseId(h.proposal_id));
    requireValue(
      trips.has(trip) &&
        file?.trip_id === trip &&
        row &&
        row.trip_id === trip &&
        row.kind === "expense" &&
        row.status === "proposed" &&
        !resolutions.has(h.proposal_id as string),
    );
    const c = parseExpenseBundleCommand(row.command);
    requireValue(
      c.publication === "propose" &&
        c.receipt_files.some((f) => f.file_id === h.file_id),
    );
  }
  for (const row of intents.values()) {
    if (!isBundleExportIntent(row)) continue;
    if (row.kind === "expense") {
      const c = parseExpenseBundleCommand(row.command);
      if (row.status === "proposed" && !resolutions.has(row.id as string)) {
        const actual = (grouped.get(row.id) ?? []).sort();
        requireValue(
          JSON.stringify(actual) ===
            JSON.stringify(c.receipt_files.map((f) => f.file_id)),
        );
      }
    } else if (row.status === "committed") {
      const c = parseExpenseBundleReview(row.command),
        resolution = resolutions.get(expenseId(row.proposal_id));
      requireValue(
        resolution &&
          resolution.review_intent_id === row.id &&
          resolution.decision === (c.accept ? "approved" : "rejected"),
      );
    }
  }
  const referenced = new Set(
    [...intents.values()]
      .filter((r) => isBundleExportIntent(r) && r.kind === "review")
      .map((r) => expenseId(r.proposal_id)),
  );
  for (const raw of resolutions.values()) {
    const parent = intents.get(raw.proposal_id as string);
    if (
      !referenced.has(raw.proposal_id as string) &&
      (!parent ||
        object(parent.command).format !== "family.expense-bundle-command.v1")
    )
      continue;
    const r = fields(
      raw,
      "acknowledgement,decision,proposal_id,recorded_at,review_intent_id,withdrawn_by_person_id,withdrawn_by_user_id,withdrawn_session_id",
    );
    requireValue(
      typeof r.recorded_at === "string" &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(
          r.recorded_at,
        ) &&
        +r.recorded_at.slice(0, 4) > 0 &&
        Number.isFinite(Date.parse(r.recorded_at)) &&
        new Date(r.recorded_at.slice(0, 19) + "Z")
          .toISOString()
          .slice(0, 19) === r.recorded_at.slice(0, 19),
    );
    if (r.decision === "withdrawn") {
      requireValue(r.review_intent_id === null);
      expenseId(r.withdrawn_by_person_id);
    } else {
      expenseId(r.review_intent_id);
      requireValue(
        r.withdrawn_by_person_id === null &&
          r.withdrawn_by_user_id === null &&
          r.withdrawn_session_id === null &&
          r.acknowledgement === null,
      );
    }
    if (
      !parent ||
      object(parent.command).format !== "family.expense-bundle-command.v1"
    )
      continue;
    const c = parseExpenseBundleCommand(parent.command);
    requireValue(parent.status === "proposed" && c.publication === "propose");
    if (r.decision === "withdrawn") {
      requireValue(
        r.withdrawn_by_user_id === snapshot.requester_user_id &&
          r.withdrawn_by_person_id === snapshot.requester_person_id,
      );
      expenseId(r.withdrawn_session_id);
      requireValue(
        parseExpenseBundleAck(r.acknowledgement, c).status === "cancelled",
      );
    }
  }
  return { proposalHolds: holds };
}

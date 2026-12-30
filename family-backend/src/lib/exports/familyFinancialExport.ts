import {
  exportTripIndex,
  type ExportGraphReferences,
} from "./exportReferences";
import {
  checkedSettlementGovernanceExportGraph,
  SETTLEMENT_GOVERNANCE_EXPORT_TABLES,
} from "./settlementGovernanceExport";
import {
  checkedPaymentGovernanceExportGraph,
  PAYMENT_GOVERNANCE_EXPORT_TABLES,
} from "./paymentGovernanceExport";
import {
  checkedSettlementHistoryExportGraph,
  SETTLEMENT_EXPORT_TABLES,
} from "./settlementHistoryExport";
import {
  checkedPaymentHistoryExportGraph,
  PAYMENT_HISTORY_TABLES,
} from "./paymentHistoryExport";
import {
  checkedPaymentExportGraph,
  PAYMENT_EXPORT_TABLES,
} from "./paymentExport";
import {
  checkedFxExportGraph,
  checkedFxExportIntent,
  isFxExportIntent,
  FX_EXPORT_TABLES,
} from "./fxExport";
import {
  checkedBundleExportGraph,
  checkedBundleExportIntent,
  isBundleExportIntent,
} from "./bundleExport";
import {
  checkedReceiptExportGraph,
  checkedReceiptExportIntent,
  isReceiptExportIntent,
} from "./receiptExport";
import {
  expenseId,
  parseExactExpenseState,
  parseExpenseCommand,
  parseExpenseReceipt,
} from "../costs/expenseContract";
import { parseExpenseReview } from "../costs/expenseReview";
import {
  boundedMinor,
  decimalToMinor,
  recordedRate,
} from "../costs/exactMoney";

type Row = Record<string, unknown>;
const financialNames = [
  "trip_expenses",
  "trip_expense_shares",
  "trip_expense_payers",
  "trip_expense_items",
  "trip_expense_item_participants",
  "trip_expense_settlements",
  "trip_expense_versions_v1",
  "expense_command_intents_v1",
  "expense_proposal_references_v1",
  "expense_command_resolutions_v1",
  "expense_copy_operations_v1",
  "expense_copy_origins_v1",
] as const;
type FinancialTable = (typeof financialNames)[number];
export const FAMILY_FINANCIAL_EXPORT_MAX_BYTES = 8 * 1024 * 1024;
function requireValue(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid exact Family financial export");
}
function object(value: unknown): Row {
  requireValue(!!value && typeof value === "object" && !Array.isArray(value));
  return value as Row;
}
function rows(value: unknown): Row[] {
  requireValue(Array.isArray(value));
  return value.map(object);
}
function hash(value: unknown) {
  requireValue(typeof value === "string" && /^[a-f0-9]{64}$/.test(value));
}
function unique(values: unknown[]) {
  requireValue(new Set(values).size === values.length);
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
function bounded(value: unknown) {
  requireValue(
    new TextEncoder().encode(JSON.stringify(value)).length <=
      FAMILY_FINANCIAL_EXPORT_MAX_BYTES,
  );
}
function decimal(value: unknown) {
  requireValue(
    typeof value === "string" &&
      value.length <= 64 &&
      /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(value),
  );
}
function money(
  row: Row,
  major: string,
  minor: string,
  unit: unknown,
  nullable = false,
) {
  if (nullable && row[major] === null) {
    requireValue(row[minor] === null);
    return;
  }
  requireValue(decimalToMinor(row[major], unit) === boundedMinor(row[minor]));
}
function keyed(table: Row[], fields: string[]) {
  for (const row of table) fields.forEach((k) => expenseId(row[k]));
  unique(table.map((row) => fields.map((k) => row[k]).join(":")));
}
function grouped(table: Row[], field: string) {
  const result = new Map<unknown, Row[]>();
  for (const row of table) {
    const group = result.get(row[field]) ?? [];
    group.push(row);
    result.set(row[field], group);
  }
  return result;
}
function normalizedExpenses(
  t: Record<FinancialTable, Row[]>,
  trips: Set<string>,
) {
  const headers = new Map(
    t.trip_expenses.map((row) => [expenseId(row.id), row]),
  );
  const shares = grouped(t.trip_expense_shares, "expense_id"),
    payers = grouped(t.trip_expense_payers, "expense_id"),
    lineItems = grouped(t.trip_expense_items, "expense_id"),
    participants = grouped(t.trip_expense_item_participants, "item_id"),
    sharePeople = new Set(
      t.trip_expense_shares.map((row) => `${row.expense_id}:${row.person_id}`),
    );
  keyed(t.trip_expenses, ["id"]);
  keyed(t.trip_expense_items, ["id"]);
  for (const name of ["trip_expense_shares", "trip_expense_payers"] as const)
    keyed(t[name], ["expense_id", "person_id"]);
  keyed(t.trip_expense_item_participants, ["item_id", "person_id"]);
  const items = new Map(
    t.trip_expense_items.map((row) => [expenseId(row.id), row]),
  );
  for (const name of [
    "trip_expense_shares",
    "trip_expense_payers",
    "trip_expense_items",
  ] as const) {
    for (const row of t[name]) {
      const e = headers.get(expenseId(row.expense_id));
      requireValue(e && row.currency_minor_unit === e.currency_minor_unit);
      money(
        row,
        "amount",
        "amount_minor",
        e.currency_minor_unit,
        name === "trip_expense_shares",
      );
    }
  }
  for (const row of t.trip_expense_item_participants) {
    const item = items.get(expenseId(row.item_id));
    requireValue(
      item &&
        item.expense_id === row.expense_id &&
        sharePeople.has(`${row.expense_id}:${row.person_id}`),
    );
  }
  return [...headers.values()].map((row) => {
    requireValue(
      trips.has(expenseId(row.trip_id)) &&
        (row.ticket_lines === null ||
          (Array.isArray(row.ticket_lines) && row.ticket_lines.length === 0)),
    );
    money(row, "total_amount", "total_minor", row.currency_minor_unit);
    const keys = [
      "id",
      "trip_id",
      "name",
      "category",
      "currency_code",
      "currency_minor_unit",
      "total_minor",
      "expense_date",
      "note",
      "reservation_id",
      "exchange_rate",
      "split_mode",
      "allocation_version",
      "sort_order",
      "created_by_person_id",
      "expense_revision",
    ];
    const header = Object.fromEntries(keys.map((k) => [k, row[k]]));
    return parseExactExpenseState({
      ...header,
      shares: (shares.get(row.id) ?? []).map((s) => ({
        person_id: s.person_id,
        amount_minor: s.amount_minor,
        effective_minor: s.effective_minor,
      })),
      payers: (payers.get(row.id) ?? []).map((s) => ({
        person_id: s.person_id,
        amount_minor: s.amount_minor,
      })),
      items: (lineItems.get(row.id) ?? []).map((i) => ({
        id: i.id,
        name: i.name,
        amount_minor: i.amount_minor,
        sort_order: i.sort_order,
        person_ids: (participants.get(i.id) ?? []).map((p) => p.person_id),
      })),
    });
  });
}
function checkedProvenance(
  t: Record<FinancialTable, Row[]>,
  envelope: Row,
  trips: Set<string>,
) {
  keyed(t.expense_command_intents_v1, ["id"]);
  keyed(t.expense_proposal_references_v1, ["id"]);
  keyed(t.expense_command_resolutions_v1, ["proposal_id"]);
  const references = new Map(
    t.expense_proposal_references_v1.map((row) => [row.id, row]),
  );
  const intents = new Map(
    t.expense_command_intents_v1.map((row) => [row.id, row]),
  );
  for (const row of references.values()) {
    requireValue(trips.has(expenseId(row.trip_id)));
    expenseId(row.expense_id);
    hash(row.command_sha256);
    requireValue(
      Object.keys(row).sort().join(",") ===
        ([4, 5, 6, 7, 8, 9, 10].includes(envelope.schema_version as number)
          ? "command_sha256,expense_id,id,operation_id,trip_id"
          : "command_sha256,expense_id,id,trip_id"),
    );
    if ([4, 5, 6, 7, 8, 9, 10].includes(envelope.schema_version as number)) {
      expenseId(row.operation_id);
      const own = intents.get(row.id);
      if (own) requireValue(own.operation_id === row.operation_id);
    }
  }
  for (const row of intents.values()) {
    requireValue(
      row.actor_user_id === envelope.requester_user_id &&
        row.actor_person_id === envelope.requester_person_id &&
        row.family_id === envelope.family_id &&
        trips.has(expenseId(row.trip_id)),
    );
    expenseId(row.expense_id);
    hash(row.request_sha256);
    if (
      [4, 5, 6, 7, 8, 9, 10].includes(envelope.schema_version as number) &&
      row.kind === "review" &&
      row.status === "committed"
    ) {
      const parent = references.get(row.proposal_id);
      requireValue(
        parent &&
          object(object(row.acknowledgement).result).operation_id ===
            parent.operation_id,
      );
    }
    if (isFxExportIntent(row)) {
      requireValue(
        envelope.schema_version === 5 ||
          envelope.schema_version === 6 ||
          envelope.schema_version === 7 ||
          envelope.schema_version === 8 ||
          envelope.schema_version === 9 ||
          envelope.schema_version === 10,
      );
      checkedFxExportIntent(row, references, intents);
      continue;
    }
    if (isBundleExportIntent(row)) {
      requireValue(
        [4, 5, 6, 7, 8, 9, 10].includes(envelope.schema_version as number),
      );
      checkedBundleExportIntent(row, references);
      continue;
    }
    if (isReceiptExportIntent(row)) {
      requireValue(
        envelope.schema_version === 3 ||
          [4, 5, 6, 7, 8, 9, 10].includes(envelope.schema_version as number),
      );
      checkedReceiptExportIntent(row, references);
      continue;
    }
    const review = row.kind === "review";
    requireValue(review || row.kind === "expense");
    const command = review
      ? parseExpenseReview(row.command)
      : parseExpenseCommand(row.command);
    const scope = command.scope;
    requireValue(
      scope.trip_id === row.trip_id &&
        scope.family_id === row.family_id &&
        scope.user_id === row.actor_user_id &&
        scope.person_id === row.actor_person_id &&
        scope.session_id === row.original_session_id &&
        command.operation_id === row.operation_id,
    );
    if (review) {
      const c = parseExpenseReview(command),
        parent = references.get(c.proposal_id);
      requireValue(
        row.proposal_id === c.proposal_id &&
          parent &&
          parent.trip_id === row.trip_id &&
          parent.expense_id === row.expense_id &&
          parent.command_sha256 === c.command_sha256,
      );
      requireValue(row.status === "committed" || row.status === "cancelled");
      if (row.status === "committed") {
        const ack = object(row.acknowledgement),
          result = parseExpenseReceipt(ack.result);
        requireValue(
          ack.format === "family.expense-review-receipt.v1" &&
            ack.read_current_required === true &&
            result.status === (c.accept ? "committed" : "rejected") &&
            result.proposal_id === row.proposal_id,
        );
        requireValue(
          ack.operation_id === row.operation_id &&
            ack.proposal_id === row.proposal_id &&
            ack.decision === (c.accept ? "approved" : "rejected") &&
            result.trip_id === row.trip_id &&
            result.expense_id === row.expense_id,
        );
      } else requireValue(row.acknowledgement === null);
    } else {
      const c = parseExpenseCommand(command);
      requireValue(
        c.expense_id === row.expense_id &&
          row.proposal_id === null &&
          ["committed", "proposed", "cancelled"].includes(row.status as string),
      );
      if (row.status === "cancelled")
        requireValue(row.acknowledgement === null);
      else {
        const ack = parseExpenseReceipt(row.acknowledgement);
        requireValue(
          ack.status === row.status &&
            ack.operation_id === row.operation_id &&
            ack.trip_id === row.trip_id &&
            ack.expense_id === row.expense_id,
        );
      }
    }
  }
  for (const row of t.expense_command_resolutions_v1) {
    requireValue(
      intents.has(row.proposal_id) || references.has(row.proposal_id),
    );
    requireValue(
      ["approved", "rejected", "withdrawn"].includes(row.decision as string),
    );
    if (row.withdrawn_by_user_id !== null)
      requireValue(
        row.withdrawn_by_user_id === envelope.requester_user_id &&
          row.withdrawn_by_person_id === envelope.requester_person_id,
      );
    else
      requireValue(
        row.withdrawn_session_id === null && row.acknowledgement === null,
      );
    if (row.review_intent_id !== null) expenseId(row.review_intent_id);
  }
  keyed(t.expense_copy_operations_v1, ["actor_user_id", "operation_id"]);
  keyed(t.expense_copy_origins_v1, [
    "actor_user_id",
    "operation_id",
    "source_expense_id",
  ]);
  const copies = new Map(
    t.expense_copy_operations_v1.map((row) => [row.operation_id, row]),
  );
  for (const row of copies.values()) {
    requireValue(
      row.actor_user_id === envelope.requester_user_id &&
        row.actor_person_id === envelope.requester_person_id &&
        row.family_id === envelope.family_id,
    );
    requireValue(
      trips.has(expenseId(row.source_trip_id)) &&
        trips.has(expenseId(object(row.result).trip_id)),
    );
  }
  unique(t.expense_copy_origins_v1.map((row) => row.destination_expense_id));
  for (const row of t.expense_copy_origins_v1) {
    const copy = copies.get(row.operation_id),
      template = parseExactExpenseState(row.template_snapshot);
    requireValue(
      row.actor_user_id === envelope.requester_user_id &&
        copy &&
        template.id === row.destination_expense_id &&
        template.trip_id === object(copy.result).trip_id &&
        template.id !== row.source_expense_id,
    );
    expenseId(row.destination_expense_id);
    hash(row.source_state_sha256);
    requireValue(boundedMinor(row.source_expense_revision) > 0n);
  }
}
/** Data reader only. Parsed history is never a current observation, write grant or replayable original. */
export function parseFamilyFinancialExport(
  value: unknown,
  references?: ExportGraphReferences,
) {
  bounded(value);
  const snapshot = object(structuredClone(value));
  requireValue(
    ((snapshot.schema_version === 2 &&
      snapshot.financial_format === "family.financial-export.v1") ||
      (snapshot.schema_version === 3 &&
        snapshot.financial_format === "family.financial-export.v2") ||
      (snapshot.schema_version === 4 &&
        snapshot.financial_format === "family.financial-export.v3") ||
      (snapshot.schema_version === 5 &&
        snapshot.financial_format === "family.financial-export.v4") ||
      (snapshot.schema_version === 6 &&
        snapshot.financial_format === "family.financial-export.v5") ||
      (snapshot.schema_version === 7 &&
        snapshot.financial_format === "family.financial-export.v6") ||
      (snapshot.schema_version === 8 &&
        snapshot.financial_format === "family.financial-export.v7") ||
      (snapshot.schema_version === 9 &&
        snapshot.financial_format === "family.financial-export.v8") ||
      (snapshot.schema_version === 10 &&
        snapshot.financial_format === "family.financial-export.v9")) &&
      snapshot.financial_provenance_scope ===
        "requester_owned_with_redacted_proposal_references",
  );
  expenseId(snapshot.family_id);
  expenseId(snapshot.requester_user_id);
  expenseId(snapshot.requester_person_id);
  const tables = object(snapshot.tables),
    counts = object(snapshot.row_counts);
  requireValue(
    Object.keys(tables).sort().join(",") ===
      Object.keys(counts).sort().join(","),
  );
  for (const [name, value] of Object.entries(tables))
    requireValue(
      Array.isArray(value) &&
        Number.isSafeInteger(counts[name]) &&
        counts[name] === value.length,
    );
  const financial = Object.fromEntries(
    financialNames.map((name) => [name, rows(tables[name])]),
  ) as Record<FinancialTable, Row[]>;
  const tripRows = rows(tables.trips);
  keyed(tripRows, ["id"]);
  const trips = new Set(
    tripRows.map((row) => {
      requireValue(row.family_id === snapshot.family_id);
      return expenseId(row.id);
    }),
  );
  const expenses = normalizedExpenses(financial, trips);
  const historyTrips = new Set(exportTripIndex(snapshot, references).keys());
  keyed(financial.trip_expense_versions_v1, ["trip_id"]);
  for (const row of financial.trip_expense_versions_v1)
    requireValue(
      historyTrips.has(expenseId(row.trip_id)) &&
        boundedMinor(row.revision) >= 0n,
    );
  keyed(financial.trip_expense_settlements, ["id"]);
  const settlementGovernanceEvidence =
    snapshot.schema_version === 10
      ? checkedSettlementGovernanceExportGraph(snapshot, historyTrips)
      : null;
  if (snapshot.schema_version !== 10)
    requireValue(
      SETTLEMENT_GOVERNANCE_EXPORT_TABLES.every((name) => !(name in tables)),
    );
  const paymentGovernanceEvidence =
    snapshot.schema_version === 9 || snapshot.schema_version === 10
      ? checkedPaymentGovernanceExportGraph(snapshot, historyTrips)
      : null;
  if (snapshot.schema_version !== 9 && snapshot.schema_version !== 10)
    requireValue(
      PAYMENT_GOVERNANCE_EXPORT_TABLES.every((name) => !(name in tables)),
    );
  const settlementHistoryEvidence =
    snapshot.schema_version === 8 ||
    snapshot.schema_version === 9 ||
    snapshot.schema_version === 10
      ? checkedSettlementHistoryExportGraph(snapshot, historyTrips)
      : null;
  if (
    snapshot.schema_version !== 8 &&
    snapshot.schema_version !== 9 &&
    snapshot.schema_version !== 10
  )
    requireValue(SETTLEMENT_EXPORT_TABLES.every((name) => !(name in tables)));
  const paymentHistoryEvidence =
    snapshot.schema_version === 7 ||
    snapshot.schema_version === 8 ||
    snapshot.schema_version === 9 ||
    snapshot.schema_version === 10
      ? checkedPaymentHistoryExportGraph(snapshot, historyTrips)
      : null;
  if (
    snapshot.schema_version !== 7 &&
    snapshot.schema_version !== 8 &&
    snapshot.schema_version !== 9 &&
    snapshot.schema_version !== 10
  )
    requireValue(PAYMENT_HISTORY_TABLES.every((name) => !(name in tables)));
  const paymentEvidence =
    snapshot.schema_version === 6 ||
    snapshot.schema_version === 7 ||
    snapshot.schema_version === 8 ||
    snapshot.schema_version === 9 ||
    snapshot.schema_version === 10
      ? checkedPaymentExportGraph(snapshot, historyTrips)
      : null;
  if (
    snapshot.schema_version !== 6 &&
    snapshot.schema_version !== 7 &&
    snapshot.schema_version !== 8 &&
    snapshot.schema_version !== 9 &&
    snapshot.schema_version !== 10
  ) {
    requireValue(
      PAYMENT_EXPORT_TABLES.every((name) => !(name in tables)) &&
        !("payment_restore_policy" in snapshot),
    );
    for (const row of financial.trip_expense_settlements) {
      requireValue(trips.has(expenseId(row.trip_id)));
      decimal(row.amount);
      recordedRate(row.exchange_rate);
    }
  }
  checkedProvenance(financial, snapshot, historyTrips);
  const receiptEvidence =
    snapshot.schema_version === 3 ||
    snapshot.schema_version === 4 ||
    snapshot.schema_version === 5 ||
    snapshot.schema_version === 6 ||
    snapshot.schema_version === 7 ||
    snapshot.schema_version === 8 ||
    snapshot.schema_version === 9 ||
    snapshot.schema_version === 10
      ? checkedReceiptExportGraph(snapshot)
      : null;
  const fxEvidence =
    snapshot.schema_version === 5 ||
    snapshot.schema_version === 6 ||
    snapshot.schema_version === 7 ||
    snapshot.schema_version === 8 ||
    snapshot.schema_version === 9 ||
    snapshot.schema_version === 10
      ? checkedFxExportGraph(
          snapshot,
          expenses,
          [
            ...(paymentEvidence?.quoteIds ?? []),
            ...(paymentHistoryEvidence?.quoteIds ?? []),
            ...(paymentGovernanceEvidence?.quoteIds ?? []),
          ],
          references,
        )
      : null;
  if (
    snapshot.schema_version !== 5 &&
    snapshot.schema_version !== 6 &&
    snapshot.schema_version !== 7 &&
    snapshot.schema_version !== 8 &&
    snapshot.schema_version !== 9 &&
    snapshot.schema_version !== 10
  )
    requireValue(FX_EXPORT_TABLES.every((name) => !(name in tables)));
  // Every FX hold is checked by the FX graph; the predecessor bundle graph
  // receives its own complete subset. No source evidence is discarded.
  const bundleSnapshot =
    snapshot.schema_version === 5 ||
    snapshot.schema_version === 6 ||
    snapshot.schema_version === 7 ||
    snapshot.schema_version === 8 ||
    snapshot.schema_version === 9 ||
    snapshot.schema_version === 10
      ? {
          ...snapshot,
          tables: {
            ...tables,
            expense_bundle_file_holds_v1: rows(
              tables.expense_bundle_file_holds_v1,
            ).filter((h) =>
              rows(tables.expense_command_intents_v1).some(
                (i) =>
                  i.id === h.proposal_id &&
                  object(i.command).format ===
                    "family.expense-bundle-command.v1",
              ),
            ),
          },
        }
      : snapshot;
  const bundleEvidence =
    snapshot.schema_version >= 4
      ? checkedBundleExportGraph(bundleSnapshot)
      : null;
  if (snapshot.schema_version < 4)
    requireValue(!("expense_bundle_file_holds_v1" in tables));
  if (snapshot.schema_version === 2)
    requireValue(
      !("trip_expense_receipts" in tables) &&
        !("receipt_proposal_file_holds_v1" in tables),
    );
  return freeze({
    schemaVersion:
      snapshot.schema_version === 10
        ? (10 as const)
        : snapshot.schema_version === 9
          ? (9 as const)
          : snapshot.schema_version === 8
            ? (8 as const)
            : snapshot.schema_version === 7
              ? (7 as const)
              : snapshot.schema_version === 6
                ? (6 as const)
                : snapshot.schema_version === 5
                  ? (5 as const)
                  : snapshot.schema_version === 4
                    ? (4 as const)
                    : snapshot.schema_version === 3
                      ? (3 as const)
                      : (2 as const),
    paymentEvidence,
    paymentHistoryEvidence,
    settlementHistoryEvidence,
    paymentGovernanceEvidence,
    settlementGovernanceEvidence,
    fxEvidence,
    bundleEvidence,
    receiptEvidence,
    exactFinancial: true as const,
    familyId: snapshot.family_id as string,
    requesterUserId: snapshot.requester_user_id as string,
    requesterPersonId: snapshot.requester_person_id as string,
    expenses,
    financialTables: financial,
    snapshot,
  });
}
export type ExactFamilyFinancialExport = ReturnType<
  typeof parseFamilyFinancialExport
>;
/** Legacy documents stay readable as legacy data; their JSON numbers cannot be certified as exact money. */
export function readFamilyExportDocument(text: string) {
  requireValue(
    typeof text === "string" &&
      new TextEncoder().encode(text).length <=
        FAMILY_FINANCIAL_EXPORT_MAX_BYTES,
  );
  const document = object(JSON.parse(text));
  if (
    document.schema_version === 2 ||
    document.schema_version === 3 ||
    document.schema_version === 4 ||
    document.schema_version === 5 ||
    document.schema_version === 6 ||
    document.schema_version === 7 ||
    document.schema_version === 8 ||
    document.schema_version === 9 ||
    document.schema_version === 10
  )
    return parseFamilyFinancialExport(document);
  requireValue(document.schema_version === 1);
  return freeze({
    schemaVersion: 1 as const,
    exactFinancial: false as const,
    snapshot: document,
  });
}

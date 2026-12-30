import {
  exportTripIndex,
  exportDeletedTripIds,
  type ExportGraphReferences,
} from "./exportReferences";
import {
  expenseId,
  expenseIdentity,
  parseExactExpenseState,
} from "../costs/expenseContract";
import { parseExpenseFxFact } from "../costs/expenseFxFact";
import { sameExpenseFxRate } from "../costs/expenseFxSnapshot";
import {
  parseExpenseFxCommand,
  parseExpenseFxAck,
  parseExpenseFxReview,
  parseExpenseFxReviewAck,
} from "../costs/expenseFxCommand";
import {
  parseExpenseFxDeleteCommand,
  parseExpenseFxDeleteAck,
  parseExpenseFxDeleteReview,
  parseExpenseFxDeleteReviewAck,
} from "../costs/expenseFxDelete";
import {
  parseExpenseFxCopyOrigin,
  parseTripFxCopyReceipt,
} from "../costs/expenseFxCopy";
import { boundedMinor, currencyUnit, recordedRate } from "../costs/exactMoney";
type Row = Record<string, unknown>;
export const FX_EXPORT_TABLES = [
  "expense_fx_facts_v1",
  "expense_fx_provider_quotes_v1",
  "expense_fx_delete_effects_v1",
  "expense_fx_copy_origins_v1",
  "expense_fx_proposal_outcomes_v1",
] as const;
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid managed FX export evidence");
}
function object(v: unknown): Row {
  check(v && typeof v === "object" && !Array.isArray(v));
  return v as Row;
}
function rows(v: unknown): Row[] {
  check(Array.isArray(v));
  return v.map(object);
}
function fields(v: unknown, keys: string): Row {
  const r = object(v);
  check(Object.keys(r).sort().join(",") === keys.split(" ").sort().join(","));
  return r;
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
function textValue(v: unknown): string {
  check(typeof v === "string");
  return v;
}
function hash(v: unknown) {
  check(typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
}
function stamp(v: unknown) {
  check(
    typeof v === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/.test(
        v,
      ) &&
      +v.slice(0, 4) > 0 &&
      Number.isFinite(Date.parse(v)),
  );
}
function keyed(rs: Row[], keys: string[]) {
  for (const r of rs) for (const k of keys) expenseId(r[k]);
  check(
    new Set(rs.map((r) => keys.map((k) => r[k]).join(":"))).size === rs.length,
  );
}
export function isFxExportIntent(r: Row) {
  return [
    "family.expense-fx-command.v1",
    "family.expense-fx-review.v1",
    "family.expense-fx-delete.v1",
    "family.expense-fx-delete-review.v1",
  ].includes(object(r.command).format as string);
}
const isDelete = (p: unknown) =>
  object(p).format === "family.expense-fx-delete.v1";
const parseCommand = (p: unknown) =>
  isDelete(p) ? parseExpenseFxDeleteCommand(p) : parseExpenseFxCommand(p);
const parseAck = (a: unknown, p: unknown) =>
  isDelete(p)
    ? parseExpenseFxDeleteAck(a, parseExpenseFxDeleteCommand(p))
    : parseExpenseFxAck(a, parseExpenseFxCommand(p));
function published(v: unknown, trip: string, expense: string) {
  const s = fields(v, "expense fx receipts"),
    m = parseExactExpenseState(s.expense),
    f = parseExpenseFxFact(s.fx);
  check(
    m.id === expense &&
      m.trip_id === trip &&
      f.expense_id === expense &&
      f.trip_id === trip &&
      f.source.currency_code === m.currency_code &&
      f.source.minor_unit === m.currency_minor_unit &&
      f.rate !== null &&
      sameExpenseFxRate(f.rate, m.exchange_rate),
  );
  let previous = "";
  check(Array.isArray(s.receipts) && s.receipts.length <= 128);
  for (const raw of s.receipts) {
    const r = fields(raw, "expense_id file_id attached_at"),
      id = expenseId(r.file_id);
    check(r.expense_id === expense && id > previous);
    stamp(r.attached_at);
    previous = id;
  }
  return f;
}
/** Validate a review result without inventing the other author's private context. */
function historicalAck(v: unknown, deletion: boolean) {
  const a = fields(
    v,
    "format operation_id expense_id trip_id publication status proposal_id changed money_changed fx_changed receipts_changed state_after trip_revision_after collection_revision_after context_sha256 read_current_required",
  );
  check(
    a.format ===
      (deletion
        ? "family.expense-fx-delete-ack.v1"
        : "family.expense-fx-ack.v1") &&
      a.publication === "propose" &&
      a.read_current_required === true &&
      ["committed", "rejected"].includes(textValue(a.status)),
  );
  for (const k of ["operation_id", "expense_id", "trip_id", "proposal_id"])
    expenseId(a[k]);
  hash(a.context_sha256);
  for (const k of [
    "changed",
    "money_changed",
    "fx_changed",
    "receipts_changed",
  ])
    check(typeof a[k] === "boolean");
  check(a.changed === (a.money_changed || a.fx_changed || a.receipts_changed));
  if (a.status === "rejected")
    check(
      !a.changed &&
        a.state_after === null &&
        a.trip_revision_after === null &&
        a.collection_revision_after === null,
    );
  else {
    check(
      typeof a.trip_revision_after === "number" &&
        Number.isSafeInteger(a.trip_revision_after) &&
        a.trip_revision_after > 0 &&
        boundedMinor(a.collection_revision_after) >= 0n,
    );
    if (deletion)
      check(
        a.money_changed &&
          a.fx_changed &&
          same(a.state_after, { expense: null, fx: null, receipts: [] }),
      );
    else
      published(a.state_after, expenseId(a.trip_id), expenseId(a.expense_id));
  }
  return a;
}
export function checkedFxExportIntent(
  row: Row,
  references: Map<unknown, Row>,
  intents: Map<unknown, Row>,
) {
  const format = textValue(object(row.command).format),
    review = format.endsWith("-review.v1"),
    deletion = format.startsWith("family.expense-fx-delete");
  const p = review
    ? deletion
      ? parseExpenseFxDeleteReview(row.command)
      : parseExpenseFxReview(row.command)
    : parseCommand(row.command);
  check(row.kind === (review ? "review" : "expense"));
  const s = p.scope;
  check(
    s.trip_id === row.trip_id &&
      s.family_id === row.family_id &&
      s.user_id === row.actor_user_id &&
      s.person_id === row.actor_person_id &&
      s.session_id === row.original_session_id &&
      p.operation_id === row.operation_id,
  );
  if (!review) {
    const c = parseCommand(row.command);
    check(
      c.expense_id === row.expense_id &&
        row.proposal_id === null &&
        ["committed", "proposed", "cancelled"].includes(textValue(row.status)),
    );
    if (row.status === "cancelled") check(row.acknowledgement === null);
    else check(parseAck(row.acknowledgement, c).status === row.status);
    return;
  }
  const c = p as ReturnType<typeof parseExpenseFxReview>,
    parent = references.get(c.proposal_id);
  check(
    parent &&
      row.proposal_id === c.proposal_id &&
      parent.trip_id === row.trip_id &&
      parent.expense_id === row.expense_id &&
      parent.command_sha256 === c.command_sha256,
  );
  check(["committed", "cancelled"].includes(textValue(row.status)));
  if (row.status === "cancelled") {
    check(row.acknowledgement === null);
    return;
  }
  const a = fields(
      row.acknowledgement,
      "format operation_id proposal_id decision result read_current_required",
    ),
    result = historicalAck(a.result, deletion);
  check(
    a.format ===
      (deletion
        ? "family.expense-fx-delete-review-ack.v1"
        : "family.expense-fx-review-ack.v1") &&
      a.operation_id === c.operation_id &&
      a.proposal_id === c.proposal_id &&
      a.decision === (c.accept ? "approved" : "rejected") &&
      a.read_current_required === true &&
      result.operation_id === parent.operation_id &&
      result.trip_id === row.trip_id &&
      result.expense_id === row.expense_id &&
      result.proposal_id === c.proposal_id &&
      result.status === (c.accept ? "committed" : "rejected"),
  );
  const own = intents.get(c.proposal_id);
  if (own) {
    if (deletion)
      parseExpenseFxDeleteReviewAck(
        a,
        parseExpenseFxDeleteReview(c),
        parseExpenseFxDeleteCommand(own.command),
      );
    else
      parseExpenseFxReviewAck(
        a,
        parseExpenseFxReview(c),
        parseExpenseFxCommand(own.command),
      );
  }
}
function currency(v: unknown) {
  const c = fields(v, "currency_code minor_unit");
  check(
    typeof c.currency_code === "string" && /^[A-Z]{3}$/.test(c.currency_code),
  );
  currencyUnit(c.minor_unit);
  return c;
}
function quote(v: unknown) {
  const q = fields(
    v,
    "quote_id source target rate provider_key provider_reference quoted_at observed_at payload_sha256",
  );
  expenseId(q.quote_id);
  const source = currency(q.source),
    target = currency(q.target);
  check(source.currency_code !== target.currency_code);
  recordedRate(q.rate);
  check(
    typeof q.provider_key === "string" &&
      q.provider_key.trim() === q.provider_key &&
      q.provider_key.length > 0 &&
      q.provider_key.length <= 128 &&
      (q.provider_reference === null ||
        (typeof q.provider_reference === "string" &&
          q.provider_reference.length > 0 &&
          q.provider_reference.length <= 512)),
  );
  stamp(q.quoted_at);
  stamp(q.observed_at);
  hash(q.payload_sha256);
  return q;
}
/** Shared validation for immutable provider observations, including payment references. */
export function parseFxExportQuote(value: unknown) {
  return quote(value);
}
/** Every added table is complete, scoped and historical; nothing here grants replay. */
export function checkedFxExportGraph(
  snapshot: Row,
  expenses: ReturnType<typeof parseExactExpenseState>[],
  paymentQuoteIds: readonly string[] = [],
  references?: ExportGraphReferences,
) {
  const t = object(snapshot.tables),
    intents = new Map<unknown, Row>(
      rows(t.expense_command_intents_v1).map((r) => [expenseId(r.id), r]),
    ),
    refs = new Map<unknown, Row>(
      rows(t.expense_proposal_references_v1).map((r) => [expenseId(r.id), r]),
    ),
    resolutions = new Map<unknown, Row>(
      rows(t.expense_command_resolutions_v1).map((r) => [
        expenseId(r.proposal_id),
        r,
      ]),
    ),
    trips = new Set(exportTripIndex(snapshot, references).keys()),
    headers = new Map(expenses.map((e) => [e.id, e]));
  const facts = rows(t.expense_fx_facts_v1),
    quotes = rows(t.expense_fx_provider_quotes_v1),
    effects = rows(t.expense_fx_delete_effects_v1),
    copies = rows(t.expense_fx_copy_origins_v1),
    outcomes = rows(t.expense_fx_proposal_outcomes_v1);
  keyed(facts, ["expense_id"]);
  keyed(quotes, ["quote_id"]);
  keyed(effects, ["actor_user_id", "operation_id"]);
  keyed(copies, ["actor_user_id", "operation_id", "source_expense_id"]);
  keyed(outcomes, ["proposal_id"]);
  const retainedTrips = exportDeletedTripIds(snapshot, references);
  // Every current header needs exactly one fact; extra facts are retained Trash history only.
  const factIds = new Set(facts.map((f) => expenseId(f.expense_id)));
  check(expenses.every((e) => factIds.has(e.id)));
  if (!references) check(facts.length === expenses.length);
  const qm = new Map<unknown, Row>(
      quotes.map((raw) => {
        const q = quote(raw);
        return [q.quote_id, q];
      }),
    ),
    used = new Set<string>();
  check(
    !paymentQuoteIds.length ||
      [6, 7, 8, 9, 10].includes(snapshot.schema_version as number),
  );
  for (const id of paymentQuoteIds) {
    expenseId(id);
    check(qm.has(id));
    used.add(id);
  }
  const factQuote = (raw: unknown) => {
    const f = parseExpenseFxFact(raw);
    if (f.provenance.kind === "provider") {
      const p = f.provenance,
        q = qm.get(p.quote_id);
      check(
        q &&
          same(q.source, f.source) &&
          same(q.target, f.target) &&
          f.rate !== null &&
          sameExpenseFxRate(textValue(q.rate), f.rate) &&
          q.provider_key === p.provider_key &&
          q.provider_reference === p.provider_reference &&
          q.quoted_at === p.quoted_at &&
          q.observed_at === p.observed_at &&
          q.payload_sha256 === p.payload_sha256,
      );
      used.add(p.quote_id);
    }
    return f;
  };
  for (const raw of facts) {
    const f = factQuote(raw),
      e = headers.get(f.expense_id);
    if (!e) {
      check(retainedTrips.has(f.trip_id));
      continue;
    }
    check(
      trips.has(f.trip_id) &&
        f.trip_id === e.trip_id &&
        f.source.currency_code === e.currency_code &&
        f.source.minor_unit === e.currency_minor_unit &&
        f.rate !== null &&
        sameExpenseFxRate(f.rate, e.exchange_rate),
    );
  }
  const operations = new Map(
      rows(t.expense_copy_operations_v1).map((r) => [r.operation_id, r]),
    ),
    moneyOrigins = new Map(
      rows(t.expense_copy_origins_v1).map((r) => [
        `${r.operation_id}:${r.source_expense_id}`,
        r,
      ]),
    ),
    copyCounts = new Map<unknown, number>();
  for (const raw of copies) {
    const x = fields(
        raw,
        "actor_user_id operation_id source_expense_id source_fx source_fx_sha256 template_fx template_fx_sha256 recorded_at",
      ),
      c = operations.get(x.operation_id),
      o = moneyOrigins.get(`${x.operation_id}:${x.source_expense_id}`);
    check(x.actor_user_id === snapshot.requester_user_id && c && o);
    const receipt = parseTripFxCopyReceipt(c.result);
    parseExpenseFxCopyOrigin(
      {
        format: "family.expense-fx-copy-origin.v1",
        operation_id: expenseId(x.operation_id),
        source_expense_id: x.source_expense_id,
        destination_expense_id: o.destination_expense_id,
        source_expense_revision: o.source_expense_revision,
        source_money_sha256: o.source_state_sha256,
        template_money: o.template_snapshot,
        source_fx: x.source_fx,
        source_fx_sha256: x.source_fx_sha256,
        template_fx: x.template_fx,
        template_fx_sha256: x.template_fx_sha256,
      },
      {
        operation_id: expenseId(x.operation_id),
        source_trip_id: expenseId(c.source_trip_id),
        destination_trip_id: receipt.trip_id,
        person_id: expenseId(c.actor_person_id),
      },
    );
    stamp(x.recorded_at);
    factQuote(x.source_fx);
    factQuote(x.template_fx);
    copyCounts.set(x.operation_id, (copyCounts.get(x.operation_id) ?? 0) + 1);
  }
  for (const c of operations.values())
    if (object(c.result).copy_format === "family.trip-fx-copy.v1") {
      const r = parseTripFxCopyReceipt(c.result);
      check(
        r.proposed_by_person_id === c.actor_person_id &&
          r.financial.origin_count === (copyCounts.get(c.operation_id) ?? 0) &&
          rows(t.expense_copy_origins_v1).filter(
            (o) => o.operation_id === c.operation_id,
          ).length === r.financial.origin_count,
      );
    }
  const effectsByOp = new Map(effects.map((e) => [e.operation_id, e]));
  for (const e of effects) {
    fields(
      e,
      "actor_user_id operation_id trip_id expense_id transaction_id command_sha256 before_sha256 fx_sha256 recorded_at",
    );
    check(
      e.actor_user_id === snapshot.requester_user_id &&
        trips.has(expenseId(e.trip_id)) &&
        typeof e.transaction_id === "string" &&
        /^[1-9][0-9]*$/.test(e.transaction_id) &&
        BigInt(e.transaction_id) < 2n ** 64n,
    );
    for (const k of ["command_sha256", "before_sha256", "fx_sha256"])
      hash(e[k]);
    stamp(e.recorded_at);
    const i = [...intents.values()].find(
      (i) => i.operation_id === e.operation_id,
    );
    check(
      i &&
        i.status === "committed" &&
        i.trip_id === e.trip_id &&
        i.expense_id === e.expense_id,
    );
    const command = object(i.command);
    if (i.kind === "expense") {
      check(
        command.format === "family.expense-fx-delete.v1" &&
          i.request_sha256 === e.command_sha256 &&
          object(object(command.context).observation).fx_sha256 === e.fx_sha256,
      );
    } else {
      const ref = refs.get(i.proposal_id);
      check(
        command.format === "family.expense-fx-delete-review.v1" &&
          command.accept === true &&
          ref?.command_sha256 === e.command_sha256,
      );
      const own = intents.get(i.proposal_id);
      if (own)
        check(
          object(object(object(own.command).context).observation).fx_sha256 ===
            e.fx_sha256,
        );
    }
  }
  const outcomeIds = new Set<unknown>();
  for (const raw of outcomes) {
    const o = fields(raw, "proposal_id decision acknowledgement"),
      i = intents.get(o.proposal_id),
      r = resolutions.get(o.proposal_id);
    check(
      i &&
        r &&
        i.kind === "expense" &&
        i.status === "proposed" &&
        [
          "family.expense-fx-command.v1",
          "family.expense-fx-delete.v1",
        ].includes(textValue(object(i.command).format)) &&
        o.decision === r.decision,
    );
    const a = parseAck(o.acknowledgement, parseCommand(i.command));
    check(
      a.proposal_id === o.proposal_id &&
        a.status ===
          (o.decision === "approved"
            ? "committed"
            : o.decision === "rejected"
              ? "rejected"
              : "cancelled"),
    );
    if (a.status === "committed" && !isDelete(i.command))
      factQuote((a.state_after as Row).fx);
    if (o.decision === "withdrawn")
      check(same(o.acknowledgement, r.acknowledgement));
    outcomeIds.add(o.proposal_id);
  }
  for (const i of intents.values()) {
    if (!isFxExportIntent(i)) continue;
    const p = object(i.command),
      review = i.kind === "review",
      deletion = textValue(p.format).startsWith("family.expense-fx-delete");
    if (i.status === "committed" && deletion && (!review || p.accept))
      check(effectsByOp.has(i.operation_id));
    if (!review) {
      if (i.status !== "cancelled") {
        const c = parseCommand(p);
        if (c.context.fx_state !== null) factQuote(c.context.fx_state);
        if (!deletion) {
          const q = (c as ReturnType<typeof parseExpenseFxCommand>).context
            .fx_targets.provider_quote;
          if (q !== null) {
            check(same(q, qm.get(q.quote_id)));
            used.add(q.quote_id);
          }
        }
      }
      if (i.status === "proposed" && resolutions.has(i.id))
        check(outcomeIds.has(i.id));
    }
    if (i.status === "committed") {
      const a = object(
        review ? object(i.acknowledgement).result : i.acknowledgement,
      );
      if (!deletion && a.status === "committed")
        factQuote(object(a.state_after).fx);
    }
    if (review && i.status === "committed") {
      const r = resolutions.get(i.proposal_id);
      check(
        r &&
          r.review_intent_id === i.id &&
          r.decision === (p.accept ? "approved" : "rejected"),
      );
    }
  }
  const holds = rows(t.expense_bundle_file_holds_v1),
    inventory = new Map(rows(snapshot.file_inventory).map((f) => [f.id, f]));
  for (const h of holds) {
    const i = intents.get(h.proposal_id);
    check(
      i &&
        [
          "family.expense-bundle-command.v1",
          "family.expense-fx-command.v1",
        ].includes(textValue(object(i.command).format)),
    );
    if (object(i.command).format === "family.expense-fx-command.v1") {
      fields(h, "proposal_id file_id trip_id");
      check(
        i.status === "proposed" &&
          !resolutions.has(i.id) &&
          h.trip_id === i.trip_id &&
          inventory.get(h.file_id)?.trip_id === h.trip_id &&
          parseExpenseFxCommand(i.command).context.receipt_files.some(
            (f) => f.file_id === h.file_id,
          ),
      );
    }
  }
  for (const i of intents.values())
    if (object(i.command).format === "family.expense-fx-command.v1") {
      const actual = holds
          .filter((h) => h.proposal_id === i.id)
          .map((h) => h.file_id)
          .sort(),
        expected =
          i.status === "proposed" && !resolutions.has(i.id)
            ? parseExpenseFxCommand(i.command).context.receipt_files.map(
                (f) => f.file_id,
              )
            : [];
      check(same(actual, expected));
    }
  check(used.size === quotes.length);
  return { facts, quotes, effects, copies, outcomes };
}

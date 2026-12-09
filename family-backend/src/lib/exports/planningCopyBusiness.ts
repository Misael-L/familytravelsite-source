import {
  expenseId,
  expenseIdentity,
  parseExactExpenseState,
} from "../costs/expenseContract";
import { parseExpenseFxFact } from "../costs/expenseFxFact";
import { sameExpenseFxRate } from "../costs/expenseFxSnapshot";
import { parseExpensePlanningState } from "../costs/expensePlanning";
import {
  parseExpenseFxCopyOrigin,
  parseTripFxCopyReceipt,
} from "../costs/expenseFxCopy";
import {
  boundedMinor,
  decimalToMinor,
  minorToDecimal,
} from "../costs/exactMoney";
type Row = Record<string, any>;
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid preserve-only planning copy export");
}
function object(v: unknown): Row {
  check(v && typeof v === "object" && !Array.isArray(v));
  return v as Row;
}
function fields(v: unknown, names: string): Row {
  const r = object(v);
  check(Object.keys(r).sort().join(",") === names.split(" ").sort().join(","));
  return r;
}
function rows(v: unknown): Row[] {
  check(Array.isArray(v));
  return v.map(object);
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
function hash(v: unknown) {
  check(typeof v === "string" && /^[0-9a-f]{64}$/.test(v));
}
function stamp(v: unknown) {
  check(
    typeof v === "string" &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(v) &&
      +v.slice(0, 4) > 0 &&
      Number.isFinite(Date.parse(v)) &&
      new Date(v).toISOString().slice(0, 19) === v.slice(0, 19),
  );
}
function index(r: Row[], key = "id") {
  const m = new Map<string, Row>();
  for (const v of r) {
    const id = expenseId(v[key]);
    check(!m.has(id));
    m.set(id, v);
  }
  return m;
}
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
function legacyReceipt(value: unknown) {
  const r = fields(
    value,
    "trip_id occasion financial copy_format proposal_id reminder_days audience_branch_id proposed_by_person_id planning",
  );
  check(r.copy_format === "family.trip-planning-copy.v1");
  const { planning: _planning, ...rest } = r;
  return parseTripFxCopyReceipt({
    ...rest,
    copy_format: "family.trip-fx-copy.v1",
  });
}
/** Pure business validation. No Auth scope or permission flags are manufactured
 * to pass another author's published evidence through an authenticated parser. */
function business(value: unknown, trip: string) {
  const b = fields(
    value,
    "format source_trip_id financial planning observation policy complete",
  );
  check(
    b.format === "family.trip-planning-copy-business.v1" &&
      b.source_trip_id === trip &&
      b.complete === true,
  );
  const f = fields(
    b.financial,
    "format trip_revision collection_revision trip_currency_code counts entries receipts complete",
  );
  check(
    f.format === "family.expense-snapshot.v3" &&
      f.complete === true &&
      Number.isSafeInteger(f.trip_revision) &&
      f.trip_revision > 0,
  );
  check(boundedMinor(f.collection_revision) >= 0n);
  check(
    f.trip_currency_code === null ||
      (typeof f.trip_currency_code === "string" &&
        /^[A-Z]{3}$/.test(f.trip_currency_code)),
  );
  const counts = fields(
    f.counts,
    "expenses shares payers items item_participants receipts fx_facts",
  );
  check(
    Object.values(counts).every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 20000,
    ),
  );
  check(
    counts.expenses <= 10000 &&
      Object.values(counts).reduce((a, n) => a + n, 0) <= 20000,
  );
  const entries = rows(f.entries),
    receipts = rows(f.receipts),
    plans = rows(b.planning);
  const actual = {
    expenses: entries.length,
    shares: 0,
    payers: 0,
    items: 0,
    item_participants: 0,
    receipts: receipts.length,
    fx_facts: entries.length,
  };
  const source = new Map<string, Row>();
  let previous = "";
  for (const e of entries) {
    fields(e, "created_at state fx");
    stamp(e.created_at);
    const s = parseExactExpenseState(e.state),
      x = parseExpenseFxFact(e.fx);
    check(
      s.trip_id === trip &&
        s.id > previous &&
        x.expense_id === s.id &&
        x.trip_id === trip &&
        x.source.currency_code === s.currency_code &&
        x.source.minor_unit === s.currency_minor_unit &&
        x.rate !== null &&
        sameExpenseFxRate(x.rate, s.exchange_rate),
    );
    previous = s.id;
    source.set(s.id, e);
    actual.shares += s.shares.length;
    actual.payers += s.payers.length;
    actual.items += s.items.length;
    actual.item_participants += s.items.reduce(
      (n, i) => n + i.person_ids.length,
      0,
    );
  }
  check(same(counts, actual));
  previous = "";
  const receiptCount = new Map<string, number>();
  for (const r of receipts) {
    fields(r, "expense_id file_id attached_at");
    const id = expenseId(r.expense_id),
      key = id + ":" + expenseId(r.file_id);
    stamp(r.attached_at);
    check(source.has(id) && key > previous);
    previous = key;
    const n = (receiptCount.get(id) ?? 0) + 1;
    check(n <= 128);
    receiptCount.set(id, n);
  }
  const planning = new Map<
    string,
    ReturnType<typeof parseExpensePlanningState>
  >();
  for (const raw of plans) {
    const p = parseExpensePlanningState(raw);
    check(source.has(p.expense_id) && !planning.has(p.expense_id));
    planning.set(p.expense_id, p);
  }
  check(planning.size === source.size);
  const o = fields(
    b.observation,
    "trip_revision expense_collection_revision trip_sha256 financial_sha256 planning_sha256 planning_rows_sha256 currencies_sha256 direct_history_sha256 governance_history_sha256 source_sha256",
  );
  check(
    o.trip_revision === f.trip_revision &&
      o.expense_collection_revision === f.collection_revision,
  );
  for (const k of Object.keys(o).filter((k) => k.endsWith("_sha256")))
    hash(o[k]);
  fields(b.policy, "money fx receipts planning history");
  check(
    same(b.policy, {
      money: "fresh_unallocated",
      fx: "historical_origin_only",
      receipts: "excluded",
      planning: "independent_destination_clock",
      history: "source_lineage_without_replay",
    }),
  );
  return { source, planning, observation: o };
}
function publishedAck(value: unknown, e: Row, b: ReturnType<typeof business>) {
  const a = fields(
    value,
    "format operation_id source_trip_id destination_trip_id source_sha256 receipt financial_origins planning_origins read_current_required",
  );
  check(
    a.format === "family.trip-planning-copy-ack.v1" &&
      a.operation_id === e.operation_id &&
      a.source_trip_id === e.source_trip_id &&
      a.destination_trip_id === e.destination_trip_id &&
      a.source_sha256 === b.observation.source_sha256 &&
      a.read_current_required === true &&
      a.destination_trip_id !== a.source_trip_id,
  );
  const receipt = legacyReceipt(a.receipt);
  check(
    receipt.trip_id === a.destination_trip_id &&
      receipt.proposed_by_person_id === e.actor_person_id,
  );
  fields(a.receipt.planning, "clock_policy history_policy source_sha256");
  check(
    same(a.receipt.planning, {
      clock_policy: "independent_destination_clock",
      history_policy: "source_lineage_without_replay",
      source_sha256: a.source_sha256,
    }),
  );
  const money = rows(a.financial_origins),
    plans = rows(a.planning_origins);
  check(
    money.length === b.source.size &&
      plans.length === money.length &&
      receipt.financial.origin_count === money.length,
  );
  const origins = new Map<string, Row>(),
    destinations = new Set<string>(),
    bookings = new Map<string, string>();
  let previous = "";
  for (const raw of money) {
    const x = parseExpenseFxCopyOrigin(raw, {
      operation_id: e.operation_id,
      source_trip_id: e.source_trip_id,
      destination_trip_id: e.destination_trip_id,
      person_id: e.actor_person_id,
    });
    const old = b.source.get(x.source_expense_id),
      after = x.template_money;
    check(
      old &&
        x.source_expense_id > previous &&
        !destinations.has(x.destination_expense_id),
    );
    previous = x.source_expense_id;
    destinations.add(x.destination_expense_id);
    origins.set(x.source_expense_id, raw);
    const before = parseExactExpenseState(old.state);
    check(
      x.source_expense_revision === before.expense_revision &&
        same(x.source_fx, old.fx),
    );
    for (const k of [
      "name",
      "category",
      "currency_code",
      "expense_date",
      "note",
      "sort_order",
    ] as const)
      check(same(before[k], after[k]));
    check(
      decimalToMinor(
        minorToDecimal(before.total_minor, before.currency_minor_unit),
        after.currency_minor_unit,
      ).toString() === after.total_minor,
    );
    if (before.reservation_id === null) check(after.reservation_id === null);
    else {
      check(
        after.reservation_id !== null &&
          before.reservation_id !== after.reservation_id,
      );
      if (bookings.has(before.reservation_id))
        check(bookings.get(before.reservation_id) === after.reservation_id);
      else {
        check(![...bookings.values()].includes(after.reservation_id));
        bookings.set(before.reservation_id, after.reservation_id);
      }
    }
  }
  previous = "";
  for (const raw of plans) {
    const p = fields(
      raw,
      "format operation_id source_expense_id destination_expense_id source_planning source_planning_sha256 template_planning template_planning_sha256",
    );
    const m = origins.get(p.source_expense_id),
      before = parseExpensePlanningState(p.source_planning),
      after = parseExpensePlanningState(p.template_planning);
    check(
      p.format === "family.expense-planning-copy-origin.v1" &&
        p.operation_id === e.operation_id &&
        p.source_expense_id > previous &&
        m &&
        p.destination_expense_id === m.destination_expense_id &&
        before.expense_id === p.source_expense_id &&
        same(before, b.planning.get(p.source_expense_id)) &&
        after.expense_id === p.destination_expense_id &&
        same(before.desired, after.desired),
    );
    previous = p.source_expense_id;
    hash(p.source_planning_sha256);
    hash(p.template_planning_sha256);
    check(
      after.planning_revision ===
        (before.desired.person_count === null &&
        before.desired.day_count === null
          ? "0"
          : "1"),
    );
  }
  return a;
}

export {
  legacyReceipt as planningCopyLegacyReceipt,
  business as parsePublishedPlanningCopyBusiness,
  publishedAck as parsePublishedPlanningCopyAck,
};

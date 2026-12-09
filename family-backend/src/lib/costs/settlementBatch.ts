import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
  type ExpenseScope,
} from "./expenseContract";
import { boundedMinor, currencyUnit } from "./exactMoney";
import {
  calculateSettlementTransfers,
  type ExactSettlementPart,
  type ExactSettlementTransfer,
} from "./exactSettlement";
import {
  parseExactPaymentState,
  type ExactPaymentState,
} from "./settlementSnapshot";
import type { ExpenseClientOwner } from "./expenseCommandClient";
type Row = Record<string, any>;
type Currency = { currency_code: string; minor_unit: number };
export type SettlementMoney = {
  format: "family.settlement-money.v1";
  currency: Currency | null;
  status: "known" | "unavailable";
  reasons: readonly {
    kind: "currency" | "expense" | "payment";
    id: string | null;
    reason: string;
  }[];
  money: {
    projected_minor: string;
    planned_minor: string;
    funded_minor: string;
    payments_minor: string;
    balances: readonly ExactSettlementPart[];
    flows: readonly ExactSettlementTransfer[];
  } | null;
};
export type SettlementSelection = {
  from_person_id: string;
  to_person_id: string;
} | null;
export type SettlementMetadata = {
  settled_on: string | null;
  note: string | null;
};
export type SettlementContext = {
  format: "family.settlement-batch-context.v1";
  scope: ExpenseScope;
  mode: "quick" | "all";
  selection: SettlementSelection;
  metadata: SettlementMetadata;
  money: SettlementMoney;
  transfers: readonly ExactSettlementTransfer[];
  blockers: readonly { person_id: string; reason: "inactive_or_removed" }[];
  observation: {
    trip_revision: number;
    expense_collection_revision: string;
    payment_collection_revision: string;
    cohort_sha256: string;
    targets_sha256: string;
  };
  admission: { commands: boolean; native_controls: false };
};
export type SettlementBatchCommand = {
  format: "family.settlement-batch-command.v1";
  operation_id: string;
  scope: ExpenseScope;
  context: SettlementContext;
};
export type SettlementBatchAck = {
  format: "family.settlement-batch-ack.v1";
  operation_id: string;
  trip_id: string;
  mode: "quick" | "all";
  selection: SettlementSelection;
  changed: boolean;
  payment_count: number;
  payments: readonly ExactPaymentState[];
  money_before: SettlementMoney;
  money_after: SettlementMoney;
  trip_revision_after: number;
  expense_collection_revision: string;
  payment_collection_revision_after: string;
  read_current_required: true;
};
export type SettlementBatchOriginal = {
  format: "family.settlement-batch-original.v1";
  source_url: string;
  command: SettlementBatchCommand;
};
export type SettlementContextQuery = {
  trip_id: string;
  mode: "quick" | "all";
  selection: SettlementSelection;
  metadata: SettlementMetadata;
};
export const sameSettlementData = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid observed settlement batch protocol");
}
function fields(v: unknown, keys: string): Row {
  check(v && typeof v === "object" && !Array.isArray(v));
  const r = v as Row;
  check(Object.keys(r).sort().join(",") === keys.split(" ").sort().join(","));
  return r;
}
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
function hash(v: unknown) {
  check(typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
}
function currency(v: unknown): Currency {
  const c = fields(v, "currency_code minor_unit");
  check(
    typeof c.currency_code === "string" && /^[A-Z]{3}$/.test(c.currency_code),
  );
  currencyUnit(c.minor_unit);
  return c as Currency;
}
function selection(mode: unknown, s: unknown) {
  check(mode === "quick" || mode === "all");
  if (mode === "all") check(s === null);
  else {
    const pair = fields(s, "from_person_id to_person_id");
    check(expenseId(pair.from_person_id) !== expenseId(pair.to_person_id));
  }
}
function metadata(v: unknown) {
  const r = fields(v, "settled_on note");
  check(
    r.note === null ||
      (typeof r.note === "string" &&
        new TextEncoder().encode(r.note).length <= 20000),
  );
  if (r.settled_on !== null)
    check(
      typeof r.settled_on === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(r.settled_on) &&
        +r.settled_on.slice(0, 4) > 0 &&
        Number.isFinite(Date.parse(r.settled_on + "T00:00:00Z")) &&
        new Date(r.settled_on + "T00:00:00Z").toISOString().slice(0, 10) ===
          r.settled_on,
    );
  return r;
}
function vector(v: unknown) {
  check(Array.isArray(v) && v.length <= 256);
  let prev = "";
  for (const p of v) {
    fields(p, "person_id amount_minor");
    const id = expenseId(p.person_id);
    check(id > prev);
    prev = id;
    boundedMinor(p.amount_minor);
  }
  return v as ExactSettlementPart[];
}
export function parseSettlementMoney(value: unknown): SettlementMoney {
  const r = fields(value, "format currency status reasons money");
  check(r.format === "family.settlement-money.v1");
  if (r.currency !== null) currency(r.currency);
  if (r.status === "unavailable") {
    check(
      r.money === null &&
        Array.isArray(r.reasons) &&
        r.reasons.length > 0 &&
        r.reasons.length <= 20001,
    );
    for (const reason of r.reasons) {
      fields(reason, "kind id reason");
      if (reason.kind === "currency")
        check(
          reason.id === null &&
            reason.reason === "unknown_target_currency" &&
            r.currency === null,
        );
      else {
        expenseId(reason.id);
        check(reason.kind === "expense" || reason.kind === "payment");
        check(
          [
            "unknown_fx",
            "different_frozen_target",
            ...(reason.kind === "expense" ? ["paid_without_participants"] : []),
          ].includes(reason.reason),
        );
      }
    }
  } else {
    check(
      r.status === "known" &&
        r.currency !== null &&
        sameSettlementData(r.reasons, []),
    );
    const m = fields(
      r.money,
      "projected_minor planned_minor funded_minor payments_minor balances flows",
    );
    for (const key of [
      "projected_minor",
      "planned_minor",
      "funded_minor",
      "payments_minor",
    ])
      boundedMinor(m[key]);
    check(
      boundedMinor(m.payments_minor) >= 0n &&
        boundedMinor(m.projected_minor) ===
          boundedMinor(m.planned_minor) + boundedMinor(m.funded_minor),
    );
    const b = vector(m.balances);
    check(sameSettlementData(calculateSettlementTransfers(b), m.flows));
  }
  return freeze(structuredClone(r) as SettlementMoney);
}
export function parseSettlementContextQuery(
  value: unknown,
): SettlementContextQuery {
  const q = fields(value, "trip_id mode selection metadata");
  expenseId(q.trip_id);
  selection(q.mode, q.selection);
  metadata(q.metadata);
  return freeze(structuredClone(q) as SettlementContextQuery);
}
function selected(
  mode: "quick" | "all",
  s: SettlementSelection,
  m: SettlementMoney,
) {
  check(m.status === "known" && m.money);
  if (mode === "all") return m.money.flows;
  const matches = m.money.flows.filter(
    (f) =>
      f.from_person_id === s?.from_person_id &&
      f.to_person_id === s.to_person_id,
  );
  check(matches.length === 1);
  return matches;
}
export function parseSettlementContext(value: unknown): SettlementContext {
  const c = fields(
    value,
    "format scope mode selection metadata money transfers blockers observation admission",
  );
  check(c.format === "family.settlement-batch-context.v1");
  parseExpenseScope(c.scope);
  selection(c.mode, c.selection);
  metadata(c.metadata);
  const m = parseSettlementMoney(c.money),
    o = fields(
      c.observation,
      "trip_revision expense_collection_revision payment_collection_revision cohort_sha256 targets_sha256",
    );
  check(Number.isSafeInteger(o.trip_revision) && o.trip_revision > 0);
  for (const k of [
    "expense_collection_revision",
    "payment_collection_revision",
  ])
    check(boundedMinor(o[k]) >= 0n);
  hash(o.cohort_sha256);
  hash(o.targets_sha256);
  check(Array.isArray(c.blockers) && c.blockers.length <= 256);
  let prev = "";
  for (const b of c.blockers) {
    fields(b, "person_id reason");
    const id = expenseId(b.person_id);
    check(id > prev && b.reason === "inactive_or_removed");
    prev = id;
    check(
      c.transfers.some(
        (f: ExactSettlementTransfer) =>
          f.from_person_id === id || f.to_person_id === id,
      ),
    );
  }
  const expected = m.status === "known" ? selected(c.mode, c.selection, m) : [];
  check(sameSettlementData(c.transfers, expected) && expected.length <= 128);
  check(
    sameSettlementData(c.admission, {
      commands: m.status === "known" && c.blockers.length === 0,
      native_controls: false,
    }),
  );
  if (m.money)
    boundedMinor(
      (
        boundedMinor(m.money.payments_minor) +
        expected.reduce((sum, f) => sum + boundedMinor(f.amount_minor), 0n)
      ).toString(),
    );
  return freeze(structuredClone(c) as SettlementContext);
}
export function parseSettlementBatchCommand(
  value: unknown,
): SettlementBatchCommand {
  const p = fields(value, "format operation_id scope context");
  check(
    p.format === "family.settlement-batch-command.v1" &&
      new TextEncoder().encode(JSON.stringify(p)).length <= 262144,
  );
  expenseId(p.operation_id);
  const scope = parseExpenseScope(p.scope),
    c = parseSettlementContext(p.context);
  check(c.admission.commands && sameSettlementData(scope, c.scope));
  return freeze(structuredClone(p) as SettlementBatchCommand);
}
export function parseSettlementBatchAck(
  value: unknown,
  command?: SettlementBatchCommand,
): SettlementBatchAck {
  const a = fields(
    value,
    "format operation_id trip_id mode selection changed payment_count payments money_before money_after trip_revision_after expense_collection_revision payment_collection_revision_after read_current_required",
  );
  check(
    a.format === "family.settlement-batch-ack.v1" &&
      a.read_current_required === true &&
      new TextEncoder().encode(JSON.stringify(a)).length <= 524288,
  );
  expenseId(a.operation_id);
  expenseId(a.trip_id);
  selection(a.mode, a.selection);
  check(
    Number.isSafeInteger(a.trip_revision_after) && a.trip_revision_after > 0,
  );
  check(
    boundedMinor(a.expense_collection_revision) >= 0n &&
      boundedMinor(a.payment_collection_revision_after) >= 0n,
  );
  const before = parseSettlementMoney(a.money_before),
    after = parseSettlementMoney(a.money_after);
  check(
    before.status === "known" &&
      after.status === "known" &&
      before.money &&
      after.money &&
      sameSettlementData(before.currency, after.currency),
  );
  const flows = selected(a.mode, a.selection, before);
  check(
    Number.isSafeInteger(a.payment_count) &&
      a.payment_count === flows.length &&
      a.payment_count <= 128 &&
      Array.isArray(a.payments) &&
      a.payments.length === a.payment_count &&
      a.changed === a.payment_count > 0,
  );
  const balances = new Map(
      before.money.balances.map((p) => [
        p.person_id,
        boundedMinor(p.amount_minor),
      ]),
    ),
    ids = new Set<string>();
  let total = 0n,
    actor: string | null = null;
  a.payments.forEach((v: unknown, index: number) => {
    const p = parseExactPaymentState(v),
      f = flows[index];
    check(
      !ids.has(p.id) &&
        p.id !== a.operation_id &&
        p.trip_id === a.trip_id &&
        p.revision === "1" &&
        p.from_person_id === f.from_person_id &&
        p.to_person_id === f.to_person_id,
    );
    ids.add(p.id);
    check(
      p.fx.provenance.kind === "identity" &&
        p.source.amount_minor === f.amount_minor &&
        sameSettlementData(
          {
            currency_code: p.source.currency_code,
            minor_unit: p.source.minor_unit,
          },
          before.currency,
        ) &&
        sameSettlementData(p.fx.target, before.currency),
    );
    check(
      p.created_by_person_id !== null &&
        p.fx.recorded_by_person_id === p.created_by_person_id,
    );
    if (actor !== null) check(actor === p.created_by_person_id);
    actor = p.created_by_person_id;
    const amount = boundedMinor(f.amount_minor);
    total += amount;
    check(balances.has(p.from_person_id) && balances.has(p.to_person_id));
    balances.set(p.from_person_id, balances.get(p.from_person_id)! + amount);
    balances.set(p.to_person_id, balances.get(p.to_person_id)! - amount);
  });
  for (const key of [
    "projected_minor",
    "planned_minor",
    "funded_minor",
  ] as const)
    check(before.money[key] === after.money[key]);
  check(
    boundedMinor(after.money.payments_minor) ===
      boundedMinor(before.money.payments_minor) + total,
  );
  check(
    sameSettlementData(
      after.money.balances,
      [...balances].map(([person_id, n]) => ({
        person_id,
        amount_minor: n.toString(),
      })),
    ),
  );
  if (a.mode === "all") check(after.money.flows.length === 0);
  if (command) {
    const p = parseSettlementBatchCommand(command),
      c = p.context,
      o = c.observation;
    check(
      a.operation_id === p.operation_id &&
        a.trip_id === p.scope.trip_id &&
        a.mode === c.mode &&
        sameSettlementData(a.selection, c.selection) &&
        sameSettlementData(before, c.money),
    );
    check(
      a.trip_revision_after === o.trip_revision + (a.changed ? 1 : 0) &&
        a.expense_collection_revision === o.expense_collection_revision &&
        boundedMinor(a.payment_collection_revision_after) ===
          boundedMinor(o.payment_collection_revision) + BigInt(a.payment_count),
    );
    for (const payment of a.payments) {
      check(
        payment.created_by_person_id === p.scope.person_id &&
          payment.fx.recorded_by_person_id === p.scope.person_id &&
          payment.settled_on === c.metadata.settled_on &&
          payment.note === c.metadata.note,
      );
    }
  }
  return freeze(structuredClone(a) as SettlementBatchAck);
}
export function parseSettlementBatchOutcome(
  value: unknown,
  original: SettlementBatchCommand,
) {
  const p = parseSettlementBatchCommand(original),
    r = fields(
      value,
      "format current_scope operation_id status acknowledgement",
    ),
    scope = parseExpenseScope(r.current_scope);
  check(
    r.format === "family.settlement-batch-outcome.v1" &&
      r.operation_id === p.operation_id &&
      sameSettlementData(scope, { ...p.scope, session_id: scope.session_id }) &&
      ["unknown", "committed", "cancelled"].includes(r.status),
  );
  if (r.status === "committed") parseSettlementBatchAck(r.acknowledgement, p);
  else check(r.acknowledgement === null);
  return freeze(structuredClone(r)) as Readonly<{
    format: "family.settlement-batch-outcome.v1";
    current_scope: ExpenseScope;
    operation_id: string;
    status: "unknown" | "committed" | "cancelled";
    acknowledgement: SettlementBatchAck | null;
  }>;
}
function origin(value: unknown) {
  check(typeof value === "string" && value.length <= 2048);
  const u = new URL(value);
  check(
    ["http:", "https:"].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === "/",
  );
  return u.origin;
}
export function parseSettlementBatchOriginal(
  value: unknown,
): SettlementBatchOriginal {
  const r = fields(value, "format source_url command");
  check(r.format === "family.settlement-batch-original.v1");
  origin(r.source_url);
  parseSettlementBatchCommand(r.command);
  return freeze(structuredClone(r) as SettlementBatchOriginal);
}
export function prepareSettlementBatchOriginal(
  source: string,
  operation: string,
  context: SettlementContext,
): SettlementBatchOriginal {
  const c = parseSettlementContext(context);
  return parseSettlementBatchOriginal({
    format: "family.settlement-batch-original.v1",
    source_url: source,
    command: {
      format: "family.settlement-batch-command.v1",
      operation_id: operation,
      scope: c.scope,
      context: c,
    },
  });
}
export type SettlementBatchPort = {
  context(query: SettlementContextQuery): Promise<unknown>;
  save(command: SettlementBatchCommand): Promise<unknown>;
  outcome(command: SettlementBatchCommand, cancel: boolean): Promise<unknown>;
};
/** No automatic retry or observation rebuild. A successor may inspect/cancel the
 * same source-bound original, while dispatch requires its original sign-in. */
export function createSettlementBatchClient(
  port: SettlementBatchPort,
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  check(["web", "native"].includes(surface));
  const capture = (
    trip: string,
    original?: SettlementBatchOriginal,
    successor = false,
  ) => {
    owner.assertCurrent();
    check(owner.surface === surface);
    const source = origin(owner.source()),
      scope = parseExpenseScope(owner.scope(trip));
    check(scope.trip_id === trip);
    if (original)
      check(
        origin(original.source_url) === source &&
          sameSettlementData(
            scope,
            successor
              ? { ...original.command.scope, session_id: scope.session_id }
              : original.command.scope,
          ),
      );
    return () => {
      owner.assertCurrent();
      check(
        owner.surface === surface &&
          origin(owner.source()) === source &&
          sameSettlementData(owner.scope(trip), scope),
      );
    };
  };
  const guarded = async <T>(work: () => Promise<T>, fence: () => void) => {
    try {
      return await work();
    } finally {
      fence();
    }
  };
  return Object.freeze({
    async prepare(query: SettlementContextQuery, operation: string) {
      const q = parseSettlementContextQuery(query);
      expenseId(operation);
      const fence = capture(q.trip_id),
        c = parseSettlementContext(await guarded(() => port.context(q), fence));
      check(
        sameSettlementData(c.scope, owner.scope(q.trip_id)) &&
          c.mode === q.mode &&
          sameSettlementData(c.selection, q.selection) &&
          sameSettlementData(c.metadata, q.metadata),
      );
      return prepareSettlementBatchOriginal(owner.source(), operation, c);
    },
    async dispatch(value: unknown) {
      const p = parseSettlementBatchOriginal(value),
        fence = capture(p.command.scope.trip_id, p);
      return parseSettlementBatchAck(
        await guarded(() => port.save(p.command), fence),
        p.command,
      );
    },
    async inspect(value: unknown, cancel = false) {
      check(typeof cancel === "boolean");
      const p = parseSettlementBatchOriginal(value),
        fence = capture(p.command.scope.trip_id, p, true),
        r = parseSettlementBatchOutcome(
          await guarded(() => port.outcome(p.command, cancel), fence),
          p.command,
        );
      check(
        sameSettlementData(
          r.current_scope,
          owner.scope(p.command.scope.trip_id),
        ),
      );
      return r;
    },
  });
}

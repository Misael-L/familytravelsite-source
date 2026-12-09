import { boundedMinor, decimalToMinor } from "./exactMoney";
import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
  type ExpenseScope,
} from "./expenseContract";
import {
  parseExpenseFxSelection,
  type ExpenseFxSelection,
} from "./expenseFxObservation";
import { sameExpenseFxRate } from "./expenseFxSnapshot";
import {
  parseExactPaymentState,
  type ExactPaymentState,
} from "./settlementSnapshot";
import type { ExpenseClientOwner } from "./expenseCommandClient";
type Row = Record<string, unknown>;
export type PaymentDesired = {
  format: "family.payment-desired.v1";
  from_person_id: string;
  to_person_id: string;
  amount: string;
  fx_selection: ExpenseFxSelection;
  settled_on: string | null;
  note: string | null;
};
export type PaymentContext = {
  format: "family.payment-context.v1";
  scope: ExpenseScope;
  payment_id: string;
  state: { revision: string; sha256: string } | null;
  desired: PaymentDesired | null;
  observation: {
    trip_revision: number;
    expense_collection_revision: string;
    payment_collection_revision: string;
    cohort_sha256: string;
    targets_sha256: string;
    desired_sha256: string;
  };
  authority: { direct: true; propose: false };
  admission: { commands: true; native_controls: false };
};
export type PaymentCommand = {
  format: "family.payment-command.v1";
  operation_id: string;
  payment_id: string;
  scope: ExpenseScope;
  action: "create" | "replace" | "delete";
  context: PaymentContext;
  desired: PaymentDesired | null;
};
export type PaymentAck = {
  format: "family.payment-ack.v1";
  operation_id: string;
  payment_id: string;
  trip_id: string;
  action: PaymentCommand["action"];
  changed: boolean;
  state_before: ExactPaymentState | null;
  state_after: ExactPaymentState | null;
  trip_revision_after: number;
  payment_collection_revision_after: string;
  read_current_required: true;
};
export type PaymentOriginal = {
  format: "family.payment-original.v1";
  source_url: string;
  command: PaymentCommand;
};
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid retained individual payment protocol");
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
export const samePaymentValue = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
function hash(v: unknown) {
  check(typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
}
function day(v: unknown) {
  if (v === null) return;
  check(
    typeof v === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(v) &&
      +v.slice(0, 4) > 0 &&
      Number.isFinite(Date.parse(v + "T00:00:00Z")) &&
      new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v,
  );
}
export function parsePaymentDesired(value: unknown): PaymentDesired | null {
  if (value === null) return null;
  const r = fields(
    value,
    "format from_person_id to_person_id amount fx_selection settled_on note",
  );
  check(r.format === "family.payment-desired.v1");
  check(expenseId(r.from_person_id) !== expenseId(r.to_person_id));
  check(
    typeof r.amount === "string" &&
      r.amount.length <= 64 &&
      /^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(r.amount) &&
      /[1-9]/.test(r.amount),
  );
  const selection = parseExpenseFxSelection(r.fx_selection);
  if (selection.mode === "replace")
    check(decimalToMinor(r.amount, selection.source.minor_unit) > 0n);
  check(
    r.note === null ||
      (typeof r.note === "string" &&
        new TextEncoder().encode(r.note).length <= 20000),
  );
  day(r.settled_on);
  return freeze(structuredClone(r) as PaymentDesired);
}
export function parsePaymentContext(v: unknown): PaymentContext {
  const c = fields(
      v,
      "format scope payment_id state desired observation authority admission",
    ),
    o = fields(
      c.observation,
      "trip_revision expense_collection_revision payment_collection_revision cohort_sha256 targets_sha256 desired_sha256",
    );
  check(c.format === "family.payment-context.v1");
  parseExpenseScope(c.scope);
  expenseId(c.payment_id);
  parsePaymentDesired(c.desired);
  check(
    samePaymentValue(c.authority, { direct: true, propose: false }) &&
      samePaymentValue(c.admission, { commands: true, native_controls: false }),
  );
  if (c.state !== null) {
    const state = fields(c.state, "revision sha256");
    check(boundedMinor(state.revision) > 0n);
    hash(state.sha256);
  }
  check(
    Number.isSafeInteger(o.trip_revision) && (o.trip_revision as number) > 0,
  );
  for (const key of [
    "expense_collection_revision",
    "payment_collection_revision",
  ])
    check(boundedMinor(o[key]) >= 0n);
  for (const key of ["cohort_sha256", "targets_sha256", "desired_sha256"])
    hash(o[key]);
  return freeze(structuredClone(c) as PaymentContext);
}
export function parsePaymentCommand(v: unknown): PaymentCommand {
  const r = fields(
    v,
    "format operation_id payment_id scope action context desired",
  );
  check(
    r.format === "family.payment-command.v1" &&
      new TextEncoder().encode(JSON.stringify(r)).length <= 131072,
  );
  check(expenseId(r.operation_id) !== expenseId(r.payment_id));
  const scope = parseExpenseScope(r.scope),
    c = parsePaymentContext(r.context),
    d = parsePaymentDesired(r.desired);
  check(
    c.payment_id === r.payment_id &&
      samePaymentValue(scope, c.scope) &&
      samePaymentValue(d, c.desired) &&
      ["create", "replace", "delete"].includes(r.action as string),
  );
  check(
    (r.action === "create") === (c.state === null) &&
      (r.action === "delete") === (d === null),
  );
  return freeze(structuredClone(r) as PaymentCommand);
}
export function parsePaymentAck(
  v: unknown,
  command?: PaymentCommand,
): PaymentAck {
  const a = fields(
    v,
    "format operation_id payment_id trip_id action changed state_before state_after trip_revision_after payment_collection_revision_after read_current_required",
  );
  check(
    a.format === "family.payment-ack.v1" &&
      a.read_current_required === true &&
      typeof a.changed === "boolean",
  );
  expenseId(a.operation_id);
  expenseId(a.payment_id);
  expenseId(a.trip_id);
  check(
    ["create", "replace", "delete"].includes(a.action as string) &&
      Number.isSafeInteger(a.trip_revision_after) &&
      (a.trip_revision_after as number) > 0,
  );
  check(boundedMinor(a.payment_collection_revision_after) >= 0n);
  const before =
      a.state_before === null ? null : parseExactPaymentState(a.state_before),
    after =
      a.state_after === null ? null : parseExactPaymentState(a.state_after);
  for (const p of [before, after])
    if (p) check(p.id === a.payment_id && p.trip_id === a.trip_id);
  check(
    (a.action === "create") === (before === null) &&
      (a.action === "delete") === (after === null),
  );
  if (a.action === "create")
    check(a.changed === true && after?.revision === "1");
  else if (a.action === "delete") check(a.changed === true);
  else {
    check(before && after);
    check(
      boundedMinor(after.revision) ===
        boundedMinor(before.revision) + (a.changed ? 1n : 0n),
    );
    check(
      after.created_at === before.created_at &&
        after.created_by_person_id === before.created_by_person_id,
    );
    if (!a.changed) check(samePaymentValue(before, after));
  }
  if (command) {
    const p = parsePaymentCommand(command),
      o = p.context.observation,
      d = p.desired;
    check(
      a.operation_id === p.operation_id &&
        a.payment_id === p.payment_id &&
        a.trip_id === p.scope.trip_id &&
        a.action === p.action,
    );
    check(
      a.trip_revision_after === o.trip_revision + (a.changed ? 1 : 0) &&
        boundedMinor(a.payment_collection_revision_after) ===
          boundedMinor(o.payment_collection_revision) + (a.changed ? 1n : 0n),
    );
    check((before?.revision ?? null) === (p.context.state?.revision ?? null));
    if (after && p.action === "create")
      check(
        after.created_by_person_id === p.scope.person_id &&
          after.fx.recorded_by_person_id === p.scope.person_id,
      );
    if (after && d) {
      check(
        after.from_person_id === d.from_person_id &&
          after.to_person_id === d.to_person_id &&
          after.settled_on === d.settled_on &&
          after.note === d.note,
      );
      if (after.source.minor_unit === null)
        check(before && after.source.amount === before.source.amount);
      else
        check(
          decimalToMinor(d.amount, after.source.minor_unit) ===
            boundedMinor(after.source.amount_minor),
        );
      const s = d.fx_selection;
      if (s.mode === "preserve") {
        check(
          before &&
            samePaymentValue(after.fx, before.fx) &&
            after.source.currency_code === before.source.currency_code &&
            after.source.minor_unit === before.source.minor_unit,
        );
      } else {
        check(
          samePaymentValue(after.fx.target, s.target) &&
            after.source.currency_code === s.source.currency_code &&
            after.source.minor_unit === s.source.minor_unit &&
            sameExpenseFxRate(after.fx.rate, s.rate),
        );
        const f = after.fx.provenance;
        check(f.kind === s.provenance.kind);
        if (f.kind === "manual" && s.provenance.kind === "manual")
          check(f.effective_at === s.provenance.effective_at);
        if (f.kind === "provider" && s.provenance.kind === "provider")
          check(f.quote_id === s.provenance.quote_id);
      }
    }
  }
  return freeze(structuredClone(a) as PaymentAck);
}
export function parsePaymentOutcome(v: unknown, original: PaymentCommand) {
  const p = parsePaymentCommand(original),
    r = fields(
      v,
      "format current_scope operation_id payment_id status acknowledgement",
    ),
    scope = parseExpenseScope(r.current_scope);
  check(
    r.format === "family.payment-outcome.v1" &&
      r.operation_id === p.operation_id &&
      r.payment_id === p.payment_id &&
      samePaymentValue(scope, { ...p.scope, session_id: scope.session_id }) &&
      ["unknown", "committed", "cancelled"].includes(r.status as string),
  );
  if (r.status === "committed") parsePaymentAck(r.acknowledgement, p);
  else check(r.acknowledgement === null);
  return freeze(structuredClone(r)) as Readonly<{
    format: "family.payment-outcome.v1";
    current_scope: ExpenseScope;
    operation_id: string;
    payment_id: string;
    status: "unknown" | "committed" | "cancelled";
    acknowledgement: PaymentAck | null;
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
export function parsePaymentOriginal(value: unknown): PaymentOriginal {
  const r = fields(value, "format source_url command");
  check(r.format === "family.payment-original.v1");
  origin(r.source_url);
  parsePaymentCommand(r.command);
  return freeze(structuredClone(r) as PaymentOriginal);
}
export function preparePaymentOriginal(
  source: string,
  operation: string,
  context: PaymentContext,
): PaymentOriginal {
  const c = parsePaymentContext(context);
  return parsePaymentOriginal({
    format: "family.payment-original.v1",
    source_url: source,
    command: {
      format: "family.payment-command.v1",
      operation_id: operation,
      payment_id: c.payment_id,
      scope: c.scope,
      action:
        c.desired === null ? "delete" : c.state === null ? "create" : "replace",
      context: c,
      desired: c.desired,
    },
  });
}
export type PaymentPort = {
  context(
    trip: string,
    payment: string,
    desired: PaymentDesired | null,
  ): Promise<unknown>;
  save(command: PaymentCommand): Promise<unknown>;
  outcome(command: PaymentCommand, cancel: boolean): Promise<unknown>;
};
/** Source-bound originals survive JSON round trips. A successor session may inspect
 * or cancel the same original, but cannot dispatch it or silently rebuild it. */
export function createPaymentClient(
  port: PaymentPort,
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  check(["web", "native"].includes(surface));
  const capture = (
    trip: string,
    original?: PaymentOriginal,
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
          samePaymentValue(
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
          samePaymentValue(owner.scope(trip), scope),
      );
    };
  };
  const guarded = async <T>(run: () => Promise<T>, fence: () => void) => {
    try {
      return await run();
    } finally {
      fence();
    }
  };
  return Object.freeze({
    async prepare(
      trip: string,
      payment: string,
      desired: PaymentDesired | null,
      operation: string,
    ) {
      expenseId(trip);
      expenseId(payment);
      expenseId(operation);
      const d = parsePaymentDesired(desired),
        fence = capture(trip),
        c = parsePaymentContext(
          await guarded(() => port.context(trip, payment, d), fence),
        );
      check(
        c.payment_id === payment &&
          samePaymentValue(c.scope, owner.scope(trip)) &&
          samePaymentValue(c.desired, d),
      );
      return preparePaymentOriginal(owner.source(), operation, c);
    },
    async dispatch(value: unknown) {
      const p = parsePaymentOriginal(value),
        fence = capture(p.command.scope.trip_id, p);
      return parsePaymentAck(
        await guarded(() => port.save(p.command), fence),
        p.command,
      );
    },
    async inspect(value: unknown, cancel = false) {
      check(typeof cancel === "boolean");
      const p = parsePaymentOriginal(value),
        fence = capture(p.command.scope.trip_id, p, true);
      const result = parsePaymentOutcome(
        await guarded(() => port.outcome(p.command, cancel), fence),
        p.command,
      );
      check(
        samePaymentValue(
          result.current_scope,
          owner.scope(p.command.scope.trip_id),
        ),
      );
      return result;
    },
  });
}

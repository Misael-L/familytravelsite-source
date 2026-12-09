import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
  type ExpenseScope,
} from "./expenseContract";
import {
  parseExpensePlanningContext,
  parseExpensePlanningDraft,
  assertExpensePlanningDraftCurrent,
  createExpensePlanningContextReader,
  type ExpensePlanningContext,
  type ExpensePlanningDraft,
  type ExpensePlanningQuery,
} from "./expensePlanningContext";
import {
  parseExpensePlanningState,
  type ExpensePlanningState,
} from "./expensePlanning";
import type { ExpenseClientOwner } from "./expenseCommandClient";
export type ExpensePlanningWriteContext = {
  format: "family.expense-planning-write-context.v1";
  context: ExpensePlanningContext;
  admission: { commands: true; native_controls: false };
};
export type ExpensePlanningCommand = {
  format: "family.expense-planning-command.v1";
  operation_id: string;
  expense_id: string;
  scope: ExpenseScope;
  context: ExpensePlanningContext;
};
export type ExpensePlanningOriginal = {
  format: "family.expense-planning-original.v1";
  source_url: string;
  command: ExpensePlanningCommand;
};
export type ExpensePlanningAck = {
  format: "family.expense-planning-ack.v1";
  operation_id: string;
  expense_id: string;
  trip_id: string;
  changed: boolean;
  state_before: ExpensePlanningState;
  state_after: ExpensePlanningState;
  trip_revision_after: number;
  context_sha256: string;
  read_current_required: true;
};
export type ExpensePlanningOutcome = {
  format: "family.expense-planning-outcome.v1";
  current_scope: ExpenseScope;
  operation_id: string;
  expense_id: string;
  status: "unknown" | "committed" | "cancelled";
  acknowledgement: ExpensePlanningAck | null;
};
export type ExpensePlanningPort = {
  context(query: ExpensePlanningQuery): Promise<unknown>;
  save(command: ExpensePlanningCommand): Promise<unknown>;
  outcome(command: ExpensePlanningCommand, cancel: boolean): Promise<unknown>;
};
function check(v: unknown): asserts v {
  if (!v) throw Error("Invalid retained expense planning original");
}
function fields(v: unknown, names: string) {
  check(v && typeof v === "object" && !Array.isArray(v));
  const x = v as Record<string, unknown>,
    keys = names.split(" ");
  check(
    Object.keys(x).length === keys.length &&
      keys.every((k) => Object.prototype.hasOwnProperty.call(x, k)),
  );
  return x;
}
function freeze<T>(v: T): T {
  if (v && typeof v === "object") {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
function origin(v: unknown) {
  check(typeof v === "string" && v.length <= 2048);
  const u = new URL(v);
  check(
    ["https:", "http:"].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === "/",
  );
  return u.origin;
}
export function parseExpensePlanningWriteContext(
  value: unknown,
): ExpensePlanningWriteContext {
  const w = fields(value, "format context admission"),
    c = parseExpensePlanningContext(w.context);
  check(
    w.format === "family.expense-planning-write-context.v1" &&
      c.money.authority.direct &&
      same(fields(w.admission, "commands native_controls"), {
        commands: true,
        native_controls: false,
      }),
  );
  return freeze(structuredClone(w) as ExpensePlanningWriteContext);
}
export function parseExpensePlanningCommand(
  value: unknown,
): ExpensePlanningCommand {
  const p = fields(value, "format operation_id expense_id scope context");
  check(
    p.format === "family.expense-planning-command.v1" &&
      new TextEncoder().encode(JSON.stringify(p)).length <= 786432,
  );
  const op = expenseId(p.operation_id),
    expense = expenseId(p.expense_id),
    scope = parseExpenseScope(p.scope),
    c = parseExpensePlanningContext(p.context);
  check(
    op !== expense &&
      c.money.expense_id === expense &&
      same(c.money.scope, scope) &&
      c.money.authority.direct,
  );
  return freeze(structuredClone(p) as ExpensePlanningCommand);
}
export function parseExpensePlanningOriginal(
  value: unknown,
): ExpensePlanningOriginal {
  const p = fields(value, "format source_url command");
  check(p.format === "family.expense-planning-original.v1");
  origin(p.source_url);
  parseExpensePlanningCommand(p.command);
  return freeze(structuredClone(p) as ExpensePlanningOriginal);
}
/** Explicit preparation against an independently admitted, unchanged context.
 * A proposal draft or changed read is never silently turned into a Direct save. */
export function prepareExpensePlanningOriginal(
  draft: ExpensePlanningDraft,
  admitted: ExpensePlanningWriteContext,
): ExpensePlanningOriginal {
  const d = parseExpensePlanningDraft(draft),
    w = parseExpensePlanningWriteContext(admitted);
  check(d.publication === "direct");
  assertExpensePlanningDraftCurrent(d, w.context);
  return parseExpensePlanningOriginal({
    format: "family.expense-planning-original.v1",
    source_url: d.source_url,
    command: {
      format: "family.expense-planning-command.v1",
      operation_id: d.operation_id,
      expense_id: d.context.money.expense_id,
      scope: d.context.money.scope,
      context: d.context,
    },
  });
}
export function parseExpensePlanningAck(
  value: unknown,
  command: ExpensePlanningCommand,
): ExpensePlanningAck {
  const p = parseExpensePlanningCommand(command),
    a = fields(
      value,
      "format operation_id expense_id trip_id changed state_before state_after trip_revision_after context_sha256 read_current_required",
    );
  const before = parseExpensePlanningState(a.state_before),
    after = parseExpensePlanningState(a.state_after),
    changed = !same(p.context.planning.desired, p.context.desired);
  check(
    a.format === "family.expense-planning-ack.v1" &&
      a.operation_id === p.operation_id &&
      a.expense_id === p.expense_id &&
      a.trip_id === p.scope.trip_id &&
      a.changed === changed &&
      a.read_current_required === true &&
      typeof a.context_sha256 === "string" &&
      /^[a-f0-9]{64}$/.test(a.context_sha256),
  );
  check(
    same(before, p.context.planning) &&
      after.expense_id === p.expense_id &&
      same(after.desired, p.context.desired) &&
      BigInt(after.planning_revision) ===
        BigInt(before.planning_revision) + (changed ? 1n : 0n),
  );
  const old = p.context.money.observation.trip_revision;
  check(
    typeof a.trip_revision_after === "number" &&
      Number.isSafeInteger(a.trip_revision_after) &&
      [0, 1].includes(a.trip_revision_after - old) &&
      (changed || a.trip_revision_after === old),
  );
  return freeze(structuredClone(a) as ExpensePlanningAck);
}
export function parseExpensePlanningOutcome(
  value: unknown,
  command: ExpensePlanningCommand,
): ExpensePlanningOutcome {
  const p = parseExpensePlanningCommand(command),
    o = fields(
      value,
      "format current_scope operation_id expense_id status acknowledgement",
    ),
    current = parseExpenseScope(o.current_scope);
  check(
    o.format === "family.expense-planning-outcome.v1" &&
      o.operation_id === p.operation_id &&
      o.expense_id === p.expense_id &&
      same({ ...p.scope, session_id: current.session_id }, current),
  );
  check(
    o.status === "unknown" ||
      o.status === "committed" ||
      o.status === "cancelled",
  );
  if (o.status === "committed") parseExpensePlanningAck(o.acknowledgement, p);
  else check(o.acknowledgement === null);
  return freeze(structuredClone(o) as ExpensePlanningOutcome);
}
/** Web originals only. No default/raw transport, rebasing, implicit retry or
 * successor-session save. Recovery can inspect the original under a new session
 * of the same source/account/Family/Person/Trip. */
export function createExpensePlanningCommandClient(
  port: ExpensePlanningPort,
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  check(surface === "web");
  const capture = (p: ExpensePlanningOriginal, successor: boolean) => {
    owner.assertCurrent();
    const current = parseExpenseScope(owner.scope(p.command.scope.trip_id)),
      source = origin(owner.source());
    check(
      owner.surface === surface &&
        source === origin(p.source_url) &&
        same(
          successor
            ? { ...p.command.scope, session_id: current.session_id }
            : p.command.scope,
          current,
        ),
    );
    return {
      current,
      fence: () => {
        owner.assertCurrent();
        check(
          owner.surface === surface &&
            source === origin(owner.source()) &&
            same(
              current,
              parseExpenseScope(owner.scope(p.command.scope.trip_id)),
            ),
        );
      },
    };
  };
  const reader = createExpensePlanningContextReader(async (q) => {
    check(owner.surface === surface);
    return parseExpensePlanningWriteContext(await port.context(q)).context;
  }, owner);
  return {
    async context(q: ExpensePlanningQuery) {
      owner.assertCurrent();
      const source = origin(owner.source()),
        scope = parseExpenseScope(owner.scope(q.trip_id));
      const fence = () => {
        owner.assertCurrent();
        check(
          owner.surface === surface &&
            source === origin(owner.source()) &&
            same(scope, parseExpenseScope(owner.scope(q.trip_id))),
        );
      };
      let c: ExpensePlanningContext;
      try {
        fence();
        c = await reader(q);
      } finally {
        fence();
      }
      const w = parseExpensePlanningWriteContext({
        format: "family.expense-planning-write-context.v1",
        context: c,
        admission: { commands: true, native_controls: false },
      });
      check(same(w.context.money.scope, scope));
      fence();
      return w;
    },
    async save(value: ExpensePlanningOriginal) {
      const p = parseExpensePlanningOriginal(value),
        { fence } = capture(p, false);
      let raw: unknown;
      try {
        fence();
        raw = await port.save(structuredClone(p.command));
      } finally {
        fence();
      }
      const a = parseExpensePlanningAck(raw, p.command);
      fence();
      return a;
    },
    async outcome(value: ExpensePlanningOriginal, cancel = false) {
      check(typeof cancel === "boolean");
      const p = parseExpensePlanningOriginal(value),
        { current, fence } = capture(p, true);
      let raw: unknown;
      try {
        fence();
        raw = await port.outcome(structuredClone(p.command), cancel);
      } finally {
        fence();
      }
      const o = parseExpensePlanningOutcome(raw, p.command);
      check(same(o.current_scope, current));
      fence();
      return o;
    },
  };
}

import {
  expenseId,
  expenseIdentity,
  parseExpenseScope,
  type ExpenseScope,
} from "./expenseContract";
import {
  parseTripFxCopyOutcome,
  parseTripFxCopyReceipt,
  type TripFxCopyOutcome,
} from "./expenseFxCopy";

export type TripFxCopyOriginal = {
  format: "family.trip-fx-copy-intent.v1";
  source_url: string;
  command: { operation_id: string; scope: ExpenseScope; title: string };
};
export type TripFxCopyPort = {
  copy(
    command: TripFxCopyOriginal["command"],
    currentScope: ExpenseScope,
  ): Promise<unknown>;
  outcome(operation: string, currentScope: ExpenseScope): Promise<unknown>;
};
export type TripFxCopyOwner = {
  source(): string;
  scope(trip: string): ExpenseScope;
  assertCurrent(): void;
  canDispatch(): boolean;
  surface: "web" | "native";
};
const fail = (): never => {
  throw Error(
    "The original trip copy or its current authorization changed. Its saved request was preserved.",
  );
};
function fields(value: unknown, names: string) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).sort().join(",") !== names.split(" ").sort().join(",")
  )
    return fail();
  return value as Record<string, unknown>;
}
function origin(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > 2048) return fail();
  const u = new URL(raw);
  if (!["http:", "https:"].includes(u.protocol) || u.origin !== raw)
    return fail();
  return raw;
}
export function parseTripFxCopyOriginal(raw: unknown): TripFxCopyOriginal {
  const p = fields(raw, "format source_url command"),
    c = fields(p.command, "operation_id scope title");
  if (p.format !== "family.trip-fx-copy-intent.v1") return fail();
  const source = origin(p.source_url),
    operation_id = expenseId(c.operation_id),
    scope = parseExpenseScope(c.scope);
  if (
    typeof c.title !== "string" ||
    !c.title.trim() ||
    c.title.trim() !== c.title ||
    c.title.length > 512
  )
    return fail();
  return Object.freeze({
    format: "family.trip-fx-copy-intent.v1",
    source_url: source,
    command: Object.freeze({
      operation_id,
      scope: Object.freeze(scope),
      title: c.title,
    }),
  });
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
const accountSame = (a: ExpenseScope, b: ExpenseScope) =>
  same({ ...a, session_id: b.session_id }, b);
export function checkedTripFxCopyOutcome(
  raw: unknown,
  original: TripFxCopyOriginal,
  currentScope?: ExpenseScope,
): TripFxCopyOutcome {
  const p = parseTripFxCopyOriginal(original),
    outcome = parseTripFxCopyOutcome(raw);
  if (
    outcome.operation_id !== p.command.operation_id ||
    outcome.source_trip_id !== p.command.scope.trip_id ||
    !accountSame(p.command.scope, outcome.scope) ||
    (currentScope && !same(outcome.scope, parseExpenseScope(currentScope)))
  )
    return fail();
  return outcome;
}
export function sameTripFxCopyOutcome(
  a: TripFxCopyOutcome,
  b: TripFxCopyOutcome,
) {
  return same(
    { ...a, scope: { ...a.scope, session_id: b.scope.session_id } },
    b,
  );
}
/** Explicit calls only. Retry reuses the exact operation and payload; it is never triggered by an absent/denied outcome.
 * The separately qualified transport and SQL must enforce current private-session, proposer and feature authority.
 * SQL's actor/operation transaction lock and immutable receipt make this retry different from a new copy.
 */
export function createTripFxCopyClient(
  port: TripFxCopyPort,
  owner: TripFxCopyOwner,
) {
  async function execute(raw: unknown, action: "submit" | "retry" | "inspect") {
    const p = parseTripFxCopyOriginal(raw);
    owner.assertCurrent();
    const source = origin(owner.source()),
      surface = owner.surface,
      opening = Object.freeze(
        parseExpenseScope(owner.scope(p.command.scope.trip_id)),
      ),
      write = action !== "inspect";
    const check = () => {
      owner.assertCurrent();
      const current = parseExpenseScope(owner.scope(p.command.scope.trip_id));
      if (
        source !== p.source_url ||
        owner.source() !== source ||
        owner.surface !== surface ||
        !same(current, opening) ||
        !accountSame(p.command.scope, opening) ||
        (action === "submit" && !same(p.command.scope, opening)) ||
        (write && (surface !== "web" || !owner.canDispatch()))
      )
        return fail();
    };
    check();
    const perform = async <T>(work: () => Promise<T>): Promise<T> => {
      check();
      try {
        return await work();
      } finally {
        check();
      }
    };
    const receipt = write
      ? parseTripFxCopyReceipt(
          await perform(() => port.copy(p.command, opening)),
        )
      : null;
    check();
    const result = checkedTripFxCopyOutcome(
      await perform(() => port.outcome(p.command.operation_id, opening)),
      p,
      opening,
    );
    check();
    if (receipt && !same(receipt, result.receipt)) return fail();
    return result;
  }
  return {
    submit: (p: unknown) => execute(p, "submit"),
    retry: (p: unknown) => execute(p, "retry"),
    inspect: (p: unknown) => execute(p, "inspect"),
  };
}

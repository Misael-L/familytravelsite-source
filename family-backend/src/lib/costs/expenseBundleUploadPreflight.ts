import {
  expenseId,
  expenseIdentity,
  parseExpenseContext,
  parseExpenseScope,
  type ExpenseContext,
  type ExpenseScope,
} from "./expenseContract";
import type { ExpenseClientOwner } from "./expenseCommandClient";
export type ExpenseBundleUploadQuery = {
  trip_id: string;
  expense_id: string;
  currency_code: string;
  reservation_id: string | null;
  publication: "direct" | "propose";
};
export type ExpenseBundleUploadPreflight = {
  format: "family.expense-bundle-upload-preflight.v1";
  scope: ExpenseScope;
  expense_id: string;
  publication: "direct" | "propose";
  targets: ExpenseContext["targets"];
  observation: ExpenseContext["observation"];
  authority: { costs: boolean; files_metadata: boolean; upload: boolean };
  admission: { uploads: boolean; commands: boolean; native_controls: boolean };
};
function requireValue(value: unknown): asserts value {
  if (!value)
    throw Error("Expense receipt upload preflight is invalid or changed");
}
function fields(value: unknown, names: string) {
  requireValue(value && typeof value === "object" && !Array.isArray(value));
  const r = value as Record<string, unknown>;
  requireValue(
    Object.keys(r).sort().join(",") === names.split(" ").sort().join(","),
  );
  return r;
}
function frozen<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}
export function parseExpenseBundleUploadQuery(
  value: unknown,
): ExpenseBundleUploadQuery {
  const q = fields(
    value,
    "trip_id expense_id currency_code reservation_id publication",
  );
  expenseId(q.trip_id);
  expenseId(q.expense_id);
  requireValue(
    typeof q.currency_code === "string" && /^[A-Z]{3}$/.test(q.currency_code),
  );
  if (q.reservation_id !== null) expenseId(q.reservation_id);
  requireValue(["direct", "propose"].includes(q.publication as string));
  return frozen(structuredClone(q) as ExpenseBundleUploadQuery);
}
export function parseExpenseBundleUploadPreflight(
  value: unknown,
): ExpenseBundleUploadPreflight {
  const p = fields(
    value,
    "format scope expense_id publication targets observation authority admission",
  );
  requireValue(p.format === "family.expense-bundle-upload-preflight.v1");
  const targets = fields(p.targets, "currency_code reservation_id");
  const scope = parseExpenseScope(p.scope),
    query = parseExpenseBundleUploadQuery({
      trip_id: scope.trip_id,
      expense_id: p.expense_id,
      ...targets,
      publication: p.publication,
    });
  // Reuse exact money/target observation validation only; no legacy authority or
  // command dialect is returned, and this read contains no receipt-file proof.
  const core = parseExpenseContext({
    format: "family.expense-command-context.v1",
    scope,
    expense_id: query.expense_id,
    targets,
    observation: p.observation,
    state: null,
    authority: { direct: false, propose: false },
    admission: { dispatch: false, native_controls: false },
  });
  requireValue(core.observation.expense_revision === null);
  const authority = fields(p.authority, "costs files_metadata upload"),
    admission = fields(p.admission, "uploads commands native_controls");
  for (const v of [...Object.values(authority), ...Object.values(admission)])
    requireValue(typeof v === "boolean");
  return frozen({
    format: "family.expense-bundle-upload-preflight.v1",
    scope: core.scope,
    expense_id: core.expense_id,
    publication: query.publication,
    targets: core.targets,
    observation: core.observation,
    authority: structuredClone(
      authority,
    ) as ExpenseBundleUploadPreflight["authority"],
    admission: structuredClone(
      admission,
    ) as ExpenseBundleUploadPreflight["admission"],
  });
}
function source(raw: string) {
  requireValue(typeof raw === "string" && raw.length <= 2048);
  const u = new URL(raw);
  requireValue(
    ["http:", "https:"].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      u.pathname === "/",
  );
  return u.origin;
}
/** Read current admission before retaining/sending upload bytes. No queue, upload,
 * command preparation, permission token, cleanup, retry or cache fallback. */
export function createExpenseBundleUploadPreflightClient(
  port: (query: ExpenseBundleUploadQuery) => Promise<unknown>,
  owner: ExpenseClientOwner,
) {
  const surface = owner.surface;
  requireValue(["web", "native"].includes(surface));
  const read = async (query: ExpenseBundleUploadQuery) => {
    const q = parseExpenseBundleUploadQuery(query);
    owner.assertCurrent();
    const origin = source(owner.source()),
      scope = parseExpenseScope(owner.scope(q.trip_id));
    requireValue(scope.trip_id === q.trip_id && owner.surface === surface);
    const check = () => {
      owner.assertCurrent();
      requireValue(
        owner.surface === surface &&
          source(owner.source()) === origin &&
          expenseIdentity(parseExpenseScope(owner.scope(q.trip_id))) ===
            expenseIdentity(scope),
      );
    };
    let raw: unknown;
    try {
      raw = await port(q);
    } finally {
      check();
    }
    const p = parseExpenseBundleUploadPreflight(raw);
    requireValue(
      expenseIdentity(p.scope) === expenseIdentity(scope) &&
        p.expense_id === q.expense_id &&
        p.publication === q.publication &&
        p.targets.currency_code === q.currency_code &&
        p.targets.reservation_id === q.reservation_id,
    );
    check();
    return p;
  };
  return {
    read,
    async require(query: ExpenseBundleUploadQuery) {
      const q = parseExpenseBundleUploadQuery(query),
        origin = source(owner.source()),
        scope = parseExpenseScope(owner.scope(q.trip_id));
      const p = await read(q);
      owner.assertCurrent();
      requireValue(
        owner.surface === surface &&
          source(owner.source()) === origin &&
          expenseIdentity(parseExpenseScope(owner.scope(q.trip_id))) ===
            expenseIdentity(scope) &&
          expenseIdentity(p.scope) === expenseIdentity(scope),
      );
      requireValue(Object.values(p.authority).every((v) => v === true));
      if (
        !p.admission.uploads ||
        !p.admission.commands ||
        (surface === "native" && !p.admission.native_controls)
      )
        throw Error("Expense receipt uploads are not admitted for this source");
      owner.assertCurrent();
      return p;
    },
  };
}

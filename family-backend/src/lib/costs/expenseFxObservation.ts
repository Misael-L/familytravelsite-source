import { currencyUnit, recordedRate } from "./exactMoney";
import {
  expenseId,
  expenseIdentity,
  parseExactExpenseDesired,
  parseExpenseContext,
  parseExpenseBusinessContext,
  type ExpenseBusinessContext,
  parseExpenseScope,
  type ExactExpenseDesired,
  type ExpenseContext,
} from "./expenseContract";
import { parseExpenseFxFact, type ExpenseFxFact } from "./expenseFxFact";
import { sameExpenseFxRate } from "./expenseFxSnapshot";
import type { ExpenseClientOwner } from "./expenseCommandClient";
import type { ExpenseReceiptAssociation } from "./expenseReceiptSnapshot";
type Currency = { currency_code: string; minor_unit: number };
export type ExpenseFxSelection = {
  format: "family.expense-fx-selection.v1";
} & (
  | { mode: "preserve" }
  | {
      mode: "replace";
      source: Currency;
      target: Currency;
      rate: string;
      provenance:
        | { kind: "identity" }
        | { kind: "manual"; effective_at: string | null }
        | { kind: "provider"; quote_id: string };
    }
);
export type ExpenseFxQuote = {
  quote_id: string;
  source: Currency;
  target: Currency;
  rate: string;
  provider_key: string;
  provider_reference: string | null;
  quoted_at: string;
  observed_at: string;
  payload_sha256: string;
};
export type ExpenseFxContext = {
  format: "family.expense-fx-context.v1";
  money: ExpenseContext;
  desired: ExactExpenseDesired;
  selection: ExpenseFxSelection;
  fx_state: ExpenseFxFact | null;
  receipts: ExpenseReceiptAssociation[];
  receipt_files: { file_id: string; state_sha256: string }[];
  fx_targets: {
    source_catalog: Currency;
    trip_target: Currency | null;
    provider_quote: ExpenseFxQuote | null;
  };
  observation: {
    fx_sha256: string;
    receipts_sha256: string;
    targets_sha256: string;
  };
  admission: { commands: false; native_controls: false };
};
function requireValue(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid observed expense FX input");
}
function fields(value: unknown, keys: string): Record<string, unknown> {
  requireValue(value && typeof value === "object" && !Array.isArray(value));
  const r = value as Record<string, unknown>;
  requireValue(
    Object.keys(r).sort().join(",") === keys.split(" ").sort().join(","),
  );
  return r;
}
function currency(value: unknown): Currency {
  const r = fields(value, "currency_code minor_unit");
  requireValue(
    typeof r.currency_code === "string" && /^[A-Z]{3}$/.test(r.currency_code),
  );
  currencyUnit(r.minor_unit);
  return r as Currency;
}
function stamp(value: unknown) {
  requireValue(
    typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value) &&
      +value.slice(0, 4) > 0,
  );
  requireValue(
    Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 19) === value.slice(0, 19),
  );
}
function digest(value: unknown) {
  requireValue(typeof value === "string" && /^[a-f0-9]{64}$/.test(value));
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
const same = (a: unknown, b: unknown) =>
  expenseIdentity(a) === expenseIdentity(b);
export function parseExpenseFxSelection(value: unknown): ExpenseFxSelection {
  requireValue(value && typeof value === "object");
  const r = value as Record<string, unknown>;
  requireValue(
    r.format === "family.expense-fx-selection.v1" &&
      new TextEncoder().encode(JSON.stringify(r)).length <= 8192,
  );
  if (r.mode === "preserve") fields(r, "format mode");
  else {
    fields(r, "format mode source target rate provenance");
    requireValue(r.mode === "replace");
    const source = currency(r.source),
      target = currency(r.target);
    recordedRate(r.rate);
    const p = r.provenance as Record<string, unknown>;
    requireValue(p && typeof p === "object" && !Array.isArray(p));
    if (p.kind === "identity") {
      fields(p, "kind");
      requireValue(
        same(source, target) && sameExpenseFxRate(r.rate as string, "1"),
      );
    } else if (p.kind === "manual") {
      fields(p, "kind effective_at");
      requireValue(source.currency_code !== target.currency_code);
      if (p.effective_at !== null) stamp(p.effective_at);
    } else if (p.kind === "provider") {
      fields(p, "kind quote_id");
      expenseId(p.quote_id);
      requireValue(source.currency_code !== target.currency_code);
    } else requireValue(false);
  }
  return freeze(structuredClone(r) as ExpenseFxSelection);
}
function quote(value: unknown): ExpenseFxQuote {
  const r = fields(
    value,
    "quote_id source target rate provider_key provider_reference quoted_at observed_at payload_sha256",
  );
  expenseId(r.quote_id);
  const source = currency(r.source),
    target = currency(r.target);
  requireValue(source.currency_code !== target.currency_code);
  recordedRate(r.rate);
  stamp(r.quoted_at);
  stamp(r.observed_at);
  digest(r.payload_sha256);
  requireValue(
    typeof r.provider_key === "string" &&
      r.provider_key.length > 0 &&
      r.provider_key.length <= 128 &&
      r.provider_key.trim() === r.provider_key,
  );
  requireValue(
    r.provider_reference === null ||
      (typeof r.provider_reference === "string" &&
        r.provider_reference.length > 0 &&
        r.provider_reference.length <= 512),
  );
  return r as ExpenseFxQuote;
}
export type ExpenseFxBusinessContext = Omit<ExpenseFxContext, "money"> & {
  money: ExpenseBusinessContext;
};
export function parseExpenseFxBusinessContext(
  value: unknown,
  trip: string,
): ExpenseFxBusinessContext {
  const r = fields(
    value,
    "format money desired selection fx_state receipts receipt_files fx_targets observation admission",
  );
  requireValue(
    r.format === "family.expense-fx-context.v1" &&
      new TextEncoder().encode(JSON.stringify(r)).length <= 262144,
  );
  const money = parseExpenseBusinessContext(r.money, trip),
    desired = parseExactExpenseDesired(
      r.desired,
      money.observation.currency_minor_unit,
    ),
    selection = parseExpenseFxSelection(r.selection);
  requireValue(
    desired.currency_code === money.targets.currency_code &&
      desired.reservation_id === money.targets.reservation_id,
  );
  const state = r.fx_state === null ? null : parseExpenseFxFact(r.fx_state);
  requireValue((state === null) === (money.state === null));
  if (state)
    requireValue(
      state.trip_id === trip &&
        money.state !== null &&
        state.expense_id === money.expense_id &&
        state.source.currency_code === money.state.currency_code &&
        state.source.minor_unit === money.state.currency_minor_unit &&
        state.rate !== null &&
        sameExpenseFxRate(state.rate, money.state.exchange_rate),
    );
  const targets = fields(
      r.fx_targets,
      "source_catalog trip_target provider_quote",
    ),
    source = currency(targets.source_catalog);
  requireValue(
    source.currency_code === desired.currency_code &&
      source.minor_unit === money.observation.currency_minor_unit,
  );
  if (targets.trip_target !== null) currency(targets.trip_target);
  const provider =
    targets.provider_quote === null ? null : quote(targets.provider_quote);
  if (selection.mode === "preserve") {
    requireValue(
      state !== null &&
        same(source, state.source) &&
        state.rate !== null &&
        sameExpenseFxRate(desired.exchange_rate, state.rate) &&
        targets.provider_quote === null,
    );
  } else {
    requireValue(
      same(selection.source, source) &&
        same(selection.target, targets.trip_target) &&
        sameExpenseFxRate(desired.exchange_rate, selection.rate),
    );
    if (selection.provenance.kind === "provider") {
      const q = provider;
      requireValue(
        q &&
          q.quote_id === selection.provenance.quote_id &&
          same(q.source, selection.source) &&
          same(q.target, selection.target) &&
          sameExpenseFxRate(q.rate, selection.rate),
      );
    } else requireValue(targets.provider_quote === null);
  }
  requireValue(
    Array.isArray(r.receipts) &&
      r.receipts.length <= 128 &&
      Array.isArray(r.receipt_files) &&
      r.receipt_files.length <= 128,
  );
  let previous = "";
  for (const raw of r.receipts) {
    const x = fields(raw, "expense_id file_id attached_at");
    expenseId(x.expense_id);
    const file = expenseId(x.file_id);
    stamp(x.attached_at);
    requireValue(
      x.expense_id === money.expense_id &&
        money.state !== null &&
        file > previous,
    );
    previous = file;
  }
  previous = "";
  for (const raw of r.receipt_files) {
    const x = fields(raw, "file_id state_sha256");
    const file = expenseId(x.file_id);
    digest(x.state_sha256);
    requireValue(file > previous && file !== money.expense_id);
    previous = file;
  }
  const observation = fields(
    r.observation,
    "fx_sha256 receipts_sha256 targets_sha256",
  );
  Object.values(observation).forEach(digest);
  requireValue(
    same(fields(r.admission, "commands native_controls"), {
      commands: false,
      native_controls: false,
    }),
  );
  return freeze(structuredClone(r) as ExpenseFxBusinessContext);
}
export function parseExpenseFxContext(value: unknown): ExpenseFxContext {
  const r = fields(
    value,
    "format money desired selection fx_state receipts receipt_files fx_targets observation admission",
  );
  requireValue(new TextEncoder().encode(JSON.stringify(r)).length <= 262144);
  const money = parseExpenseContext(r.money),
    { scope: _scope, ...business } = money;
  parseExpenseFxBusinessContext({ ...r, money: business }, money.scope.trip_id);
  return freeze(structuredClone(r) as ExpenseFxContext);
}
export type ExpenseFxDraft = {
  format: "family.expense-fx-draft.v1";
  source_url: string;
  operation_id: string;
  publication: "direct" | "propose";
  context: ExpenseFxContext;
};
function origin(value: unknown): string {
  requireValue(typeof value === "string" && value.length <= 2048);
  const u = new URL(value);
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
/** A retained preparation, not a dispatchable command or a claim of save authority. */
export function parseExpenseFxDraft(value: unknown): ExpenseFxDraft {
  const r = fields(value, "format source_url operation_id publication context");
  requireValue(r.format === "family.expense-fx-draft.v1");
  origin(r.source_url);
  expenseId(r.operation_id);
  requireValue(
    typeof r.publication === "string" &&
      ["direct", "propose"].includes(r.publication),
  );
  const context = parseExpenseFxContext(r.context);
  requireValue(
    context.money.authority[r.publication === "direct" ? "direct" : "propose"],
  );
  requireValue(
    r.operation_id !== context.money.expense_id &&
      context.receipt_files.every((x) => x.file_id !== r.operation_id),
  );
  return freeze(structuredClone(r) as ExpenseFxDraft);
}
export function assertExpenseFxDraftCurrent(
  draft: ExpenseFxDraft,
  current: ExpenseFxContext,
): void {
  const d = parseExpenseFxDraft(draft),
    c = parseExpenseFxContext(current);
  requireValue(same(d.context, c));
}
export function createExpenseFxContextReader(
  port: (query: {
    trip_id: string;
    expense_id: string;
    desired: ExactExpenseDesired;
    selection: ExpenseFxSelection;
    file_ids: string[];
  }) => Promise<unknown>,
  owner: ExpenseClientOwner,
) {
  return async (query: {
    trip_id: string;
    expense_id: string;
    desired: ExactExpenseDesired;
    selection: ExpenseFxSelection;
    file_ids: string[];
  }): Promise<ExpenseFxContext> => {
    fields(query, "trip_id expense_id desired selection file_ids");
    expenseId(query.trip_id);
    expenseId(query.expense_id);
    parseExpenseFxSelection(query.selection);
    requireValue(Array.isArray(query.file_ids) && query.file_ids.length <= 128);
    let previous = "";
    for (const id of query.file_ids) {
      expenseId(id);
      requireValue(id > previous && id !== query.expense_id);
      previous = id;
    }
    if (query.selection.mode === "replace") {
      parseExactExpenseDesired(
        query.desired,
        query.selection.source.minor_unit,
      );
      requireValue(
        query.desired.currency_code === query.selection.source.currency_code,
      );
    } else {
      // The source precision is not yet known for a preservation read. Validate
      // the complete contract against a possible qualified unit before I/O;
      // the actual observed unit is checked again on the response.
      let valid = false;
      for (let unit = 0; unit <= 4; unit++) {
        try {
          parseExactExpenseDesired(query.desired, unit);
          valid = true;
          break;
        } catch {
          /* try the next supported precision */
        }
      }
      requireValue(valid);
    }
    owner.assertCurrent();
    const scope = parseExpenseScope(owner.scope(query.trip_id)),
      source = origin(owner.source()),
      surface = owner.surface;
    requireValue(
      ["web", "native"].includes(surface) && scope.trip_id === query.trip_id,
    );
    const input = structuredClone(query);
    const fence = () => {
      owner.assertCurrent();
      requireValue(
        owner.surface === surface &&
          source === origin(owner.source()) &&
          same(scope, owner.scope(input.trip_id)),
      );
    };
    let raw: unknown;
    try {
      fence();
      raw = await port(input);
    } finally {
      fence();
    }
    const result = parseExpenseFxContext(raw);
    requireValue(
      same(result.money.scope, scope) &&
        result.money.expense_id === input.expense_id &&
        same(result.desired, input.desired) &&
        same(result.selection, input.selection) &&
        same(
          result.receipt_files.map((x) => x.file_id),
          input.file_ids,
        ),
    );
    fence();
    return result;
  };
}

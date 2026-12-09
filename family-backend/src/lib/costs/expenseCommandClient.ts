import {
  expenseId,
  expenseIdentity,
  parseExpenseCommand,
  parseExpenseContext,
  parseExpenseOutcome,
  parseExpenseReceipt,
  parseExpenseScope,
  type ExactExpenseDesired,
  type ExpenseCommand,
  type ExpenseContext,
  type ExpenseOutcome,
  type ExpenseReceipt,
  type ExpenseScope,
} from './expenseContract';

export type ExpenseOriginal = {
  format: 'family.expense-intent.v1';
  source_url: string;
  command: ExpenseCommand;
};
export type ExpenseContextQuery = {
  trip_id: string;
  expense_id: string;
  currency_code: string;
  reservation_id: string | null;
};
export type ExpenseCommandPort = {
  /** These calls must be provided by a separately qualified authenticated transport. No default raw-table/RPC fallback. */
  context(query: ExpenseContextQuery): Promise<unknown>;
  save(command: ExpenseCommand): Promise<unknown>;
  outcome(command: ExpenseCommand, cancel: boolean): Promise<unknown>;
};
export type ExpenseClientOwner = {
  source(): string;
  scope(trip: string): ExpenseScope;
  assertCurrent(): void;
  surface: 'web' | 'native';
};
export class ExpenseOriginalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExpenseOriginalError';
  }
}
const refuse = (message: string): never => {
  throw new ExpenseOriginalError(message);
};
function origin(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048) refuse('Expense server origin required');
  const u = new URL(value as string);
  if (
    !['http:', 'https:'].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== '/'
  )
    refuse('Expense server origin required');
  return u.origin;
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
export function parseExpenseOriginal(value: unknown): ExpenseOriginal {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    refuse('Complete expense original required');
  const p = value as Record<string, unknown>;
  if (
    Object.keys(p).length !== 3 ||
    !['format', 'source_url', 'command'].every((k) => Object.prototype.hasOwnProperty.call(p, k)) ||
    p.format !== 'family.expense-intent.v1'
  )
    refuse('Complete expense original required');
  origin(p.source_url);
  const command = parseExpenseCommand(p.command);
  return freeze({ format: 'family.expense-intent.v1' as const, source_url: p.source_url as string, command });
}
function sameScope(a: ExpenseScope, b: ExpenseScope, successor = false): boolean {
  return expenseIdentity(successor ? { ...a, session_id: b.session_id } : a) === expenseIdentity(b);
}
function bindReceipt(receipt: ExpenseReceipt, command: ExpenseCommand) {
  if (
    receipt.operation_id !== command.operation_id ||
    receipt.expense_id !== command.expense_id ||
    receipt.trip_id !== command.scope.trip_id ||
    receipt.action !== command.action ||
    receipt.trip_revision_before !== command.observation.trip_revision ||
    receipt.expense_revision_before !== command.observation.expense_revision ||
    (command.publication === 'direct') !== (receipt.proposal_id === null)
  )
    refuse('Expense receipt belongs to a different original');
}
/** A captured original is never rebuilt from a later context or automatically retried. No cache/queue ownership is implied. */
export function createExpenseCommandClient(port: ExpenseCommandPort, owner: ExpenseClientOwner) {
  const surface = owner.surface;
  if (!['web', 'native'].includes(surface)) refuse('Explicit expense surface required');
  const guarded = async (request: () => Promise<unknown>, fence: () => void) => {
    try {
      return await request();
    } finally {
      fence();
    }
  };
  const capture = (trip: string, original?: ExpenseOriginal, successor = false) => {
    owner.assertCurrent();
    if (owner.surface !== surface) refuse('Expense surface changed');
    const source = origin(owner.source()),
      scope = parseExpenseScope(owner.scope(trip));
    if (
      scope.trip_id !== trip ||
      (original &&
        (origin(original.source_url) !== source || !sameScope(original.command.scope, scope, successor)))
    )
      refuse('Expense account, server, Trip or original sign-in changed');
    return () => {
      owner.assertCurrent();
      if (
        owner.surface !== surface ||
        origin(owner.source()) !== source ||
        !sameScope(scope, parseExpenseScope(owner.scope(trip)))
      )
        refuse('Expense account, server, Trip or sign-in changed while awaiting its result');
    };
  };
  return {
    async context(query: ExpenseContextQuery): Promise<ExpenseContext> {
      if (
        !query ||
        Object.keys(query).length !== 4 ||
        !['trip_id', 'expense_id', 'currency_code', 'reservation_id'].every((k) =>
          Object.prototype.hasOwnProperty.call(query, k)
        ) ||
        typeof query.currency_code !== 'string' ||
        !/^[A-Z]{3}$/.test(query.currency_code)
      )
        refuse('Complete expense context query required');
      expenseId(query.trip_id);
      expenseId(query.expense_id);
      if (query.reservation_id !== null) expenseId(query.reservation_id);
      const input = freeze(structuredClone(query)),
        fence = capture(input.trip_id);
      const value = await guarded(() => port.context(input), fence);
      fence();
      const result = parseExpenseContext(value);
      if (
        !sameScope(result.scope, parseExpenseScope(owner.scope(input.trip_id))) ||
        result.expense_id !== input.expense_id ||
        result.targets.currency_code !== input.currency_code ||
        result.targets.reservation_id !== input.reservation_id
      )
        refuse('Expense context belongs to a different request');
      fence();
      return freeze(result);
    },
    prepare(
      context: ExpenseContext,
      args: {
        operation_id: string;
        action: ExpenseCommand['action'];
        publication: ExpenseCommand['publication'];
        desired: ExactExpenseDesired | null;
      }
    ): ExpenseOriginal {
      const c = parseExpenseContext(context),
        fence = capture(c.scope.trip_id);
      if (!sameScope(c.scope, parseExpenseScope(owner.scope(c.scope.trip_id))))
        refuse('Expense context belongs to an earlier sign-in');
      const command = parseExpenseCommand({
        format: 'family.expense-command.v1',
        operation_id: args.operation_id,
        expense_id: c.expense_id,
        scope: c.scope,
        action: args.action,
        publication: args.publication,
        desired: args.desired,
        targets: c.targets,
        observation: c.observation,
      });
      fence();
      return parseExpenseOriginal({
        format: 'family.expense-intent.v1',
        source_url: origin(owner.source()),
        command,
      });
    },
    async save(original: ExpenseOriginal, context: ExpenseContext): Promise<ExpenseReceipt> {
      const p = parseExpenseOriginal(original),
        c = parseExpenseContext(context),
        command = p.command,
        fence = capture(command.scope.trip_id, p);
      if (
        c.expense_id !== command.expense_id ||
        !sameScope(c.scope, command.scope) ||
        expenseIdentity(c.observation) !== expenseIdentity(command.observation) ||
        expenseIdentity(c.targets) !== expenseIdentity(command.targets)
      )
        refuse('A later expense context cannot replace an original observation');
      if (!c.admission.dispatch || (surface === 'native' && !c.admission.native_controls))
        refuse('Expense command admission is not qualified');
      if (!c.authority[command.publication === 'direct' ? 'direct' : 'propose'])
        refuse('Expense publication authority is unavailable');
      fence();
      const value = await guarded(() => port.save(freeze(structuredClone(command))), fence);
      fence();
      const receipt = parseExpenseReceipt(value);
      bindReceipt(receipt, command);
      if (receipt.status !== (command.publication === 'direct' ? 'committed' : 'proposed'))
        refuse('Expense submission has no matching acceptance');
      return receipt;
    },
    async outcome(original: ExpenseOriginal, cancel = false): Promise<ExpenseOutcome> {
      if (typeof cancel !== 'boolean') refuse('Explicit expense cancellation choice required');
      const p = parseExpenseOriginal(original),
        command = p.command,
        fence = capture(command.scope.trip_id, p, true);
      const value = await guarded(() => port.outcome(freeze(structuredClone(command)), cancel), fence);
      fence();
      const result = parseExpenseOutcome(value);
      if (
        result.operation_id !== command.operation_id ||
        result.expense_id !== command.expense_id ||
        !sameScope(result.current_scope, parseExpenseScope(owner.scope(command.scope.trip_id)))
      )
        refuse('Expense outcome belongs to a different original');
      if (result.acknowledgement) bindReceipt(result.acknowledgement, command);
      // A successor can inspect or cancel; this method never dispatches save even when the outcome is unknown.
      return result;
    },
  };
}

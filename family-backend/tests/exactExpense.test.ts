import { describe, expect, it, vi } from 'vitest';
import { boundedMinor, decimalToMinor, minorToDecimal, recordedRate } from '../src/lib/costs/exactMoney';
import {
  parseExactExpenseDesired,
  parseExactExpenseState,
  parseExpenseCommand,
  parseExpenseContext,
  parseExpenseOutcome,
  parseExpenseReceipt,
  type ExactExpenseDesired,
  type ExpenseCommand,
  type ExpenseContext,
  type ExpenseReceipt,
  type ExpenseScope,
} from '../src/lib/costs/expenseContract';
import {
  createExpenseCommandClient,
  parseExpenseOriginal,
  type ExpenseCommandPort,
} from '../src/lib/costs/expenseCommandClient';

const id = (n: number) => 'fc256000-0000-4000-8000-' + n.toString(16).padStart(12, '0');
const scope: ExpenseScope = {
  version: 1,
  layer: 'published',
  trip_id: id(1),
  family_id: id(2),
  user_id: id(3),
  person_id: id(4),
  session_id: id(5),
};
const desired: ExactExpenseDesired = {
  format: 'family.expense-aggregate.v1',
  name: 'Exact meal',
  category: 'food',
  currency_code: 'USD',
  total: '90071992547409.93',
  expense_date: null,
  note: null,
  reservation_id: null,
  exchange_rate: '1',
  split_mode: 'equal',
  shares: [{ person_id: id(4), amount: null }],
  payers: [{ person_id: id(4), amount: '90071992547409.93' }],
  items: [],
};
const context: ExpenseContext = {
  format: 'family.expense-command-context.v1',
  scope,
  expense_id: id(6),
  state: null,
  targets: { currency_code: 'USD', reservation_id: null },
  observation: {
    trip_revision: 1,
    expense_revision: null,
    expense_sha256: 'a'.repeat(64),
    targets_sha256: 'b'.repeat(64),
    pending_sha256: 'c'.repeat(64),
    currency_minor_unit: 2,
  },
  authority: { direct: true, propose: true },
  admission: { dispatch: false, native_controls: false },
};
const command: ExpenseCommand = {
  format: 'family.expense-command.v1',
  operation_id: id(7),
  expense_id: id(6),
  scope,
  action: 'create',
  publication: 'direct',
  desired,
  observation: context.observation,
  targets: context.targets,
};
const receipt: ExpenseReceipt = {
  format: 'family.expense-receipt.v1',
  operation_id: id(7),
  expense_id: id(6),
  trip_id: id(1),
  action: 'create',
  status: 'committed',
  changed: true,
  trip_revision_before: 1,
  trip_revision_after: 1,
  expense_revision_before: null,
  expense_revision_after: '3',
  expense_sha256_after: 'd'.repeat(64),
  proposal_id: null,
  read_current_required: true,
};
function fixture() {
  const state = {
    scope: structuredClone(scope),
    source: 'https://fixture.invalid',
    surface: 'web' as 'web' | 'native',
    active: true,
  };
  const port: ExpenseCommandPort = {
    context: vi.fn(async () => structuredClone(context)),
    save: vi.fn(async () => structuredClone(receipt)),
    outcome: vi.fn(async () => ({
      format: 'family.expense-outcome.v1',
      current_scope: structuredClone(state.scope),
      operation_id: id(7),
      expense_id: id(6),
      status: 'committed',
      acknowledgement: structuredClone(receipt),
    })),
  };
  const owner = {
    source: () => state.source,
    scope: () => state.scope,
    assertCurrent: () => {
      if (!state.active) throw Error('Disposed');
    },
    get surface() {
      return state.surface;
    },
  };
  const client = createExpenseCommandClient(port, owner);
  const open = { ...context, admission: { dispatch: true, native_controls: true } };
  const original = client.prepare(open, {
    operation_id: id(7),
    action: 'create',
    publication: 'direct',
    desired,
  });
  return { state, port, client, original, open };
}
describe('exact money wire values', () => {
  it.each([
    [0, '123', '123'],
    [2, '90071992547409.93', '9007199254740993'],
    [3, '-1.234', '-1234'],
    [4, '0.0001', '1'],
    [2, '1.2300', '123'],
    [2, '-92233720368547758.08', '-9223372036854775808'],
  ])('preserves %i-place decimal %s', (unit, amount, minor) => {
    expect(decimalToMinor(amount, unit).toString()).toBe(minor);
    expect(decimalToMinor(minorToDecimal(minor, unit), unit).toString()).toBe(minor);
  });
  it.each([
    1.23,
    null,
    '',
    '01',
    '+1',
    '1e2',
    ' 1',
    '1.',
    'NaN',
    'Infinity',
    '0.001',
    '92233720368547758.08',
    '-92233720368547758.09',
  ])('rejects lossy or invalid decimal %j', (value) => expect(() => decimalToMinor(value, 2)).toThrow());
  it.each(['-0', '00', '9007199254740993.0', '9223372036854775808', '-9223372036854775809', 1])(
    'rejects noncanonical minor %j',
    (value) => expect(() => boundedMinor(value)).toThrow()
  );
  it('keeps exact historical units and refuses unsupported precision', () => {
    expect(minorToDecimal('1234', 3)).toBe('1.234');
    expect(() => decimalToMinor('1', 5)).toThrow();
    expect(() => decimalToMinor('1', '2')).toThrow();
  });
  it.each(['0', '-1', '10000000000', '1e-2', '0.123456789', 1])('rejects an unqualified rate %j', (value) =>
    expect(() => recordedRate(value)).toThrow()
  );
});
describe('strict expense originals and state', () => {
  it('keeps large money as text and clones without normalizing the original', () => {
    const value = parseExpenseCommand({ ...command, desired: { ...desired, name: '  Exact meal  ' } });
    expect(value.desired.total).toBe('90071992547409.93');
    expect(value.desired.name).toBe('  Exact meal  ');
    expect(value).not.toBe(command);
  });
  it.each([
    { ...command, ignored: true },
    { ...command, desired: { ...desired, total: 1 } },
    { ...command, observation: { ...context.observation, expense_revision: 1 } },
    { ...command, observation: { ...context.observation, expense_revision: '1' } },
    { ...command, targets: { currency_code: 'EUR', reservation_id: null } },
    { ...command, desired: { ...desired, expense_date: '2026-02-29' } },
    {
      ...command,
      desired: { ...desired, split_mode: 'custom', shares: [{ person_id: id(4), amount: '0.01' }] },
    },
    { ...command, desired: { ...desired, payers: [{ person_id: id(4), amount: '0.01' }] } },
    { ...command, desired: { ...desired, shares: [...desired.shares, ...desired.shares] } },
    {
      ...command,
      desired: { ...desired, items: [{ id: id(8), name: 'Hidden item', amount: '1', person_ids: [id(4)] }] },
    },
  ])('rejects a malformed original before transport (%#)', (value) =>
    expect(() => parseExpenseCommand(value)).toThrow()
  );
  it('accepts explicit unallocated, custom and signed ticket planning records', () => {
    expect(parseExactExpenseDesired({ ...desired, split_mode: 'unallocated', shares: [] }, 2).shares).toEqual(
      []
    );
    expect(
      parseExactExpenseDesired(
        { ...desired, split_mode: 'custom', shares: [{ person_id: id(4), amount: desired.total }] },
        2
      ).total
    ).toBe(desired.total);
    expect(
      parseExactExpenseDesired(
        {
          ...desired,
          total: '-0.03',
          split_mode: 'ticket',
          shares: [],
          payers: [],
          items: [{ id: id(8), name: 'Refund', amount: '-0.03', person_ids: [id(4)] }],
        },
        2
      ).total
    ).toBe('-0.03');
  });
  it('retains the independent expense revision and versioned effective allocation', () => {
    const saved = {
      id: id(6),
      trip_id: id(1),
      name: 'Meal',
      category: 'food',
      currency_code: 'USD',
      currency_minor_unit: 2,
      total_minor: '9007199254740993',
      expense_date: null,
      note: null,
      reservation_id: null,
      exchange_rate: '1.00000000',
      split_mode: 'equal',
      allocation_version: 1,
      sort_order: 0,
      created_by_person_id: id(4),
      expense_revision: '9007199254740993',
      shares: [{ person_id: id(4), amount_minor: null, effective_minor: '9007199254740993' }],
      payers: [{ person_id: id(4), amount_minor: '9007199254740993' }],
      items: [],
    };
    expect(parseExactExpenseState(saved).expense_revision).toBe('9007199254740993');
    expect(parseExactExpenseState(saved).allocation_version).toBe(1);
    expect(() => parseExactExpenseState({ ...saved, total_minor: 9007199254740992 })).toThrow();
    expect(() =>
      parseExactExpenseState({ ...saved, shares: [{ ...saved.shares[0], effective_minor: '1' }] })
    ).toThrow();
    expect(() => parseExpenseContext({ ...context, state: saved })).toThrow();
  });
  it('accepts a same-transaction receipt and refuses impossible generations or pending acceptance', () => {
    expect(parseExpenseReceipt(receipt).trip_revision_after).toBe(1);
    expect(() => parseExpenseReceipt({ ...receipt, status: 'pending' })).toThrow();
    expect(() => parseExpenseReceipt({ ...receipt, trip_revision_after: 3 })).toThrow();
    expect(() => parseExpenseReceipt({ ...receipt, expense_revision_after: null })).toThrow();
    expect(() =>
      parseExpenseOutcome({
        format: 'family.expense-outcome.v1',
        current_scope: scope,
        operation_id: id(7),
        expense_id: id(6),
        status: 'unknown',
        acknowledgement: receipt,
      })
    ).toThrow();
  });
});
describe('captured expense command client', () => {
  it('does not make a save request while the actual server admission remains closed', async () => {
    const { client, port, original } = fixture();
    await expect(client.save(original, context)).rejects.toThrow('admission');
    expect(port.save).not.toHaveBeenCalled();
  });
  it('uses the exact captured original and returns an acceptance requiring a current read', async () => {
    const { client, port, original, open } = fixture();
    expect(Object.isFrozen(original.command.desired.payers)).toBe(true);
    await expect(client.save(original, open)).resolves.toEqual(receipt);
    expect(port.save).toHaveBeenCalledExactlyOnceWith(command);
    expect(port.context).not.toHaveBeenCalled();
  });
  it('refuses a later observation and missing current authority before dispatch', async () => {
    const { client, port, original, open } = fixture();
    await expect(
      client.save(original, { ...open, observation: { ...open.observation, trip_revision: 2 } })
    ).rejects.toThrow('later');
    await expect(
      client.save(original, { ...open, authority: { direct: false, propose: true } })
    ).rejects.toThrow('authority');
    expect(port.save).not.toHaveBeenCalled();
  });
  it.each(['session_id', 'person_id', 'family_id', 'user_id', 'trip_id'] as const)(
    'refuses a changed %s before save',
    async (key) => {
      const { client, port, original, open, state } = fixture();
      state.scope[key] = id(99);
      await expect(client.save(original, open)).rejects.toThrow('changed');
      expect(port.save).not.toHaveBeenCalled();
    }
  );
  it('permits successor outcome/cancellation without resending or rewriting the original', async () => {
    const { client, port, original, open, state } = fixture();
    state.scope.session_id = id(99);
    await expect(client.outcome(original, true)).resolves.toMatchObject({
      status: 'committed',
      current_scope: { session_id: id(99) },
    });
    expect(port.outcome).toHaveBeenCalledExactlyOnceWith(command, true);
    expect(port.save).not.toHaveBeenCalled();
    await expect(client.save(original, open)).rejects.toThrow('sign-in');
  });
  it('leaves an unknown outcome unknown without auto retry, context refresh or cache mutation', async () => {
    const { client, port, original } = fixture();
    vi.mocked(port.outcome).mockResolvedValue({
      format: 'family.expense-outcome.v1',
      current_scope: scope,
      operation_id: id(7),
      expense_id: id(6),
      status: 'unknown',
      acknowledgement: null,
    });
    await expect(client.outcome(original)).resolves.toMatchObject({
      status: 'unknown',
      acknowledgement: null,
    });
    expect(port.save).not.toHaveBeenCalled();
    expect(port.context).not.toHaveBeenCalled();
  });
  it.each(['server', 'session', 'disposed', 'surface'])(
    'rejects %s changes while an authenticated request is in flight',
    async (kind) => {
      const { client, port, original, open, state } = fixture();
      vi.mocked(port.save).mockImplementation(async () => {
        if (kind === 'server') state.source = 'https://other.invalid';
        if (kind === 'session') state.scope.session_id = id(99);
        if (kind === 'disposed') state.active = false;
        if (kind === 'surface') state.surface = 'native';
        return receipt;
      });
      await expect(client.save(original, open)).rejects.toThrow();
      expect(port.save).toHaveBeenCalledTimes(1);
    }
  );
  it.each(['context', 'save', 'outcome'] as const)(
    'fences an old Family error from a failed %s request',
    async (method) => {
      const { client, port, original, open, state } = fixture();
      vi.mocked(port[method]).mockImplementation(async () => {
        state.source = 'https://other.invalid';
        throw Error('Old Family detail');
      });
      const request =
        method === 'context'
          ? client.context({ trip_id: id(1), expense_id: id(6), currency_code: 'USD', reservation_id: null })
          : method === 'save'
            ? client.save(original, open)
            : client.outcome(original);
      await expect(request).rejects.toThrow('changed while awaiting');
    }
  );
  it('keeps proposals unpublished and rejects a Direct receipt mislabeled as a proposal result', async () => {
    const { client, port, open, original } = fixture();
    const p = client.prepare(open, {
      operation_id: id(7),
      action: 'create',
      publication: 'propose',
      desired,
    });
    const ack = {
      ...receipt,
      status: 'proposed',
      changed: false,
      trip_revision_after: null,
      expense_revision_after: null,
      expense_sha256_after: null,
      proposal_id: id(88),
    };
    vi.mocked(port.save).mockResolvedValue(ack);
    await expect(client.save(p, open)).resolves.toEqual(ack);
    vi.mocked(port.save).mockResolvedValue({ ...receipt, proposal_id: id(88) });
    await expect(client.save(original, open)).rejects.toThrow('different original');
  });
  it('refuses mismatched acceptance and successor results', async () => {
    const { client, port, original, open } = fixture();
    vi.mocked(port.save).mockResolvedValue({ ...receipt, expense_id: id(90) });
    await expect(client.save(original, open)).rejects.toThrow('different original');
    vi.mocked(port.outcome).mockResolvedValue({
      format: 'family.expense-outcome.v1',
      current_scope: { ...scope, session_id: id(90) },
      operation_id: id(7),
      expense_id: id(6),
      status: 'committed',
      acknowledgement: receipt,
    });
    await expect(client.outcome(original)).rejects.toThrow('different original');
  });
  it('requires native admission independently and preserves terminal cancellation', async () => {
    const { client, port, original, open, state } = fixture();
    state.surface = 'native';
    const native = createExpenseCommandClient(port, {
      source: () => state.source,
      scope: () => state.scope,
      assertCurrent: () => {},
      surface: 'native',
    });
    await expect(
      native.save(original, { ...open, admission: { dispatch: true, native_controls: false } })
    ).rejects.toThrow('admission');
    vi.mocked(port.outcome).mockResolvedValue({
      format: 'family.expense-outcome.v1',
      current_scope: scope,
      operation_id: id(7),
      expense_id: id(6),
      status: 'cancelled',
      acknowledgement: null,
    });
    await expect(native.outcome(original, true)).resolves.toMatchObject({ status: 'cancelled' });
    expect(port.save).not.toHaveBeenCalled();
    expect(() =>
      parseExpenseOriginal({ ...original, source_url: 'https://user:secret@fixture.invalid/' })
    ).toThrow();
    await expect(client.outcome(original)).rejects.toThrow('surface');
  });
  it('checks context ownership and malformed queries before accepting any result', async () => {
    const { client, port } = fixture();
    const query = { trip_id: id(1), expense_id: id(6), currency_code: 'USD', reservation_id: null };
    await expect(client.context(query)).resolves.toEqual(context);
    vi.mocked(port.context).mockResolvedValue({ ...context, expense_id: id(99) });
    await expect(client.context(query)).rejects.toThrow('different request');
    vi.mocked(port.context).mockClear();
    await expect(client.context({ ...query, currency_code: 'usd' })).rejects.toThrow();
    expect(port.context).not.toHaveBeenCalled();
  });
});

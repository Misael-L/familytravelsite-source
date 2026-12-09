import { parsePaymentOriginal } from '@family/backend/lib/costs/paymentCommand';
import { parseSettlementBatchOriginal } from '@family/backend/lib/costs/settlementBatch';
import { parseExactPaymentState } from '@family/backend/lib/costs/settlementSnapshot';
import { expect, it, vi } from 'vitest';
import commands from '../../../../family-backend/tests/paymentCommandsSqlFixture.json';
import batches from '../../../../family-backend/tests/settlementBatchesSqlFixture.json';
import { costsReadFixture } from '../../../tests/helpers/exactCostsRead';
import { assertPaymentFormObservation, type PaymentFormInput } from './paymentFormContract';
import { paymentFieldsDesired, type PaymentFields } from './paymentFormFields';
import { createSelectedPaymentDraft } from './selectedPaymentDraft';
const source = 'http://127.0.0.1:58071';
function model() {
  const original = parsePaymentOriginal({
      format: 'family.payment-original.v1',
      source_url: source,
      command: commands.records.create_command,
    }),
    input: PaymentFormInput = {
      kind: 'payment',
      payment_id: original.command.payment_id,
      desired: original.command.desired,
    },
    check = vi.fn(),
    prepare = vi.fn(async (_input: PaymentFormInput, operation: string) =>
      parsePaymentOriginal({ ...original, command: { ...original.command, operation_id: operation } })
    ),
    submit = vi.fn(async () => ({ status: 'committed' }) as never);
  return {
    input,
    check,
    prepare,
    submit,
    draft: createSelectedPaymentDraft({ trip: original.command.scope.trip_id, check, prepare, submit }),
  };
}
it('reviews without dispatch, freezes the input and reuses both review and first-dispatch promises', async () => {
  const m = model(),
    review = m.draft.prepare(m.input);
  expect(m.draft.prepare(m.input)).toBe(review);
  await review;
  expect(m.submit).not.toHaveBeenCalled();
  expect(m.prepare).toHaveBeenCalledOnce();
  const send = m.draft.submit();
  expect(m.draft.submit()).toBe(send);
  await send;
  expect(m.submit).toHaveBeenCalledOnce();
  expect(m.draft.state()).toBe('complete');
});
it('refuses changed values after review without preparing a second operation', async () => {
  const m = model();
  await m.draft.prepare(m.input);
  if (m.input.kind !== 'payment' || !m.input.desired) throw Error('Fixture');
  await expect(m.draft.prepare({ ...m.input, desired: { ...m.input.desired, note: 'Changed' } })).rejects.toThrow();
  expect(m.prepare).toHaveBeenCalledOnce();
  expect(m.submit).not.toHaveBeenCalled();
});
it.each(['unknown', 'failure'] as const)('holds %s without another first dispatch', async (kind) => {
  const m = model();
  if (kind === 'failure') m.submit.mockRejectedValue(Error('Lost acceptance'));
  else m.submit.mockResolvedValue({ status: 'unknown' } as never);
  await m.draft.prepare(m.input);
  const result = m.draft.submit();
  if (kind === 'failure') await expect(result).rejects.toThrow('Lost acceptance');
  else await result;
  expect(m.draft.state()).toBe('held');
  expect(m.draft.submit()).toBe(result);
  expect(m.submit).toHaveBeenCalledOnce();
});
it('never dispatches before a checked review', async () => {
  const m = model();
  await expect(m.draft.submit()).rejects.toThrow();
  expect(m.submit).not.toHaveBeenCalled();
});
it.each(['review', 'submit'] as const)('refuses a retired owner before %s', async (kind) => {
  const m = model();
  if (kind === 'submit') await m.draft.prepare(m.input);
  m.check.mockImplementation(() => {
    throw Error('Retired');
  });
  await expect(kind === 'review' ? m.draft.prepare(m.input) : m.draft.submit()).rejects.toThrow('Retired');
  expect(m.submit).not.toHaveBeenCalled();
});
it('preserves a failed review rather than silently rebuilding it', async () => {
  const m = model();
  m.prepare.mockRejectedValue(Error('No longer current'));
  const review = m.draft.prepare(m.input);
  await expect(review).rejects.toThrow();
  expect(m.draft.prepare(m.input)).toBe(review);
  await expect(m.draft.submit()).rejects.toThrow();
  expect(m.submit).not.toHaveBeenCalled();
});
it('snapshots deeply so caller mutation cannot rewrite the pending review', async () => {
  const m = model(),
    input = structuredClone(m.input);
  const review = m.draft.prepare(input);
  if (input.kind === 'payment' && input.desired) input.desired.note = 'Mutated';
  await review;
  expect(m.prepare.mock.calls[0][0]).toEqual(m.input);
});
it.each(['extra', 'zero', 'same-people', 'invalid-day'] as const)(
  'refuses %s input before any review request',
  async (kind) => {
    const m = model(),
      input = structuredClone(m.input);
    if (input.kind !== 'payment' || !input.desired) throw Error('Fixture');
    if (kind === 'extra') Object.assign(input, { operation_id: crypto.randomUUID() });
    if (kind === 'zero') input.desired.amount = '0';
    if (kind === 'same-people') input.desired.to_person_id = input.desired.from_person_id;
    if (kind === 'invalid-day') input.desired.settled_on = '2026-02-31';
    await expect(m.draft.prepare(input)).rejects.toThrow();
    expect(m.prepare).not.toHaveBeenCalled();
  }
);
it('checks all settlement preview facts against the mounted complete snapshot', () => {
  const original = parseSettlementBatchOriginal({
      format: 'family.settlement-batch-original.v1',
      source_url: source,
      command: batches.records.quick_command,
    }),
    snapshot = costsReadFixture('funded_and_planned').snapshot;
  expect(assertPaymentFormObservation(original, snapshot)).toEqual(original);
});
it.each(['scope', 'trip', 'expenses', 'payments', 'money'] as const)('refuses a changed %s observation', (kind) => {
  const raw = structuredClone(batches.records.quick_command);
  if (kind === 'scope') raw.scope.user_id = raw.context.scope.user_id = crypto.randomUUID();
  if (kind === 'trip') raw.context.observation.trip_revision++;
  if (kind === 'expenses') raw.context.observation.expense_collection_revision = '999';
  if (kind === 'payments') raw.context.observation.payment_collection_revision = '999';
  if (kind === 'money') raw.context.money.money.projected_minor = '1';
  const original = { format: 'family.settlement-batch-original.v1' as const, source_url: source, command: raw };
  expect(() =>
    assertPaymentFormObservation(
      parseSettlementBatchOriginal(original),
      costsReadFixture('funded_and_planned').snapshot
    )
  ).toThrow();
});
const catalog = [
  { code: 'USD', minorUnit: 2 },
  { code: 'EUR', minorUnit: 2 },
  { code: 'KWD', minorUnit: 3 },
];
function fields(): PaymentFields {
  const p = commands.records.create_command.desired;
  return {
    from: p.from_person_id,
    to: p.to_person_id,
    amount: '90071992547409.93',
    currency: 'USD',
    rate: '1',
    day: '',
    note: 'Exact note',
    replace: true,
    effective: '',
  };
}
it.each([
  ['USD', '90071992547409.93', '1'],
  ['KWD', '1.001', '1.25'],
] as const)('keeps %s manual amount and rate exact', (currency, amount, rate) => {
  const input = paymentFieldsDesired(
    { ...fields(), currency, amount, rate },
    catalog,
    costsReadFixture('after_quick').snapshot
  );
  expect(input.amount).toBe(amount);
  expect(input.fx_selection).toMatchObject({ mode: 'replace', rate });
  expect(input.settled_on).toBeNull();
});
it('preserves existing historical source precision and original target by default', () => {
  const prior = parseExactPaymentState(commands.records.replace_ack.state_before),
    desired = paymentFieldsDesired(
      {
        ...fields(),
        from: prior.from_person_id,
        to: prior.to_person_id,
        amount: prior.source.amount,
        currency: prior.source.currency_code!,
        replace: false,
      },
      catalog,
      costsReadFixture('after_quick').snapshot,
      prior
    );
  expect(desired.fx_selection.mode).toBe('preserve');
  expect(desired.amount).toBe(prior.source.amount);
});
it.each(['overprecision', 'rate', 'target', 'unknown-change'] as const)('refuses %s without guessing money', (kind) => {
  const f = fields(),
    snapshot = costsReadFixture().snapshot;
  if (kind === 'overprecision') f.amount = '1.001';
  if (kind === 'rate') f.rate = '0';
  if (kind === 'target') expect(() => paymentFieldsDesired(f, catalog, { ...snapshot, currency: null })).toThrow();
  else if (kind === 'unknown-change') {
    const prior = parseExactPaymentState(commands.records.legacy_ack.state_after);
    if (!prior) throw Error('Fixture');
    expect(() =>
      paymentFieldsDesired(
        { ...f, replace: false, currency: prior.source.currency_code ?? '', amount: '123' },
        catalog,
        snapshot,
        prior
      )
    ).toThrow();
  } else expect(() => paymentFieldsDesired(f, catalog, snapshot)).toThrow();
});

it('refuses a review returned for another operation', async () => {
  const m = model();
  m.prepare.mockImplementation(async () =>
    parsePaymentOriginal({
      format: 'family.payment-original.v1',
      source_url: source,
      command: commands.records.create_command,
    })
  );
  await expect(m.draft.prepare(m.input)).rejects.toThrow();
  await expect(m.draft.submit()).rejects.toThrow();
  expect(m.submit).not.toHaveBeenCalled();
});

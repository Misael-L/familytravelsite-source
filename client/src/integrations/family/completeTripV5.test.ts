import { expect, it } from 'vitest';
import { exactTripCapture } from '../../../tests/helpers/familyCompleteTripV5';
import { projectCompleteTrip } from './completeTripProjection';
import { hashCompleteTrip, parseCompleteTrip } from './completeTripSnapshot';
import { parseCompleteTripV4 } from './completeTripV4';
import {
  deriveCompleteTripV5,
  parseCompleteTripV5,
  serializeCompleteTripV5,
  type CompleteTripV5,
} from './completeTripV5';
import { projectExactExpenses } from './exactExpenseProjection';
import { FamilyIdentityRegistry } from './identity';
import { FamilyViews } from './views';
async function sign(e: CompleteTripV5) {
  const { digest: _d, ...body } = e;
  e.digest = (await hashCompleteTrip(body)).sha256;
  return e;
}
it('retains canonical bigints, microseconds, normalized tickets and nullable equal shares without duplicate saved financial tables', async () => {
  const c = exactTripCapture(true),
    e = await serializeCompleteTripV5(c);
  const read = await parseCompleteTripV5(JSON.stringify(e), { ...c, now: c.verifiedAt });
  expect(read.data).toEqual(c.data);
  expect(read.data.companions).not.toHaveProperty('expenses');
  expect(read.data.companions).not.toHaveProperty('shares');
  expect(read.data.companions).not.toHaveProperty('payers');
  expect(read.data.expenses.entries[1].state.total_minor).toBe('9007199254740993');
  expect(deriveCompleteTripV5(read.data).companions.expenses[1].total_amount).toBe('90071992547409.93');
  expect(read.capabilities.writes).toBe(false);
  expect(read.capabilities.exactExpenses).toBe(true);
  expect(read.revisions).toMatchObject({
    version: 5,
    expenses: { collection: '14', counts: c.data.expenses.counts },
  });
  await expect(parseCompleteTrip(e, { ...c, now: c.verifiedAt })).rejects.toThrow();
  await expect(parseCompleteTripV4(e, { ...c, now: c.verifiedAt })).rejects.toThrow();
});
it('projects signed refunds, retained participants and canonical ticket text; unpaid refunds are not marked paid', async () => {
  const c = exactTripCapture(),
    e = await serializeCompleteTripV5(c),
    p = await projectCompleteTrip(e, () => {});
  expect(p.bundle.budgetItems).toHaveLength(1);
  expect(p.bundle.budgetItems[0].total_price).toBe(-0.03);
  expect(p.bundle.budgetItems[0].members?.map((v) => v.paid)).toEqual([0, 0]);
  expect(JSON.parse(p.bundle.budgetItems[0].ticket_json ?? 'null')).toEqual({
    items: [
      {
        id: c.data.expenses.entries[0].state.items[0].id,
        name: 'Refund item',
        price: '-0.03',
        parts: expect.any(Array),
      },
    ],
  });
  expect(p.bundle.familyExpenseSnapshot).toEqual(c.data.expenses);
  expect(p.bundle.members).not.toHaveLength(3); // Former ticket participants stay distinct from current travelers.
});
it('preserves a huge exact snapshot while explicitly refusing its unsupported numeric UI projection', async () => {
  const c = exactTripCapture(true),
    e = await serializeCompleteTripV5(c);
  await expect(projectCompleteTrip(e, () => {})).rejects.toThrow('exact-money display');
  expect(e.data.expenses.entries[1].state.payers[0].amount_minor).toBe('9007199254740993');
});
it.each([0, 2, 3, 4])('retains currency exponent %s and projects only supported hundredths', (unit) => {
  const s = structuredClone(exactTripCapture().data.expenses);
  s.entries[0].state.currency_minor_unit = unit;
  const views = new FamilyViews(new FamilyIdentityRegistry(s.scope.user_id));
  if (unit > 2) expect(() => projectExactExpenses(s, views)).toThrow('exact-money display');
  else expect(projectExactExpenses(s, views)[0].total_price).toBe(-3 / 10 ** unit);
  expect(s.entries[0].state.total_minor).toBe('-3');
});
it('preserves null equal shares and refuses a native allocator mismatch rather than labeling it custom', () => {
  const s = structuredClone(exactTripCapture().data.expenses),
    e = s.entries[0].state;
  e.split_mode = 'equal';
  e.items = [];
  e.total_minor = '100';
  e.shares.forEach((v) => {
    v.amount_minor = null;
    v.effective_minor = '50';
  });
  e.payers = e.shares.map((v) => ({ person_id: v.person_id, amount_minor: '50' }));
  s.counts = { expenses: 1, shares: 2, payers: 2, items: 0, item_participants: 0 };
  const views = new FamilyViews(new FamilyIdentityRegistry(s.scope.user_id));
  expect(projectExactExpenses(s, views)[0].members?.map((v) => [v.amount, v.paid])).toEqual([
    [null, 1],
    [null, 1],
  ]);
  e.shares[0].effective_minor = '49';
  e.shares[1].effective_minor = '51';
  expect(() => projectExactExpenses(s, views)).toThrow('exact allocation display');
});
it.each(['digest', 'bindings', 'revisions', 'manifests', 'media'] as const)(
  'rejects altered %s even after body rehash',
  async (field) => {
    const c = exactTripCapture(),
      e = await serializeCompleteTripV5(c);
    if (field === 'digest') e.digest = '0'.repeat(64);
    else if (field === 'bindings') e.bindings = [];
    else if (field === 'revisions' || field === 'manifests') e[field] = {};
    else e.media = [];
    if (field !== 'digest') await sign(e);
    await expect(parseCompleteTripV5(e, { ...c, now: c.verifiedAt })).rejects.toThrow();
  }
);
it.each(['revision', 'currency', 'scope', 'duplicate-finances', 'truncated', 'unknown', 'receipt'] as const)(
  'rejects %s on capture',
  async (kind) => {
    const c = exactTripCapture(),
      d = c.data;
    if (kind === 'revision') d.expenses = { ...d.expenses, trip_revision: d.core.trip_revision + 1 };
    if (kind === 'currency') d.header.currency = 'EUR';
    if (kind === 'scope')
      d.expenses = { ...d.expenses, scope: { ...d.expenses.scope, person_id: crypto.randomUUID() } };
    if (kind === 'duplicate-finances') Object.assign(d.companions, { expenses: [] });
    if (kind === 'truncated') d.expenses = { ...d.expenses, entries: [] };
    if (kind === 'unknown') d.expenses = Object.assign({}, d.expenses, { unknown: true });
    if (kind === 'receipt')
      d.expenses = { ...d.expenses, admission: { commands: true, native_controls: false } as never };
    await expect(serializeCompleteTripV5(c)).rejects.toThrow();
  }
);
it.each(['source', 'ownerGeneration', 'tripGeneration', 'expiry', 'family', 'layer'] as const)(
  'rejects changed %s owner',
  async (field) => {
    const c = exactTripCapture(),
      e = await serializeCompleteTripV5(c),
      x = { ...c, now: c.verifiedAt, ownership: { ...c.ownership }, scope: { ...c.scope } };
    if (field === 'source') x.source = 'https://foreign.invalid';
    if (field === 'ownerGeneration' || field === 'tripGeneration') x.ownership[field] = crypto.randomUUID();
    if (field === 'expiry') x.now += 900001;
    if (field === 'family') x.scope.family_id = crypto.randomUUID();
    if (field === 'layer') x.scope.layer = 'myDraft';
    await expect(parseCompleteTripV5(e, x)).rejects.toThrow();
  }
);

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { paymentProposalModel } from '../../../tests/helpers/paymentProposalModel';
import type { FinancialProposalChoice, FinancialProposalSelection } from './paymentProposalReviewSession';
const choice = (action: FinancialProposalChoice['action'] = 'approve'): FinancialProposalChoice => ({
  action,
  note: action === 'withdraw' ? null : 'Checked exact proposal',
});
let m: ReturnType<typeof paymentProposalModel>;
beforeEach(() => {
  for (const [k, v] of Object.entries({
    VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
    VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
    VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_PAYMENT_RETRY_QUALIFICATION: 'local-original-v1',
    VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
    VITE_FAMILY_COSTS_PAYMENT_GOVERNANCE_QUALIFICATION: 'local-exact-v1',
  }))
    vi.stubEnv(k, v);
  m = paymentProposalModel();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});
async function select() {
  const s = m.session();
  const rows = await s.list();
  const p = await s.select(rows[0]);
  return { s, p };
}
it.each(
  (['payment', 'settlement'] as const).flatMap((kind) =>
    (['approve', 'reject', 'withdraw'] as const).map((action) => ({ kind, action }))
  )
)('reviews $kind $action without dispatch, then retains one decision', async ({ kind, action }) => {
  m = paymentProposalModel(kind, { author: action === 'withdraw' });
  const { s, p } = await select(),
    c = choice(action),
    pending = s.review(p, c);
  expect(s.review(p, c)).toBe(pending);
  const original = await pending;
  expect(m.model().attempts).toHaveLength(0);
  expect(m.model().reads).toEqual(['list', 'detail', 'detail']);
  expect(Object.isFrozen(original.command)).toBe(true);
  const result = s.submit();
  expect(s.submit()).toBe(result);
  expect((await result).status).toBe('committed');
  expect(m.model().attempts).toEqual([original]);
  expect(s.state()).toBe('complete');
});
it.each(['approve', 'reject'] as const)('refuses self %s', async (action) => {
  m = paymentProposalModel('payment', { author: true });
  const { s, p } = await select();
  await expect(s.review(p, choice(action))).rejects.toThrow();
  expect(m.model().attempts).toHaveLength(0);
});
it('refuses withdrawal by another person', async () => {
  const { s, p } = await select();
  await expect(s.review(p, choice('withdraw'))).rejects.toThrow();
});
it('refuses a decision without observed reviewer permission', async () => {
  const raw = structuredClone(m.selection);
  raw.proposal.can_review = false;
  vi.spyOn(m.port, 'detail').mockResolvedValue(raw);
  const { s, p } = await select();
  await expect(s.review(p, choice())).rejects.toThrow();
});
it('cannot decide without list/detail selection or confirm before review', async () => {
  const s = m.session();
  await expect(s.review(m.selection, choice())).rejects.toThrow();
  await expect(s.submit()).rejects.toThrow();
});
it.each(['hash', 'author', 'kind'] as const)('rejects a list/detail %s mismatch', async (field) => {
  const s = m.session(),
    rows = await s.list(),
    raw = structuredClone(m.selection);
  if (field === 'hash') raw.proposal.command_sha256 = 'b'.repeat(64);
  if (field === 'author') raw.proposal.author_person_id = crypto.randomUUID();
  if (field === 'kind') raw.kind = 'settlement' as never;
  vi.spyOn(m.port, 'detail').mockResolvedValue(raw);
  await expect(s.select(rows[0])).rejects.toThrow();
});
it('rejects a changed fresh detail without preparing a decision', async () => {
  const { s, p } = await select(),
    prepare = vi.spyOn(m.port, 'prepare'),
    raw = structuredClone(p);
  raw.proposal.resolution = 'rejected';
  vi.spyOn(m.port, 'detail').mockResolvedValue(raw);
  await expect(s.review(p, choice())).rejects.toThrow();
  expect(prepare).not.toHaveBeenCalled();
  expect(m.model().attempts).toHaveLength(0);
});
it('rejects a forged row and a copied selection', async () => {
  const s = m.session(),
    rows = await s.list();
  await expect(s.select({ ...rows[0] })).rejects.toThrow();
  const p = await s.select(rows[0]);
  await expect(s.review(structuredClone(p), choice())).rejects.toThrow();
});
it('holds the original choice and refuses changing decision or note', async () => {
  const { s, p } = await select();
  await s.review(p, choice());
  await expect(s.review(p, choice('reject'))).rejects.toThrow();
  await expect(s.review(p, { ...choice(), note: 'Changed' })).rejects.toThrow();
  await expect(s.list()).rejects.toThrow();
});
it.each(['unknown', 'cancelled', 'superseded'] as const)('preserves %s without redispatch', async (status) => {
  m = paymentProposalModel('settlement', { status });
  const { s, p } = await select();
  await s.review(p, choice());
  const a = s.submit();
  await a;
  expect(s.submit()).toBe(a);
  expect(s.state()).toBe(status === 'unknown' ? 'held' : 'complete');
  expect(m.model().attempts).toHaveLength(1);
});
it('holds a lost decision reply and does not prepare another operation', async () => {
  m = paymentProposalModel('payment', { fail: true });
  const { s, p } = await select();
  await s.review(p, choice());
  const a = s.submit();
  await expect(a).rejects.toThrow();
  expect(s.submit()).toBe(a);
  expect(m.model().attempts).toHaveLength(1);
});
it.each(['review', 'confirm'] as const)('refuses private retirement before %s', async (stage) => {
  const { s, p } = await select();
  if (stage === 'confirm') await s.review(p, choice());
  m.close();
  await expect(stage === 'review' ? s.review(p, choice()) : s.submit()).rejects.toThrow();
  expect(m.model().attempts).toHaveLength(0);
});
it('refuses a changed financial head between confirm click and deferred dispatch', async () => {
  const { s, p } = await select();
  await s.review(p, choice());
  const a = s.submit();
  m.changeHead();
  await expect(a).rejects.toThrow();
  expect(m.model().attempts).toHaveLength(0);
});
it('refuses a stale selection response after another selection starts', async () => {
  const s = m.session(),
    rows = await s.list();
  let complete!: (p: FinancialProposalSelection) => void;
  vi.spyOn(m.port, 'detail').mockImplementationOnce(
    () =>
      new Promise((r) => {
        complete = r;
      })
  );
  const old = s.select(rows[0]);
  const current = await s.select(rows[0]);
  complete(m.selection);
  await expect(old).rejects.toThrow();
  await expect(s.review(current, choice())).resolves.toBeTruthy();
});
it.each([
  { action: 'withdraw', note: 'Not supported' },
  { action: 'approve', note: '🧳'.repeat(6000) },
  { action: 'approve', note: null, extra: true },
] as const)('refuses malformed or oversized decisions', async (raw) => {
  const { s, p } = await select();
  await expect(s.review(p, raw as FinancialProposalChoice)).rejects.toThrow();
});
it('closes without cancelling, dispatching or rebuilding an original', async () => {
  const { s, p } = await select();
  await s.review(p, choice());
  s.close();
  await expect(s.submit()).rejects.toThrow();
  expect(m.model().attempts).toHaveLength(0);
});

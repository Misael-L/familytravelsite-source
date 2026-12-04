import { expect, it } from 'vitest';
import {
  lifecycleTestIntent,
  lifecycleTestOutcome,
  lifecycleTestReceipt,
  lifecycleTestReview,
} from '../../../tests/helpers/bookingLifecycle';
import {
  bookingLifecycleIntent,
  checkedLifecycleOutcome,
  checkedLifecycleReceipt,
  isLifecycleReview,
} from './bookingLifecycleContract';
it.each(['direct', 'propose'] as const)('binds a %s lifecycle submission and its durable reply', (publication) => {
  const p = lifecycleTestIntent(publication),
    status = publication === 'direct' ? 'committed' : 'proposed';
  expect(checkedLifecycleReceipt(p, lifecycleTestReceipt(p, status))).toMatchObject({ status });
  expect(checkedLifecycleOutcome(p, lifecycleTestOutcome(p, status))).toMatchObject({ status });
});
it.each([true, false])('binds the exact proposal, author-visible target and review decision %s', (accept) => {
  const p = lifecycleTestReview(accept);
  expect(checkedLifecycleReceipt(p, lifecycleTestReceipt(p))).toMatchObject({
    decision: accept ? 'approved' : 'rejected',
  });
  expect(checkedLifecycleOutcome(p, lifecycleTestOutcome(p, 'committed'))).toMatchObject({ status: 'committed' });
});
it.each(['unknown', 'cancelled', 'superseded'])(
  'preserves %s review recovery without inventing an acknowledgement',
  (status) => {
    const p = lifecycleTestReview();
    expect(checkedLifecycleOutcome(p, lifecycleTestOutcome(p, status))).toMatchObject({
      status,
      acknowledgement: null,
    });
  }
);
it('accepts a successor current scope for inspection without changing the original scope', () => {
  const p = lifecycleTestIntent(),
    before = structuredClone(p),
    scope = { ...p.command.scope, session_id: crypto.randomUUID() };
  expect(checkedLifecycleOutcome(p, lifecycleTestOutcome(p, 'committed', scope)).current_scope.session_id).toBe(
    scope.session_id
  );
  expect(p).toEqual(before);
});
it.each([
  'operation_id',
  'reservation_id',
  'trip_id',
  'action',
  'lifecycle_revision',
  'changed',
  'proposal_id',
  'read_current_required',
])('refuses a mismatched receipt %s', (field) => {
  const p = lifecycleTestIntent(),
    receipt = lifecycleTestReceipt(p) as Record<string, unknown>;
  receipt[field] =
    field === 'action'
      ? 'restore'
      : field === 'lifecycle_revision'
        ? 999
        : field === 'changed'
          ? false
          : field === 'read_current_required'
            ? false
            : crypto.randomUUID();
  expect(() => checkedLifecycleReceipt(p, receipt)).toThrow();
});
it.each(['trip_id', 'family_id', 'user_id', 'person_id'])('refuses a foreign recovered scope %s', (field) => {
  const p = lifecycleTestIntent(),
    scope = { ...p.command.scope, [field]: crypto.randomUUID() };
  expect(() => checkedLifecycleOutcome(p, lifecycleTestOutcome(p, 'committed', scope))).toThrow();
});
it.each(['operation_id', 'proposal_id', 'decision', 'result'])('refuses mismatched review reply %s', (field) => {
  const p = lifecycleTestReview(),
    r = lifecycleTestReceipt(p) as Record<string, unknown>;
  if (field === 'result') r.result = { ...(r.result as object), reservation_id: crypto.randomUUID() };
  else r[field] = field === 'decision' ? 'rejected' : crypto.randomUUID();
  expect(() => checkedLifecycleReceipt(p, r)).toThrow();
});
it('refuses an altered proposal witness before retaining or sending a review', () => {
  const p = lifecycleTestReview();
  if (!isLifecycleReview(p)) throw new Error('Review required');
  p.proposal.command_sha256 = 'e'.repeat(64);
  expect(bookingLifecycleIntent.safeParse(p).success).toBe(false);
});
it.each(['unknown', 'rejected', 'cancelled', 'committed'])(
  'does not accept a %s dispatch reply as a proposal submission',
  (status) => {
    const p = lifecycleTestIntent('propose');
    expect(() => checkedLifecycleReceipt(p, lifecycleTestReceipt(p, status))).toThrow();
  }
);
it('refuses extra command fields and draft scope instead of stripping or redirecting them', () => {
  const p = lifecycleTestIntent();
  expect(bookingLifecycleIntent.safeParse({ ...p, command: { ...p.command, silent_cascade: true } }).success).toBe(
    false
  );
  expect(
    bookingLifecycleIntent.safeParse({ ...p, command: { ...p.command, scope: { ...p.command.scope, layer: 'draft' } } })
      .success
  ).toBe(false);
});

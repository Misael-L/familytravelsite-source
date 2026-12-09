import { expenseIdentity } from '@family/backend/lib/costs/expenseContract';
import {
  parsePaymentOriginal,
  parsePaymentOutcome,
  type PaymentOriginal,
} from '@family/backend/lib/costs/paymentCommand';
import {
  parsePaymentGovernanceOriginal,
  parsePaymentGovernanceOutcome,
  type PaymentGovernanceOriginal,
} from '@family/backend/lib/costs/paymentGovernance';
import {
  parseSettlementBatchOriginal,
  parseSettlementBatchOutcome,
  type SettlementBatchOriginal,
} from '@family/backend/lib/costs/settlementBatch';
import {
  parseSettlementGovernanceOriginal,
  parseSettlementGovernanceOutcome,
  type SettlementGovernanceOriginal,
} from '@family/backend/lib/costs/settlementGovernance';
import { offlineSourceOwner } from '../../db/offlineDb';
import {
  ORIGINAL_COMMAND_ARCHIVE_KEY,
  originalCommandBlocks,
  type OriginalCommandDomain,
} from '../../db/originalCommandArchive';
import { FamilyApiError } from './errors';
import { createOriginalStayIntentQueue, type OriginalStayOwner } from './originalStayIntentQueue';

export type RetainedPayment =
  PaymentOriginal | PaymentGovernanceOriginal | SettlementBatchOriginal | SettlementGovernanceOriginal;
export const paymentRecoveryFailure = () =>
  new FamilyApiError(
    409,
    'payment_original',
    'Payment recovery changed or belongs to another context. Its original was preserved.'
  );
export function parseRetainedPayment(raw: unknown): RetainedPayment {
  switch ((raw as { format?: unknown } | null)?.format) {
    case 'family.payment-original.v1':
      return parsePaymentOriginal(raw);
    case 'family.payment-governance-original.v1':
      return parsePaymentGovernanceOriginal(raw);
    case 'family.settlement-batch-original.v1':
      return parseSettlementBatchOriginal(raw);
    case 'family.settlement-governance-original.v1':
      return parseSettlementGovernanceOriginal(raw);
    default:
      throw paymentRecoveryFailure();
  }
}
export function paymentOriginalDomain(p: RetainedPayment): OriginalCommandDomain {
  switch (p.format) {
    case 'family.payment-original.v1':
      return 'payment_commands';
    case 'family.payment-governance-original.v1':
      return 'payment_governance';
    case 'family.settlement-batch-original.v1':
      return 'settlement_batches';
    case 'family.settlement-governance-original.v1':
      return 'settlement_governance';
  }
}
export const paymentOriginalUrl = (p: RetainedPayment) =>
  `/trips/${p.command.scope.trip_id}/family/${paymentOriginalDomain(p).replace(/_/g, '-')}/${p.command.operation_id}/original`;
const queue = createOriginalStayIntentQueue(parseRetainedPayment, paymentOriginalUrl, 'payment');
export function assertPaymentOriginalOwner(owner: OriginalStayOwner, raw: RetainedPayment, native: number) {
  owner.assertCurrent();
  const p = parseRetainedPayment(raw),
    db = offlineSourceOwner(),
    s = p.command.scope;
  if (
    !db ||
    !Number.isSafeInteger(native) ||
    native === 0 ||
    db.source !== new URL(p.source_url).origin ||
    expenseIdentity({ user_id: db.user_id, person_id: db.person_id, family_id: db.family_id }) !==
      expenseIdentity({ user_id: s.user_id, person_id: s.person_id, family_id: s.family_id })
  )
    throw paymentRecoveryFailure();
  return p;
}
/** Storage only. These rows are never eligible for generic sync or automatic replay. */
export const paymentOriginalQueue = {
  matches: queue.matches,
  async inspect(owner: OriginalStayOwner, raw: RetainedPayment, native: number) {
    return queue.inspect(owner, assertPaymentOriginalOwner(owner, raw, native), native);
  },
  async park(
    owner: OriginalStayOwner,
    raw: RetainedPayment,
    native: number,
    ...rest: Parameters<typeof queue.park> extends [unknown, unknown, unknown, ...infer R] ? R : never
  ) {
    return queue.park(owner, assertPaymentOriginalOwner(owner, raw, native), native, ...rest);
  },
  async retain(owner: OriginalStayOwner, raw: RetainedPayment, native: number) {
    const p = assertPaymentOriginalOwner(owner, raw, native);
    await owner.db.transaction('rw', owner.db.mutationQueue, owner.db.syncMeta, async () => {
      owner.assertCurrent();
      const meta = await owner.db.syncMeta.get(ORIGINAL_COMMAND_ARCHIVE_KEY);
      owner.assertCurrent();
      if (originalCommandBlocks(meta, p.command.operation_id)) throw paymentRecoveryFailure();
      await queue.retain(owner, p, native);
      owner.assertCurrent();
    });
  },
};
export function checkedPaymentResult(raw: unknown, original: RetainedPayment) {
  const p = parseRetainedPayment(original);
  switch (p.format) {
    case 'family.payment-original.v1':
      return parsePaymentOutcome(raw, p.command);
    case 'family.settlement-batch-original.v1':
      return parseSettlementBatchOutcome(raw, p.command);
    case 'family.payment-governance-original.v1':
      return parsePaymentGovernanceOutcome(raw, p.command, p.proposal ?? undefined);
    case 'family.settlement-governance-original.v1':
      return parseSettlementGovernanceOutcome(raw, p.command, p.proposal ?? undefined);
  }
}

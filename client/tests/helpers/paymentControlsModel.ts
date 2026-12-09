/** Modeled UI workspace only. Strict original DTOs, but status-only results; no Auth/RPC/journal business-write qualification. */
import { preparePaymentOriginal, type PaymentContext } from '@family/backend/lib/costs/paymentCommand';
import { createPaymentGovernanceClient } from '@family/backend/lib/costs/paymentGovernance';
import { prepareSettlementBatchOriginal, type SettlementContext } from '@family/backend/lib/costs/settlementBatch';
import { createSettlementGovernanceClient } from '@family/backend/lib/costs/settlementGovernance';
import { calculateSettlementSnapshot, type SettlementSnapshot } from '@family/backend/lib/costs/settlementSnapshot';
import payments from '../../../family-backend/tests/paymentCommandsSqlFixture.json';
import batches from '../../../family-backend/tests/settlementBatchesSqlFixture.json';
import type {
  PaymentAuthorOriginal,
  PaymentFormInput,
  PaymentPublication,
} from '../../src/integrations/family/paymentFormContract';
import type { PaymentRecoveryResult } from '../../src/integrations/family/paymentRecoverySession';
import { createSelectedPaymentDraft } from '../../src/integrations/family/selectedPaymentDraft';
export function modeledPaymentWorkspace(
  snapshot: SettlementSnapshot,
  options: {
    status?: 'committed' | 'proposed' | 'unknown' | 'cancelled';
    proposals?: boolean;
    direct?: boolean;
    fail?: boolean;
    prepare?: (input: PaymentFormInput) => Promise<void>;
    submit?: (original: PaymentAuthorOriginal) => Promise<void>;
  } = {}
) {
  let live = true;
  const reviews: PaymentFormInput[] = [],
    attempts: PaymentAuthorOriginal[] = [];
  const check = () => {
    if (!live) throw Error('Modeled payment view retired.');
  };
  const prepare = async (input: PaymentFormInput, operation: string): Promise<PaymentAuthorOriginal> => {
    check();
    reviews.push(input);
    await options.prepare?.(input);
    check();
    const observation = {
      trip_revision: snapshot.trip_revision,
      expense_collection_revision: snapshot.expenses.collection_revision,
      payment_collection_revision: snapshot.payment_collection_revision,
    };
    if (input.kind === 'payment') {
      const prior = snapshot.payments.find((p) => p.id === input.payment_id),
        template = structuredClone(payments.records[prior ? 'replace_command' : 'create_command'].context);
      const context = {
        ...template,
        scope: snapshot.scope,
        payment_id: input.payment_id,
        state: prior ? { revision: prior.revision, sha256: 'a'.repeat(64) } : null,
        desired: input.desired,
        observation: { ...template.observation, ...observation },
      } as PaymentContext;
      return preparePaymentOriginal('http://127.0.0.1:58071', operation, context);
    }
    const summary = calculateSettlementSnapshot(snapshot),
      template = structuredClone(batches.records.quick_command.context),
      context = {
        ...template,
        scope: snapshot.scope,
        mode: input.mode,
        selection: input.selection,
        metadata: input.metadata,
        money: {
          format: 'family.settlement-money.v1',
          currency: summary.currency,
          status: summary.status,
          reasons: summary.reasons,
          money: summary.money,
        },
        transfers:
          summary.money?.flows.filter(
            (p) =>
              !input.selection ||
              (p.from_person_id === input.selection.from_person_id && p.to_person_id === input.selection.to_person_id)
          ) ?? [],
        observation: { ...template.observation, ...observation },
      } as SettlementContext;
    return prepareSettlementBatchOriginal('http://127.0.0.1:58071', operation, context);
  };
  const submit = async (original: PaymentAuthorOriginal) => {
    check();
    attempts.push(original);
    await options.submit?.(original);
    check();
    if (options.fail) throw Error('Modeled reply unavailable.');
    return {
      status:
        options.status ??
        ('kind' in original.command && original.command.kind === 'propose' ? 'proposed' : 'committed'),
    } as PaymentRecoveryResult;
  };
  return {
    trip: snapshot.scope.trip_id,
    snapshot,
    close: () => {
      live = false;
    },
    current: () => live,
    directAvailable: options.direct !== false,
    proposalsAvailable: options.proposals === true,
    draft: (publication: PaymentPublication = 'direct') =>
      createSelectedPaymentDraft({
        trip: snapshot.scope.trip_id,
        publication,
        prepare: async (input, operation) => {
          const original = await prepare(input, operation);
          if (publication === 'direct') return original;
          const owner = {
            source: () => 'http://127.0.0.1:58071',
            scope: () => snapshot.scope,
            assertCurrent: check,
            surface: 'web' as const,
          };
          if (original.format === 'family.payment-original.v1') {
            const c = original.command.context,
              business = {
                format: 'family.payment-proposal-business.v1',
                trip_id: snapshot.scope.trip_id,
                payment_id: c.payment_id,
                action: original.command.action,
                desired: c.desired,
                state: c.state,
                observation: c.observation,
              };
            return createPaymentGovernanceClient(
              {
                context: async () => ({
                  format: 'family.payment-proposal-context.v1',
                  scope: snapshot.scope,
                  business,
                  admission: { commands: true, native_controls: false },
                }),
              } as never,
              owner
            ).prepare(snapshot.scope.trip_id, c.payment_id, c.desired, operation);
          }
          if (original.format !== 'family.settlement-batch-original.v1') throw Error('Modeled author fixture');
          const { scope: _scope, admission: _admission, format: _format, ...data } = original.command.context,
            business = { ...data, format: 'family.settlement-proposal-business.v1', trip_id: snapshot.scope.trip_id };
          return createSettlementGovernanceClient(
            {
              context: async () => ({
                format: 'family.settlement-proposal-context.v1',
                scope: snapshot.scope,
                business,
                admission: { commands: true, native_controls: false },
              }),
            } as never,
            owner
          ).prepare(
            { trip_id: snapshot.scope.trip_id, mode: data.mode, selection: data.selection, metadata: data.metadata },
            operation
          );
        },
        submit,
        check,
      }),
    model: () => ({
      reviews,
      attempts,
      workspace_modeled: true,
      real_services: false,
      durable_business_write_qualified: false,
    }),
  };
}

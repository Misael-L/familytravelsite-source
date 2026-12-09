import { createExpenseFxRpc, type ExpenseFxRpc } from '@family/backend/supabase/expenseFxRpc';
import { withFamilyOperationContext } from '@family/backend/supabase/operationContext';
import { stayAuthIdentity } from '@family/backend/supabase/stayRpc';
import type { QueuedMutation } from '../../db/offlineDb';
import {
  originalCommandDomains,
  paymentArchiveDomains,
  type OriginalCommandEntry,
} from '../../db/originalCommandArchive';
import { isNativeApp } from '../../native/platform';
import { creationAffects } from './creationIntentQueue';
import { financialRecoveryText as financial } from './financialRecoveryMessages';
import { sameOriginalStayRow as same } from './originalStayIntentQueue';
import { paymentArchiveSnapshot } from './paymentArchive';
import {
  parseRetainedPayment,
  paymentOriginalQueue,
  paymentRecoveryFailure,
  type RetainedPayment,
} from './paymentOriginal';
import { paymentRecoveryQualificationEnabled, paymentRetryQualificationEnabled } from './paymentQualification';
import {
  PaymentRecoverySession,
  type PaymentRecoveryEnvironment,
  type PaymentRecoveryResult,
} from './paymentRecoverySession';
import { capturePlannerSessionContext, type PlannerSessionEnvironment } from './plannerSessionContext';
import type { PlannerTaskRecovery, RetainedTask } from './plannerTaskRecovery';
import type { FamilyFrontendRepository } from './repository';
import { domainRecoveryMessage as message } from './retainedRecoveryMessages';
type Environment = PlannerSessionEnvironment & {
  prepareFinancialPayment?: PaymentRecoveryEnvironment['prepareCurrent'];
};
type Candidate = { row: QueuedMutation; original: RetainedPayment; journal?: OriginalCommandEntry };
async function discover(c: ReturnType<typeof capturePlannerSessionContext>, trip: string, active: () => void) {
  const native = c.native;
  if (native === undefined || c.layer !== 'published') return null;
  const before = await paymentArchiveSnapshot(c.owner);
  active();
  const domains = originalCommandDomains(before.meta);
  if (!domains) throw paymentRecoveryFailure();
  const pending = Object.entries(domains).flatMap(([domain, entries]) =>
      entries
        .filter((e) => e.state === 'pending' && creationAffects(e.row, trip, native))
        .map((entry) => ({ domain, entry }))
    ),
    live = before.rows.filter((r) => creationAffects(r, trip, native));
  if (
    pending.length > 1 ||
    live.length > 1 ||
    pending.some((e) => !paymentArchiveDomains.includes(e.domain as (typeof paymentArchiveDomains)[number]))
  )
    return null;
  const row = pending[0]?.entry.row ?? live[0];
  if (!row || row.status === 'syncing' || (live.length && !same(live[0], row))) return null;
  let original: RetainedPayment;
  try {
    original = parseRetainedPayment(row.body);
    if (!paymentOriginalQueue.matches(row, original, native)) return null;
  } catch {
    return null;
  }
  const actor = await c.checkSession(() => {});
  active();
  const s = original.command.scope;
  if (
    original.source_url !== c.source ||
    s.trip_id !== trip ||
    s.user_id !== actor.userId ||
    s.person_id !== actor.personId ||
    s.family_id !== actor.familyId
  )
    return null;
  const opening = await stayAuthIdentity();
  active();
  if (opening.user_id !== s.user_id) throw paymentRecoveryFailure();
  const stable = await paymentArchiveSnapshot(c.owner);
  active();
  if (!same(stable, before)) throw paymentRecoveryFailure();
  return { opening, candidate: { row, original, journal: before.entries.find((e) => e.id === row.id) } as Candidate };
}
function task(
  candidate: Candidate,
  session: string,
  run: (kind: 'check' | 'retry' | 'cancel') => Promise<PaymentRecoveryResult>
): RetainedTask {
  const p = candidate.original,
    subject = p.format.startsWith('family.settlement-') ? ('settlement' as const) : ('payment' as const),
    cancellation = candidate.journal?.state === 'pending',
    retry =
      !candidate.journal &&
      p.command.scope.session_id === session &&
      !isNativeApp() &&
      paymentRetryQualificationEnabled();
  let last: PaymentRecoveryResult | undefined;
  const invoke = async (kind: 'check' | 'retry' | 'cancel') => {
    last = await run(kind);
    return last.status;
  };
  return {
    domain: 'payment',
    name: financial('nameSubject', subject),
    action:
      'kind' in p.command
        ? p.command.kind === 'review'
          ? p.command.accept
            ? 'approve'
            : 'reject'
          : p.command.kind
        : 'action' in p.command
          ? p.command.action
          : p.command.context.mode,
    checkLabel: financial('checkSubject', subject),
    retryLabel: financial(cancellation ? 'retryCancelSubject' : retry ? 'retrySubject' : 'checkSubject', subject),
    ...(!retry && !cancellation
      ? {
          unresolvedMessage: message('oldSession'),
        }
      : {}),
    ...(cancellation ? { intent: 'cancel-command' as const } : {}),
    resultMessage: (status) => {
      if (status === 'proposed') return financial('paymentProposed', subject);
      if (status === 'superseded') return message('paymentSuperseded');
      const ack = last?.outcome.acknowledgement;
      if (ack && 'decision' in ack) {
        const key = {
          proposed: 'paymentProposed',
          approved: 'paymentApproved',
          rejected: 'paymentRejected',
          withdrawn: 'paymentWithdrawn',
        } as const;
        return financial(key[ack.decision], subject);
      }
      return financial(status === 'cancelled' ? 'paymentCancelled' : 'paymentConfirmed', subject);
    },
    creation: {
      operation_id: candidate.row.id,
      label: financial('cancelSubject', subject),
      ariaLabel: financial('decisionSubject', subject),
      description: message('paymentCancelHelp'),
      prepare: async () => ({
        original: structuredClone(candidate.row),
        check: () => invoke('check'),
        cancel: async () => {
          const status = await invoke('cancel');
          if (status === 'unknown') throw paymentRecoveryFailure();
          return status;
        },
      }),
    },
    check: () => invoke('check'),
    retry: () => invoke(cancellation ? 'cancel' : retry ? 'retry' : 'check'),
  };
}
/** No business RPC is sent by discovery. A visible user action is required to inspect, cancel or retry. */
export function createPlannerPaymentRecovery(
  repo: FamilyFrontendRepository,
  trip: string,
  env: Environment
): Pick<PlannerTaskRecovery, 'inspect'> {
  const c = capturePlannerSessionContext(repo, trip, env, paymentRecoveryFailure),
    surface = isNativeApp();
  return {
    async inspect(visible = () => true, signal) {
      const active = () => {
        c.check();
        if (!paymentRecoveryQualificationEnabled() || !visible() || signal?.aborted || isNativeApp() !== surface)
          throw paymentRecoveryFailure();
      };
      active();
      const found = await discover(c, trip, active);
      if (!found) return null;
      const { opening, candidate } = found,
        rpc = createExpenseFxRpc(opening),
        call: ExpenseFxRpc = (name, args) =>
          withFamilyOperationContext({ assertCurrent: active }, () => rpc(name, args));
      const engine = new PaymentRecoverySession(
        repo,
        {
          source: env.source,
          disposed: () => {
            active();
            return false;
          },
          prepareCurrent: env.prepareFinancialPayment,
        },
        candidate.original,
        {
          call,
          expected: candidate.row,
          readCurrent: () => call('get_family_settlement_snapshot_v1', { p_trip_id: trip }),
        }
      );
      const recovered = task(candidate, opening.session_id, async (kind) => {
        active();
        const identity = await stayAuthIdentity();
        active();
        if (!same(identity, opening)) throw paymentRecoveryFailure();
        return kind === 'retry' ? engine.retry() : engine.reconcile(kind === 'cancel');
      });
      const creation = recovered.creation;
      if (!creation) throw paymentRecoveryFailure();
      const prepare = creation.prepare;
      creation.prepare = async () => {
        active();
        const decision = await prepare();
        active();
        return decision;
      };
      return recovered;
    },
  };
}

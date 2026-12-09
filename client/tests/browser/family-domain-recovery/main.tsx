/** Actual recovery UI and message presenters; modeled domain ports, no business-write qualification. */
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import { createRoot } from 'react-dom/client';
import { TranslationProvider } from '../../../src/i18n';
import '../../../src/index.css';
import { FamilyPlannerTaskRecovery } from '../../../src/integrations/family/FamilyPlannerTaskRecovery';
import {
  financialRecoveryText as financial,
  financialRecoveryResult,
  type FinancialRecoverySubject,
} from '../../../src/integrations/family/financialRecoveryMessages';
import type {
  PlannerRecoveryResult,
  PlannerTaskRecovery,
  RetainedTask,
} from '../../../src/integrations/family/plannerTaskRecovery';
import {
  domainRecoveryMessage as text,
  type DomainRecoveryPart,
} from '../../../src/integrations/family/retainedRecoveryMessages';
import { activateFamilyFrontend } from '../../../src/integrations/family/runtime';
import { useSettingsStore } from '../../../src/store/settingsStore';
import { setForcedOffline } from '../../../src/sync/networkMode';
activateFamilyFrontend();
const params = new URLSearchParams(location.search),
  mode = params.get('mode') ?? 'fx_cancel',
  lang = params.get('lang') ?? 'en';
useSettingsStore.getState().setLanguageTransient(lang);
setForcedOffline(false);
let live = true,
  selected = true,
  replacementDone = false,
  refresh = () => {};
const metrics = {
  inspections: 0,
  checks: 0,
  retries: 0,
  prepares: 0,
  cancels: 0,
  parent_lists: 0,
  parent_prepares: 0,
  parent_sends: 0,
  replacement_prepares: 0,
  replacement_sends: 0,
  refreshes: 0,
  exports: 0,
};
const original = {
    id: 'original-domain-request',
    future: { keep: true },
    amount: '90071992547409.93',
    currency: 'EUR',
    receipts: ['original-byte-hash'],
    name: 'Parent A$&B العربية ' + 'Long'.repeat(60),
  },
  before = JSON.stringify(original);
const subjects: Record<string, FinancialRecoverySubject> = {
  fx_cancel: 'fx',
  bundle_cancel: 'bundle',
  receipt_cancel: 'receipt',
  expense_review_approved: 'expenseReview',
  fx_review_dialog: 'fxReview',
  payment_proposed: 'payment',
  payment_approved: 'payment',
  payment_rejected: 'payment',
  payment_withdrawn: 'payment',
  payment_superseded: 'payment',
  settlement_cancel: 'settlement',
};
const subject = subjects[mode],
  packing = mode.startsWith('pack_');
const status: PlannerRecoveryResult =
  mode === 'payment_proposed'
    ? 'proposed'
    : mode === 'payment_rejected'
      ? 'rejected'
      : mode === 'payment_superseded'
        ? 'superseded'
        : mode.includes('cancel')
          ? 'cancelled'
          : 'committed';
const task: RetainedTask = {
  domain: packing ? 'packing' : subject === 'payment' || subject === 'settlement' ? 'payment' : 'expense',
  name: packing ? original.name : financial('nameSubject', subject),
  action: packing ? 'bag-restore' : 'change',
  check: async () => {
    metrics.checks++;
    selected = false;
    return status;
  },
  retry: async () => {
    metrics.retries++;
    return 'unknown';
  },
};
if (!packing) {
  task.checkLabel = financial('checkSubject', subject);
  task.retryLabel = task.checkLabel;
  if (subject === 'payment' || subject === 'settlement')
    task.resultMessage = () => {
      const key: DomainRecoveryPart =
        mode === 'payment_proposed'
          ? 'paymentProposed'
          : mode === 'payment_superseded'
            ? 'paymentSuperseded'
            : mode === 'payment_approved'
              ? 'paymentApproved'
              : mode === 'payment_rejected'
                ? 'paymentRejected'
                : mode === 'payment_withdrawn'
                  ? 'paymentWithdrawn'
                  : 'paymentCancelled';
      return key === 'paymentSuperseded' ? text(key) : financial(key, subject);
    };
  else
    task.settlementMessage = (result) =>
      mode === 'expense_review_approved'
        ? financial('reviewApproved', 'expenseReview')
        : financialRecoveryResult(subject, result);
  task.creation = {
    operation_id: original.id,
    label: financial('cancelSubject', subject),
    ariaLabel: financial('decisionSubject', subject),
    description: text(
      subject.endsWith('Review')
        ? 'reviewHelp'
        : subject === 'fx'
          ? 'fxChangeHelp'
          : subject === 'bundle'
            ? 'bundleChangeHelp'
            : 'receiptChangeHelp'
    ),
    prepare: async () => {
      metrics.prepares++;
      return {
        original: structuredClone(original) as never,
        check: async () => 'unknown',
        cancel: async () => {
          metrics.cancels++;
          selected = false;
          return 'cancelled';
        },
      };
    },
  };
} else {
  task.action = mode.startsWith('pack_bag') ? 'bag-update' : 'bag-restore';
  if (mode === 'pack_bag_cancel' || mode === 'pack_bag_committed' || mode === 'pack_restore_cancel')
    task.terminal = {
      operations: [{ id: original.id, action: task.action }],
      prepare: async () => {
        metrics.prepares++;
        return {
          original: structuredClone(original) as never,
          check: async () => 'unknown',
          cancel: async () => {
            metrics.cancels++;
            selected = false;
            return mode === 'pack_bag_committed' ? 'committed' : 'cancelled';
          },
        };
      },
      replacement: async () => ({
        original: structuredClone(original) as never,
        submit: async () => {
          metrics.replacement_sends++;
          return 'committed';
        },
      }),
    };
  if (mode.startsWith('pack_parent'))
    task.parents = {
      list: async () => {
        metrics.parent_lists++;
        return [{ id: 'original-parent-bag', name: original.name }];
      },
      prepare: async () => {
        metrics.parent_prepares++;
        return {
          status: 'prepared',
          original: structuredClone(original),
          submit: async () => {
            metrics.parent_sends++;
            return mode === 'pack_parent_unknown' ? 'unknown' : 'committed';
          },
        } as never;
      },
    };
  if (mode === 'pack_replacement') selected = false;
}
const recovery: PlannerTaskRecovery = {
  inspect: async () => {
    metrics.inspections++;
    return selected ? task : null;
  },
  export: async () => {
    metrics.exports++;
  },
};
if (mode === 'pack_replacement') {
  recovery.replacements = async () => ({
    items: replacementDone ? [] : [{ id: original.id, action: 'category-restore-batch' }],
    next_offset: null,
  });
  recovery.replacement = async () => {
    metrics.replacement_prepares++;
    return {
      original: structuredClone(original),
      submit: async () => {
        metrics.replacement_sends++;
        replacementDone = true;
        return 'committed';
      },
    } as never;
  };
}
Object.assign(globalThis, {
  domainFixture: {
    model: () => ({ ...metrics, original_unchanged: JSON.stringify(original) === before }),
    language: (value: string) => useSettingsStore.getState().setLanguageTransient(value),
    end: () => {
      live = false;
    },
  },
});
const root = document.getElementById('root');
if (!root) throw Error('Missing root');
document.body.classList.add('bg-surface', 'text-content');
createRoot(root).render(
  <TranslationProvider>
    <main className="mx-auto w-full max-w-2xl p-4">
      <FamilyPlannerTaskRecovery
        recovery={recovery}
        problem={{
          current: () => live,
          retry: async () => {
            metrics.refreshes++;
            if (packing) return;
            await new Promise<void>((resolve) => {
              refresh = resolve;
            });
          },
        }}
      />
    </main>
  </TranslationProvider>
);
window.addEventListener(
  'pagehide',
  () => {
    live = false;
    refresh();
  },
  { once: true }
);

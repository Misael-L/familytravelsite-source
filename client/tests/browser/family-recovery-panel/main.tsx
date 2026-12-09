/** Actual shared panel and confirmation controls; modeled ports, no Auth/RPC/business-write qualification. */
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import { createRoot } from 'react-dom/client';
import { TranslationProvider } from '../../../src/i18n';
import '../../../src/index.css';
import { FamilyPlannerTaskRecovery } from '../../../src/integrations/family/FamilyPlannerTaskRecovery';
import type {
  PlannerRecoveryResult,
  PlannerTaskRecovery,
  RetainedTask,
} from '../../../src/integrations/family/plannerTaskRecovery';
import { activateFamilyFrontend } from '../../../src/integrations/family/runtime';
import { useSettingsStore } from '../../../src/store/settingsStore';
import { setForcedOffline } from '../../../src/sync/networkMode';
activateFamilyFrontend();
const params = new URLSearchParams(location.search),
  mode = params.get('mode') ?? 'unknown',
  lang = params.get('lang') ?? 'en';
useSettingsStore.getState().setLanguageTransient(lang);
setForcedOffline(mode === 'offline');
let live = true,
  selected = true,
  finish = (result: PlannerRecoveryResult) => {
    void result;
  },
  refresh = () => {};
const metrics = { inspections: 0, checks: 0, retries: 0, prepares: 0, cancels: 0, exports: 0, refreshes: 0 },
  original = {
    id: 'original-request',
    payload: {
      name: 'Literal A$&B العربية ' + 'Long'.repeat(100),
      amount: '90071992547409.93',
      currency: 'EUR',
      future: { keep: true },
    },
  },
  before = JSON.stringify(original);
const pending = () =>
  new Promise<PlannerRecoveryResult>((resolve) => {
    finish = resolve;
  });
const terminal = ['committed', 'proposed', 'rejected', 'superseded'].includes(mode);
const task: RetainedTask = {
  domain: 'booking',
  name: original.payload.name,
  action: 'create',
  ...(mode === 'cancellation_unknown' ? { intent: 'cancel-command' } : {}),
  check: async () => {
    metrics.checks++;
    if (mode === 'failure') throw Error('Opaque private RPC diagnostic');
    if (terminal) {
      selected = false;
      return mode as PlannerRecoveryResult;
    }
    return pending();
  },
  retry: async () => {
    metrics.retries++;
    return pending();
  },
  creation: {
    operation_id: original.id,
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
  },
};
const recovery: PlannerTaskRecovery = {
  inspect: async () => {
    metrics.inspections++;
    return selected ? task : null;
  },
  export: async () => {
    metrics.exports++;
  },
};
Object.assign(globalThis, {
  panelFixture: {
    model: () => ({ ...metrics, original_unchanged: JSON.stringify(original) === before }),
    finish: () => finish('unknown'),
    language: (value: string) => useSettingsStore.getState().setLanguageTransient(value),
    end: () => {
      live = false;
    },
    refresh: () => refresh(),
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

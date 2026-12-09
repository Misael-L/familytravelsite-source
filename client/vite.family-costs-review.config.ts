import { defineConfig, mergeConfig } from 'vite';
import original from './vite.family-copy.config';
// Loopback renderer qualification only; this is not a production release profile.
export default defineConfig(async (env) =>
  mergeConfig(typeof original === 'function' ? await original(env) : original, {
    define: Object.fromEntries(
      Object.entries({
        VITE_FAMILY_COSTS_READ_CONTROLS_QUALIFICATION: 'local-exact-v1',
        VITE_FAMILY_COSTS_EXPENSE_EDIT_QUALIFICATION: 'local-exact-v1',
        VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
        VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
        VITE_FAMILY_EXPENSE_PLANNING_QUALIFICATION: 'local-original-v1',
        VITE_FAMILY_PLANNING_GOVERNANCE_QUALIFICATION: 'local-original-v1',
      }).map(([key, value]) => ['import.meta.env.' + key, JSON.stringify(value)])
    ),
    server: { host: '127.0.0.1', port: 5798, strictPort: true, hmr: false },
  })
);

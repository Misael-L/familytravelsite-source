import { defineConfig, mergeConfig } from 'vite';
import original from './vite.family-copy.config';
// Isolated renderer fixture only. Never enables release or hosted admission.
export default defineConfig(async (env) =>
  mergeConfig(typeof original === 'function' ? await original(env) : original, {
    define: Object.fromEntries(
      Object.entries({
        VITE_FAMILY_PAYMENT_RECOVERY_QUALIFICATION: 'local-original-v1',
        VITE_FAMILY_PAYMENT_RETRY_QUALIFICATION: 'local-original-v1',
        VITE_FAMILY_SETTLEMENT_READ_QUALIFICATION: 'local-complete-v1',
        VITE_FAMILY_COSTS_PAYMENT_GOVERNANCE_QUALIFICATION: 'local-exact-v1',
      }).map(([key, value]) => ['import.meta.env.' + key, JSON.stringify(value)])
    ),
    server: { host: '127.0.0.1', port: 5799, strictPort: true, hmr: false },
  })
);

import { defineConfig, mergeConfig } from 'vite';
import copy from './vite.family-copy.config';
/** Loopback renderer probe only; this is never a production build profile. */
export default defineConfig(async (env) =>
  mergeConfig(typeof copy === 'function' ? await copy(env) : copy, {
    define: {
      'import.meta.env.VITE_FAMILY_EXPENSE_PLANNING_QUALIFICATION': JSON.stringify('local-original-v1'),
      'import.meta.env.VITE_FAMILY_PLANNING_GOVERNANCE_QUALIFICATION': JSON.stringify('local-original-v1'),
    },
    server: { host: '127.0.0.1', port: 5797, strictPort: true },
  })
);

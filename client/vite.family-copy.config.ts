import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, mergeConfig } from 'vite';
import original from './vite.config.js';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  require = createRequire(import.meta.url),
  fonts = ['@fontsource/poppins', '@fontsource/geist-sans', '@fontsource/museomoderno'].map((name) =>
    realpathSync(dirname(require.resolve(name + '/package.json')))
  );
// Isolated renderer fixture only, never used for release builds or hosted writes.
export default defineConfig(async (env) =>
  mergeConfig(typeof original === 'function' ? await original(env) : original, {
    envDir: false,
    define: Object.fromEntries(
      Object.entries({
        VITE_DATA_PLANE: 'supabase',
        VITE_SUPABASE_URL: 'http://127.0.0.1:58071',
        VITE_SUPABASE_ANON_KEY: 'synthetic-public-fixture',
        VITE_FAMILY_EXPENSE_READ_QUALIFICATION: 'local-v5',
        VITE_FAMILY_EXPENSE_COMMAND_QUALIFICATION: 'local-original-v1',
        VITE_FAMILY_EXPENSE_FX_RECOVERY_QUALIFICATION: 'local-original-v1',
        VITE_MAPBOX_ACCESS_TOKEN: '',
      }).map(([key, value]) => ['import.meta.env.' + key, JSON.stringify(value)])
    ),
    server: {
      host: '127.0.0.1',
      port: 5794,
      strictPort: true,
      proxy: {},
      fs: { allow: [root, realpathSync(resolve(root, 'node_modules')), ...fonts] },
    },
  })
);

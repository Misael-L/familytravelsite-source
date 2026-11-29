import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { rtlTextAlias, plyrSpriteAlias } from './rtlTextAlias.js';
import { readFileSync } from 'node:fs';
import { searchForWorkspaceRoot } from 'vite';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const UI_VERSION = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
const maplibreWorker = resolve(dirname(fileURLToPath(import.meta.resolve('maplibre-gl'))), 'maplibre-gl-worker.mjs');
const packagedAssets = [
  [rtlTextAlias.replacement, '?url'],
  [plyrSpriteAlias.replacement, '?no-inline'],
  [maplibreWorker, '?worker&url'],
];

export default defineConfig({
  define: { __TREK_UI_VERSION__: JSON.stringify(UI_VERSION) },
  plugins: [react()],
  // Isolated worktrees may reuse a verified package cache outside their root.
  // Vite checks both the exact request (including its query) and the clean path.
  // Keep access to the three packaged URL assets explicit; never allow the cache root.
  server: {
    fs: {
      allow: [searchForWorkspaceRoot(process.cwd()), ...packagedAssets.flatMap(([file, query]) => [file, file + query])],
    },
  },
  test: {
    alias: [rtlTextAlias, plyrSpriteAlias],
    root: '.',
    globals: true,
    environment: './tests/environment/jsdom-native-abort.ts',
    include: [
      'tests/**/*.test.{ts,tsx}',
      'src/**/*.test.{ts,tsx}',
    ],
    setupFiles: ['tests/setup.ts'],
    testTimeout: 15000,
    hookTimeout: 15000,
    pool: 'forks',
    // Console output is kept for failing tests and dropped for passing ones: a
    // green run used to print ~30k lines of MSW and act() warnings. `default`
    // prints one line per file and the full detail only for failures; on CI the
    // github-actions reporter adds inline annotations on the PR.
    silent: 'passed-only',
    reporters: process.env.CI ? ['default', 'github-actions'] : ['default'],
    coverage: {
      provider: 'v8',
      reporter: ['lcov', 'text'],
      reportsDirectory: './coverage',
      include: ['src/**/*.{ts,tsx}'],
      // All .d.ts, not just vite-env: declaration files carry no executable
      // code, and their lcov entries can't resolve on the Sonar side (its
      // **/*.d.ts exclusion removes them from analysis), which surfaced as
      // "Could not resolve 2 file paths" warnings in every scan.
      exclude: ['src/main.tsx', 'src/**/*.d.ts'],
      // Without these the Client Tests job produced a report, uploaded it and
      // passed no matter what the number was — which is how coverage drifted
      // down to ~48% unnoticed. 85 across the board is the floor we do not want
      // to fall through, not a target: the suite currently sits well above it.
      thresholds: {
        statements: 85,
        branches: 85,
        functions: 85,
        lines: 85,
      },
    },
    css: false,
  },
});

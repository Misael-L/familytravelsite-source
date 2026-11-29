import { defineConfig, devices } from '@playwright/test';
import { isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const assets = process.env.FAMILY_SECURITY_ASSETS_DIRECTORY;
const output = process.env.FAMILY_SECURITY_OUTPUT_DIRECTORY;
if (!assets || !output || !isAbsolute(assets) || !isAbsolute(output))
  throw new Error('Use npm run verify:family-security to build an isolated candidate.');
const quote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

export default defineConfig({
  testDir: './e2e/family',
  testMatch: /(securityHeaders|fullFrontend|fullFrontend\.release)\.spec\.ts$/,
  outputDir: output + '/browser',
  timeout: 60000,
  workers: 1,
  forbidOnly: true,
  reporter: [['list'], ['json', { outputFile: output + '/browser-results.json' }]],
  use: {
    baseURL: 'http://127.0.0.1:5791',
    serviceWorkers: 'block',
    channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL || 'chromium',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'phone', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
  ],
  webServer: {
    command: `${quote(process.execPath)} scripts/serve-family-security.mjs`,
    cwd: root,
    url: 'http://127.0.0.1:5791',
    reuseExistingServer: false,
    timeout: 45000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
});

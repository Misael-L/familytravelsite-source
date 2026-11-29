import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const directory = process.env.FAMILY_SECURITY_ASSETS_DIRECTORY;
const output = process.env.FAMILY_SECURITY_OUTPUT_DIRECTORY;
if (!directory || !output || !isAbsolute(directory) || !isAbsolute(output)) throw new Error('Missing isolated assets.');
if (!existsSync(join(directory, '_headers')) || !existsSync(join(directory, 'family-build.json')))
  throw new Error('Build the complete Family candidate before serving it.');
const config = join(output, 'wrangler.json');
writeFileSync(
  config,
  JSON.stringify({
    name: 'family-security-fixture',
    compatibility_date: '2026-08-22',
    assets: { directory, not_found_handling: 'single-page-application' },
  })
);
const child = spawn(
  process.execPath,
  [
    join(root, 'node_modules/wrangler/bin/wrangler.js'),
    'dev',
    '--config',
    config,
    '--local',
    '--ip',
    '127.0.0.1',
    '--port',
    '5791',
    '--inspector-port',
    '58092',
    '--env-file',
    '/dev/null',
    '--persist-to',
    join(output, 'worker-state'),
  ],
  {
    cwd: output,
    stdio: 'inherit',
    env: {
      ...process.env,
      CI: 'true',
      WRANGLER_SEND_METRICS: 'false',
      WRANGLER_LOG_PATH: join(output, 'wrangler.log'),
    },
  }
);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', (error) => {
  console.error(error);
  process.exitCode = 1;
});
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});

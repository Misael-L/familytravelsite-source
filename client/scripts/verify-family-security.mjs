import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const client = fileURLToPath(new URL('../', import.meta.url));
const root = fileURLToPath(new URL('../../', import.meta.url));
const output = mkdtempSync(join(tmpdir(), 'family-browser-security-'));
const directory = join(output, 'assets');
mkdirSync(directory);
// Never inherit another build's hosted backend, credentials, or writer profile.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('VITE_')));
env.PATH = dirname(process.execPath) + delimiter + (env.PATH || '');
Object.assign(env, {
  VITE_DATA_PLANE: 'supabase',
  VITE_SUPABASE_URL: 'http://127.0.0.1:5199',
  VITE_SUPABASE_ANON_KEY: 'family-frontend-public-fixture',
  VITE_FAMILY_CORE_WRITER_PROFILE: '',
  VITE_MAPBOX_ACCESS_TOKEN: '',
  FAMILY_RELEASE_BUILD: '0',
  FAMILY_SECURITY_ASSETS_DIRECTORY: directory,
  FAMILY_SECURITY_OUTPUT_DIRECTORY: output,
});
function run(command, args, log, cwd = client) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: log ? ['ignore', log, log] : 'inherit',
    });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited ${code}`))));
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill(signal));
  });
}
console.log(`Family browser security evidence: ${output}`);
try {
  const log = openSync(join(output, 'build.log'), 'w');
  try {
    await run('npm', ['run', 'build', '--workspace=@family/shared-compat', '--workspace=@trek/shared'], log, root);
    await run(
      process.execPath,
      [
        join(root, 'node_modules/vite/bin/vite.js'),
        'build',
        '--mode',
        'family-security-fixture',
        '--outDir',
        directory,
        '--emptyOutDir',
      ],
      log
    );
  } finally {
    closeSync(log);
  }
  await run(process.execPath, [
    join(root, 'node_modules/@playwright/test/cli.js'),
    'test',
    '--config',
    'playwright.family.security.config.ts',
  ]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';

const hash = (value) => createHash('sha256').update(value).digest('hex');
export async function inputs(root) {
  const names = execFileSync(
    'git',
    [
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '-z',
      'client/src',
      'client/public',
      ':(glob)client/*.js',
      ':(glob)client/*.mjs',
      ':(glob)client/*.json',
      'client/index.html',
      'family-backend/src',
      'family-backend/package.json',
      'shared/src',
      'shared/package.json',
      'family-shared/src',
      'family-shared/package.json',
      'package.json',
      'package-lock.json',
    ],
    { cwd: root }
  )
    .toString()
    .split('\0')
    .filter(Boolean);
  const h = createHash('sha256');
  for (const name of [...new Set(names)].sort()) {
    h.update(name + '\0');
    h.update(await readFile(path.join(root, name)));
  }
  return h.digest('hex');
}
export async function inventory(folder) {
  const result = {};
  let bytes = 0;
  for (const name of (await readdir(folder, { recursive: true })).sort()) {
    const file = path.join(folder, name);
    assert.equal(await realpath(file), file);
    if (!(await stat(file)).isFile()) continue;
    const body = await readFile(file);
    bytes += body.length;
    assert.ok(body.length <= 32 * 1024 ** 2 && bytes <= 512 * 1024 ** 2);
    result[name] = hash(body);
    assert.ok(Object.keys(result).length < 10000);
  }
  return result;
}
export async function buildNative(root, output, f, publicKey, mode = 'candidate') {
  const client = path.join(root, 'client'),
    require = createRequire(path.join(client, 'package.json'));
  const policy = JSON.parse(await readFile(path.join(client, 'corePrimaryProfiles.json'), 'utf8'));
  assert.ok(['candidate', 'production-release'].includes(mode));
  const writerProfile = mode === 'production-release' ? policy.lifecycleProduction : policy.lifecycleCandidate;
  const releaseId = mode === 'production-release' ? 'family-2026.12.03.2-rc.1' : null;
  if (releaseId)
    Object.assign(process.env, {
      APP_VERSION: releaseId,
      FAMILY_RELEASE_BUILD: '1',
      FAMILY_MAP_DISTRIBUTION: 'maplibre-only-v1',
    });
  const sourceSha = await inputs(root);
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim();
  assert.match(commit, /^[a-f0-9]{40}$/);
  // Runtime inputs must be committed before a build can claim this source ID.
  execFileSync(
    'git',
    [
      'diff',
      '--exit-code',
      'HEAD',
      '--',
      'client/src',
      'client/public',
      'client/*.js',
      'client/*.mjs',
      'client/*.json',
      'client/index.html',
      'family-backend/src',
      'family-backend/package.json',
      'shared/src',
      'shared/package.json',
      'family-shared/src',
      'family-shared/package.json',
      'package.json',
      'package-lock.json',
    ],
    { cwd: root }
  );
  process.env.FAMILY_SOURCE_COMMIT = commit;
  assert.equal(hash(f.logical_api), policy.originSha256);
  assert.equal(hash(f.logical_site), policy.productionSiteSha256);
  await writeFile(
    path.join(output, '.env.production'),
    `VITE_DATA_PLANE=supabase\nVITE_SUPABASE_URL=${f.logical_api}\nVITE_SUPABASE_ANON_KEY=${publicKey}\nVITE_FAMILY_CORE_WRITER_PROFILE=${writerProfile}\n`,
    { mode: 0o600 }
  );
  process.chdir(client);
  for (const workspace of ['@family/shared-compat', '@trek/shared'])
    execFileSync('npm', ['run', 'build', '--workspace=' + workspace], { cwd: root, stdio: 'inherit' });
  const { build } = await import(require.resolve('vite')),
    dist = path.join(output, 'actual-dist');
  await build({
    configFile: path.join(client, 'vite.config.js'),
    root: client,
    envDir: output,
    mode: 'production',
    define: {
      'import.meta.env.VITE_DATA_PLANE': JSON.stringify('supabase'),
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(f.logical_api),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(publicKey),
      'import.meta.env.VITE_FAMILY_CORE_WRITER_PROFILE': JSON.stringify(writerProfile),
      'import.meta.env.VITE_MAPBOX_ACCESS_TOKEN': JSON.stringify(''),
    },
    build: { outDir: dist, emptyOutDir: false },
  });
  assert.equal(await inputs(root), sourceSha);
  const receipt = JSON.parse(await readFile(path.join(dist, 'family-public-config.json'), 'utf8'));
  assert.equal(receipt.writerProfile, writerProfile);
  assert.equal(receipt.sourceCommit, commit);
  const descriptor = JSON.parse(await readFile(path.join(dist, 'family-build.json'), 'utf8'));
  if (releaseId) {
    assert.equal(receipt.version, releaseId);
    assert.equal(descriptor.version, releaseId);
  }
  const entry = await readFile(path.join(dist, descriptor.entry.path));
  assert.equal(entry.length, descriptor.entry.bytes);
  assert.equal(hash(entry), descriptor.entry.sha256);
  return {
    dist,
    sourceSha,
    manifest: await inventory(dist),
    build: descriptor,
    writerProfile,
    sourceCommit: commit,
    releaseId,
  };
}

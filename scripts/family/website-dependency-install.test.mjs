import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { planWebsiteDependencyInstall, validateWebsiteDependencyInstall } from './website-dependency-install.mjs';

const installer = fileURLToPath(new URL('./website-dependency-install.mjs', import.meta.url));
const policy = JSON.parse(readFileSync(new URL('./website-dependency-install-policy.json', import.meta.url), 'utf8'));
const lock = JSON.parse(readFileSync(new URL('../../package-lock.json', import.meta.url), 'utf8'));
const ci = ['ci', '--ignore-scripts', '--no-audit', '--no-fund'];
const rebuild = ['rebuild', '--ignore-scripts=false', '--offline',
  '@swc/core@1.16.22', 'esbuild@0.28.2', 'workerd@1.20261127.1'];

function fixture(t) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'website-dependency-install-')));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const shim = join(folder, 'bin');
  mkdirSync(shim);
  const log = join(folder, 'npm-log.jsonl');
  writeFileSync(join(folder, 'package-lock.json'), JSON.stringify(lock));
  // A real child executable on PATH, with persistent effects proving command ordering.
  writeFileSync(join(shim, 'npm'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.WEBSITE_INSTALL_TEST_LOG, JSON.stringify({
  args, cwd: process.cwd(), ignore: process.env.npm_config_ignore_scripts ?? null,
  upperIgnore: process.env.NPM_CONFIG_IGNORE_SCRIPTS ?? null,
}) + '\\n');
if (process.env.WEBSITE_INSTALL_TEST_FAIL === args[0]) process.exit(args[0] === 'ci' ? 23 : 29);
if (args[0] === 'ci') fs.writeFileSync('dependencies-installed', 'yes');
if (args[0] === 'rebuild') {
  if (!fs.existsSync('dependencies-installed')) process.exit(41);
  fs.writeFileSync('tools-rebuilt', 'yes');
}
`, { mode: 0o755 });
  const env = { ...process.env, PATH: shim + delimiter + process.env.PATH,
    WEBSITE_INSTALL_TEST_LOG: log, npm_execpath: '/not-an-executable', NPM: '/not-an-executable' };
  delete env.npm_config_ignore_scripts;
  delete env.NPM_CONFIG_IGNORE_SCRIPTS;
  delete env.WEBSITE_INSTALL_TEST_FAIL;
  return { folder, log, env,
    run(extraEnv = {}) {
      return spawnSync(process.execPath, [installer], {
        cwd: folder, env: { ...env, ...extraEnv }, encoding: 'utf8', timeout: 15_000,
      });
    },
    rows() { return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse) : []; },
  };
}

test('current lock has exactly the reviewed eight identities and three exact rebuild specs', () => {
  assert.equal(validateWebsiteDependencyInstall(lock, policy), true);
  assert.equal(Object.values(lock.packages).filter(row => row.hasInstallScript).length, 8);
  assert.deepEqual(policy.packages.filter(row => row.action === 'skip').map(row => row.name),
    ['@scarf/scarf', 'better-sqlite3', 'fsevents', 'msw', 'plyr']);
  assert.deepEqual(planWebsiteDependencyInstall(lock, policy), [
    { command: 'npm', args: ci }, { command: 'npm', args: rebuild },
  ]);
});

test('every reviewed name, version, integrity, presence and hook marker is bound exactly', () => {
  for (const row of policy.packages) {
    for (const [field, value] of [['name', 'different-name'], ['name', null],
      ['version', row.version + '-changed'], ['integrity', row.integrity + 'changed'],
      ['hasInstallScript', false], ['hasInstallScript', 'true'], ['link', true]]) {
      const changed = structuredClone(lock);
      changed.packages[row.path][field] = value;
      assert.throws(() => planWebsiteDependencyInstall(changed, policy), Error, `${row.path} ${field}`);
    }
    const missing = structuredClone(lock);
    delete missing.packages[row.path];
    assert.throws(() => validateWebsiteDependencyInstall(missing, policy), /missing/);
    const noMarker = structuredClone(lock);
    delete noMarker.packages[row.path].hasInstallScript;
    assert.throws(() => validateWebsiteDependencyInstall(noMarker, policy), /missing/);
    const moved = structuredClone(lock);
    moved.packages[`node_modules/parent/${row.path}`] = moved.packages[row.path];
    delete moved.packages[row.path];
    assert.throws(() => validateWebsiteDependencyInstall(moved, policy), /Unreviewed/);
  }
});

test('additional hooks and same-count replacements fail closed, including workspace hooks', () => {
  for (const path of ['node_modules/unknown', 'node_modules/parent/node_modules/esbuild', '', 'client']) {
    const changed = structuredClone(lock);
    changed.packages[path] = { version: '1.0.0', integrity: policy.packages[0].integrity, hasInstallScript: true };
    assert.throws(() => validateWebsiteDependencyInstall(changed, policy), /Unreviewed/);
  }
  const replaced = structuredClone(lock);
  replaced.packages['node_modules/unknown'] = replaced.packages['node_modules/plyr'];
  delete replaced.packages['node_modules/plyr'];
  assert.throws(() => validateWebsiteDependencyInstall(replaced, policy), /Unreviewed/);
});

test('nested rebuild copies are refused regardless of hook marker, integrity or manifest name', () => {
  for (const row of policy.packages.filter(row => row.action === 'rebuild')) {
    for (const prefix of ['node_modules/parent/', 'node_modules/@scope/parent/node_modules/deeper/']) {
      for (const marker of [true, false, undefined]) {
        for (const integrity of [row.integrity, policy.packages[0].integrity]) {
          for (const name of [undefined, row.name, 'concealed-package']) {
            const changed = structuredClone(lock);
            const path = prefix + row.path;
            changed.packages[path] = { version: row.version, integrity };
            if (marker !== undefined) changed.packages[path].hasInstallScript = marker;
            if (name !== undefined) changed.packages[path].name = name;
            assert.throws(() => planWebsiteDependencyInstall(changed, policy),
              /Unreviewed rebuild selector package/, `${path} ${marker} ${name}`);
          }
        }
      }
    }
  }
});

test('rebuild names are reserved across workspace targets, links and version spellings', () => {
  for (const row of policy.packages.filter(row => row.action === 'rebuild')) {
    for (const version of [row.version, `v${row.version}`, `${row.version}+other`, '0.0.0']) {
      for (const path of [`packages/${row.name}`, `client/${row.path}`]) {
        const changed = structuredClone(lock);
        changed.packages[path] = { name: 'concealed-package', version, hasInstallScript: false };
        assert.throws(() => validateWebsiteDependencyInstall(changed, policy), /Unreviewed rebuild selector/);
      }
    }
    const linked = structuredClone(lock);
    linked.packages[`client/${row.path}`] = { link: true, resolved: 'client' };
    assert.throws(() => validateWebsiteDependencyInstall(linked, policy), /Unreviewed rebuild selector/);
  }
});

test('manifest aliases and unrelated scoped basenames do not match rebuild folder identities', () => {
  const changed = structuredClone(lock);
  for (const row of policy.packages.filter(row => row.action === 'rebuild')) {
    changed.packages[`node_modules/alias-${row.name.replace('@', '').replace('/', '-')}`] = {
      name: row.name, version: row.version, hasInstallScript: false,
    };
  }
  changed.packages['node_modules/@other/core'] = { version: '1.16.22', hasInstallScript: false };
  changed.packages['node_modules/@other/esbuild'] = { version: '0.28.2', hasInstallScript: false };
  assert.deepEqual(planWebsiteDependencyInstall(changed, policy), [
    { command: 'npm', args: ci }, { command: 'npm', args: rebuild },
  ]);
});

test('policy cannot widen the hook set or change the exact compiler/tool rebuilds', () => {
  for (const change of [
    p => p.packages.push({ ...p.packages[0], path: 'node_modules/extra', name: 'extra' }),
    p => p.packages.pop(),
    p => { p.packages[1] = structuredClone(p.packages[0]); },
    p => { p.packages.find(row => row.name === 'plyr').action = 'rebuild'; },
    p => { p.packages.find(row => row.name === 'esbuild').action = 'skip'; },
    p => { p.packages.find(row => row.name === 'esbuild').version = '0.28.3'; },
    p => { p.packages.find(row => row.name === 'esbuild').path = 'node_modules/other/node_modules/esbuild'; },
    p => { p.extraCommand = 'anything'; },
  ]) {
    const changed = structuredClone(policy);
    change(changed);
    assert.throws(() => planWebsiteDependencyInstall(lock, changed));
  }
  for (const invalid of [null, {}, { lockfileVersion: 2, packages: lock.packages },
    { lockfileVersion: 3, packages: [] }]) {
    assert.throws(() => planWebsiteDependencyInstall(invalid, policy));
  }
});

test('ordinary rows do not run hooks and planning does not mutate its inputs', () => {
  const changed = structuredClone(lock);
  changed.packages['node_modules/no-hooks'] = { version: '2.0.0', hasInstallScript: false };
  const before = JSON.stringify([changed, policy]);
  planWebsiteDependencyInstall(changed, policy);
  assert.equal(JSON.stringify([changed, policy]), before);
});

test('CLI starts real npm children through PATH in ci then rebuild order without global ignore env', t => {
  const f = fixture(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(f.rows(), [
    { args: ci, cwd: f.folder, ignore: null, upperIgnore: null },
    { args: rebuild, cwd: f.folder, ignore: null, upperIgnore: null },
  ]);
  assert.equal(readFileSync(join(f.folder, 'tools-rebuilt'), 'utf8'), 'yes');
});

test('ci failure stops before rebuild and propagates its exit status', t => {
  const f = fixture(t);
  assert.equal(f.run({ WEBSITE_INSTALL_TEST_FAIL: 'ci' }).status, 23);
  assert.deepEqual(f.rows().map(row => row.args), [ci]);
  assert.equal(existsSync(join(f.folder, 'dependencies-installed')), false);
  assert.equal(existsSync(join(f.folder, 'tools-rebuilt')), false);
});

test('rebuild failure stops and propagates its exit status', t => {
  const f = fixture(t);
  assert.equal(f.run({ WEBSITE_INSTALL_TEST_FAIL: 'rebuild' }).status, 29);
  assert.deepEqual(f.rows().map(row => row.args), [ci, rebuild]);
  assert.equal(existsSync(join(f.folder, 'tools-rebuilt')), false);
});

test('unknown hook or malformed lock fails before any npm child starts', t => {
  const f = fixture(t);
  const changed = structuredClone(lock);
  changed.packages['node_modules/unknown'] = { hasInstallScript: true };
  writeFileSync(join(f.folder, 'package-lock.json'), JSON.stringify(changed));
  let result = f.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unreviewed/);
  assert.deepEqual(f.rows(), []);
  writeFileSync(join(f.folder, 'package-lock.json'), '{');
  result = f.run();
  assert.equal(result.status, 1);
  assert.deepEqual(f.rows(), []);
});

test('false or missing marker on a nested rebuild copy fails before any npm child starts', t => {
  const f = fixture(t);
  for (const marker of [false, undefined]) {
    const changed = structuredClone(lock);
    changed.packages['node_modules/parent/node_modules/esbuild'] = {
      name: 'concealed-package', version: '0.28.2', integrity: policy.packages[0].integrity,
    };
    if (marker !== undefined) changed.packages['node_modules/parent/node_modules/esbuild'].hasInstallScript = marker;
    writeFileSync(join(f.folder, 'package-lock.json'), JSON.stringify(changed));
    const result = f.run();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Unreviewed rebuild selector package/);
    assert.deepEqual(f.rows(), []);
    assert.equal(existsSync(join(f.folder, 'dependencies-installed')), false);
  }
});

test('a missing npm executable fails instead of accepting npm_execpath or NPM overrides', t => {
  const f = fixture(t);
  const result = f.run({ PATH: join(f.folder, 'missing-bin') });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /ENOENT/);
  assert.deepEqual(f.rows(), []);
});

test('importing exports performs no file reads, npm spawn or output', t => {
  const f = fixture(t);
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs';
    import cp from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    import { fileURLToPath } from 'node:url';
    const readFileSync = fs.readFileSync;
    fs.readFileSync = (path, ...args) => {
      const name = path instanceof URL ? fileURLToPath(path) : String(path);
      if (name === ${JSON.stringify(installer)}) return readFileSync(path, ...args);
      throw new Error('unexpected import read: ' + name);
    };
    cp.spawnSync = () => { throw new Error('unexpected import spawn'); };
    syncBuiltinESMExports();
    const module = await import(${JSON.stringify(new URL('./website-dependency-install.mjs', import.meta.url).href)});
    if (typeof module.validateWebsiteDependencyInstall !== 'function'
      || typeof module.planWebsiteDependencyInstall !== 'function') process.exit(4);
  `], { cwd: f.folder, env: f.env, encoding: 'utf8', timeout: 15_000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');
  assert.deepEqual(f.rows(), []);
});

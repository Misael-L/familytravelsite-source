#!/usr/bin/env node
// Website builds need three compiler/tool hooks, not every workspace's install hooks.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const FORMAT = 'family-website-dependency-install-policy-v1';
const REBUILD = ['@swc/core@1.16.22', 'esbuild@0.28.2', 'workerd@1.20261127.1'];

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function keysEqual(value, keys) {
  return object(value) && Object.keys(value).sort().join(',') === [...keys].sort().join(',');
}

/** Fail closed before npm runs if any reviewed install-script identity changes. */
export function validateWebsiteDependencyInstall(lock, policy) {
  if (!keysEqual(policy, ['format', 'lockfileVersion', 'packages'])
      || policy.format !== FORMAT || policy.lockfileVersion !== 3
      || !Array.isArray(policy.packages) || policy.packages.length !== 8) {
    throw new Error('Expected the closed eight-package website dependency install policy');
  }
  if (!object(lock) || lock.lockfileVersion !== policy.lockfileVersion || !object(lock.packages)) {
    throw new Error('Expected package-lock.json with lockfileVersion 3 and packages');
  }

  const reviewed = new Map();
  const rebuild = new Set();
  const rebuildPaths = new Map();
  for (const row of policy.packages) {
    if (!keysEqual(row, ['path', 'name', 'version', 'integrity', 'action', 'reason'])
        || typeof row.name !== 'string' || !/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(row.name)
        || row.path !== `node_modules/${row.name}` || reviewed.has(row.path)
        || typeof row.version !== 'string' || !row.version
        || typeof row.integrity !== 'string' || !/^sha512-[A-Za-z0-9+/]{86}==$/.test(row.integrity)
        || !['rebuild', 'skip'].includes(row.action)
        || typeof row.reason !== 'string' || !row.reason.trim()) {
      throw new Error('Invalid or duplicate reviewed install-script policy row');
    }
    const spec = `${row.name}@${row.version}`;
    if ((row.action === 'rebuild') !== REBUILD.includes(spec)) {
      throw new Error(`Only the three exact website compiler/tool packages may rebuild: ${row.path}`);
    }
    if (row.action === 'rebuild') {
      rebuild.add(spec);
      rebuildPaths.set(row.name, row.path);
    }
    reviewed.set(row.path, row);
  }
  if (rebuild.size !== REBUILD.length) {
    throw new Error('Policy must rebuild all three exact website compiler/tool packages');
  }

  const found = new Set();
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!object(entry) || (Object.hasOwn(entry, 'hasInstallScript') && typeof entry.hasInstallScript !== 'boolean')) {
      throw new Error(`Invalid lock install-script metadata: ${path}`);
    }
    // npm rebuild selects the installed folder name, even when the manifest's
    // name differs (aliases). Lock paths use POSIX separators, including scopes.
    const base = posix.basename(path);
    const parent = posix.basename(posix.dirname(path));
    const name = path ? (parent.startsWith('@') ? `${parent}/${base}` : base) : entry.name;
    // Reserve these names at every version: no marker, integrity or semver
    // spelling may hide another node from the name/version rebuild selectors.
    if (rebuildPaths.has(name) && rebuildPaths.get(name) !== path) {
      throw new Error(`Unreviewed rebuild selector package: ${path}`);
    }
    if (entry.hasInstallScript !== true) continue;
    const row = reviewed.get(path);
    if (!row) throw new Error(`Unreviewed lock install-script package: ${path}`);
    // npm omits ordinary package names from lock rows; their install paths bind the name.
    if ((Object.hasOwn(entry, 'name') ? entry.name : path.slice('node_modules/'.length)) !== row.name
        || entry.version !== row.version || entry.integrity !== row.integrity || entry.link) {
      throw new Error(`Reviewed lock install-script identity changed: ${path}`);
    }
    found.add(path);
  }
  for (const path of reviewed.keys()) {
    if (!found.has(path)) throw new Error(`Reviewed lock install-script package missing: ${path}`);
  }
  return true;
}

/** Pure plan: npm is always resolved through the caller's normal PATH. */
export function planWebsiteDependencyInstall(lock, policy) {
  validateWebsiteDependencyInstall(lock, policy);
  return [
    { command: 'npm', args: ['ci', '--ignore-scripts', '--no-audit', '--no-fund'] },
    { command: 'npm', args: ['rebuild', '--ignore-scripts=false', '--offline', ...REBUILD] },
  ];
}

function main() {
  if (process.argv.length !== 2) throw new Error('Usage: node scripts/family/website-dependency-install.mjs');
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  const policy = JSON.parse(readFileSync(new URL('./website-dependency-install-policy.json', import.meta.url), 'utf8'));
  const plan = planWebsiteDependencyInstall(lock, policy);
  for (const { command, args } of plan) {
    const result = spawnSync(command, args, { stdio: 'inherit', shell: false });
    if (result.error) throw result.error;
    if (result.status !== 0) return result.status ?? 1;
  }
  return 0;
}

// Importing the validation/planning API never reads files or starts a child process.
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(`Website dependency install: ${error.message}`);
    process.exitCode = 1;
  }
}

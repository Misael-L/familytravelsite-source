#!/usr/bin/env node
/** Local source review. Does not initialize application modules, SDKs or HTTP. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { networkDeclarations } from './source-network-declarations.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ts = createRequire(import.meta.url)('typescript');
const sha = data => createHash('sha256').update(data).digest('hex');
const check = process.argv.includes('--check');
assert.ok(process.argv.slice(2).every(arg => arg === '--check'));
const files = execFileSync('git', ['ls-files', '-z', 'client/src', 'family-backend/src/data/supabase'], { cwd: root, encoding: 'utf8' })
  .split('\0').filter(f => /\.[cm]?[jt]sx?$/.test(f) && !/\.(test|spec)\.[cm]?[jt]sx?$/.test(f)).sort();
const parsed = new Map(), sources = new Map(), graph = new Map();
for (const file of files) {
  const source = readFileSync(path.join(root, file), 'utf8');
  sources.set(file, source);
  parsed.set(file, ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true));
}
const config = ts.readConfigFile(path.join(root, 'client/tsconfig.json'), ts.sys.readFile);
assert.equal(config.error, undefined);
const options = ts.parseJsonConfigFileContent(config.config, ts.sys, path.join(root, 'client')).options;
const cache = ts.createModuleResolutionCache(root, p => p, options);
for (const [file, sf] of parsed) {
  const links = new Set();
  function add(specifier) {
    const module = ts.resolveModuleName(specifier, path.join(root, file), options, ts.sys, cache).resolvedModule;
    if (!module) return;
    const target = path.relative(root, module.resolvedFileName).split(path.sep).join('/');
    if (parsed.has(target)) links.add(target);
  }
  function visit(n) {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && !n.importClause?.isTypeOnly) {
      const bindings = n.importClause?.namedBindings;
      const onlyTypes = !n.importClause?.name && bindings && ts.isNamedImports(bindings)
        && bindings.elements.length > 0 && bindings.elements.every(e => e.isTypeOnly);
      if (!onlyTypes) add(n.moduleSpecifier.text);
    }
    if (ts.isExportDeclaration(n) && !n.isTypeOnly && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) {
      const onlyTypes = n.exportClause && ts.isNamedExports(n.exportClause)
        && n.exportClause.elements.length > 0 && n.exportClause.elements.every(e => e.isTypeOnly);
      if (!onlyTypes) add(n.moduleSpecifier.text);
    }
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments.length === 1 && ts.isStringLiteralLike(n.arguments[0])) add(n.arguments[0].text);
    ts.forEachChild(n, visit);
  }
  visit(sf);
  graph.set(file, [...links].sort());
}
const entry = 'client/src/main.tsx', paths = new Map([[entry, [entry]]]), queue = [entry];
for (let i = 0; i < queue.length; i++) {
  for (const target of graph.get(queue[i]) ?? []) if (!paths.has(target)) {
    paths.set(target, [...paths.get(queue[i]), target]); queue.push(target);
  }
}
// Source ordering matters: the in-page native probe uses the installed shim.
// This does not qualify the native shell's separate pre-load server discovery.
const main = sources.get(entry);
assert.ok(main.indexOf('installFamilyFrontend()') < main.indexOf('startNativeApp()'));
assert.ok(main.indexOf('startNativeApp()') < main.indexOf('createRoot('));
for (const file of ['client/src/integrations/family/realtimeBridge.ts', 'client/src/integrations/family/filePreview.ts', 'family-backend/src/data/supabase/calendarFeed.ts'])
  assert.ok(paths.has(file), 'Review a changed Family runtime import boundary: ' + file);
const reviewPath = 'docs/family-integration/baseline-network-traces.json';
const review = JSON.parse(readFileSync(path.join(root, reviewPath), 'utf8'));
assert.equal(review.format, 'family-baseline-network-traces-v1');
const declarations = [];
for (const [file, sf] of parsed) {
  const rows = networkDeclarations(ts, sf);
  if (!rows.length) continue;
  const witness = review.files[file];
  assert.ok(witness, 'Unreviewed direct network file: ' + file);
  assert.equal(witness.sha256, sha(sources.get(file)), 'Reviewed direct network source changed: ' + file);
  for (const row of rows) declarations.push({ file, ...row,
    surface: file.includes('/legacy/') ? 'retained_legacy_adapter' : file.startsWith('family-backend/') ? 'family_backend' : 'current_source',
    potential_import_path: paths.get(file) ?? null, review: witness.group,
  });
}
assert.deepEqual(Object.keys(review.files).sort(), [...new Set(declarations.map(r => r.file))].sort(), 'Remove obsolete review files');
for (const witness of Object.values(review.files)) assert.ok(review.groups[witness.group], 'Unknown review group');
for (const anchor of review.anchors) {
  const source = readFileSync(path.join(root, anchor.file), 'utf8');
  assert.equal(sha(source), anchor.sha256, 'Runtime review source changed: ' + anchor.file);
  assert.ok(source.includes(anchor.text), 'Missing runtime anchor');
}
const count = key => Object.fromEntries([...new Set(declarations.map(r => r[key]))].sort().map(k => [k, declarations.filter(r => r[key] === k).length]));
const result = {
  format: 'family-baseline-network-inventory-v1', review_path: reviewPath,
  scope: 'Syntactic direct fetch and WebSocket/EventSource/XMLHttpRequest constructors in tracked client and Supabase data modules, including dormant branches and locally shadowed names. Import paths include literal dynamic imports, not proof of function or feature execution. Excludes aliases, arbitrary object/dependency fetch methods, SDK/native internals and other entry points; runtime reviews and existing adapter tests qualify those boundaries separately.',
  summary: { direct_declarations: declarations.length, source_files: Object.keys(review.files).length, operations: count('operation'), surfaces: count('surface'), groups: count('review'), declarations_with_potential_main_import_path: declarations.filter(r => r.potential_import_path).length },
  groups: review.groups, runtime_review: review.runtime_review, declarations,
};
const output = path.join(root, 'docs/family-integration/baseline-network.json'), body = JSON.stringify(result, null, 2) + '\n';
if (check) assert.equal(readFileSync(output, 'utf8'), body, 'Regenerate baseline network inventory');
else writeFileSync(output, body);
console.log(JSON.stringify(result.summary));

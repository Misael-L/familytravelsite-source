import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { networkDeclarations } from './source-network-declarations.mjs';
const ts = createRequire(import.meta.url)('typescript');
function read(source) {
  return networkDeclarations(ts, ts.createSourceFile('fixture.ts', source, ts.ScriptTarget.Latest, true));
}
test('includes direct globals, explicit browser globals and literal element access', () => {
  const rows = read(`fetch('/api/x'); window.fetch(url, opts); globalThis['fetch'](other); self.fetch(next);`);
  assert.deepEqual(rows.map(r => r.operation), ['fetch', 'fetch', 'fetch', 'fetch']);
  assert.equal(rows[1].destination_expression, 'url');
  assert.equal(rows[1].options_expression, 'opts');
});
test('includes socket, event and XHR constructors but not same-named method calls', () => {
  assert.deepEqual(read('new WebSocket(url); new window.EventSource(url); new globalThis.XMLHttpRequest(); obj.fetch(url);').map(r => r.operation), ['WebSocket', 'EventSource', 'XMLHttpRequest']);
});
test('does not treat comments, strings or delegated object methods as direct calls', () => {
  assert.deepEqual(read(`// fetch('/api/not-a-call')\nconst s="new WebSocket(url)"; deps.fetch(url); store.fetch(); obj['fetch'](url);`), []);
});
test('retains dynamic destinations, options, nested branches and source lines', () => {
  const [row] = read('function load(url) {\n if (false) return (fetch)(url, { signal });\n}');
  assert.equal(row.line, 2);
  assert.equal(row.destination_expression, 'url');
  assert.equal(row.options_expression, '{ signal }');
});
test('does not claim global binding or runtime execution for a shadowed name', () => {
  const [row] = read('function example(fetch) { return fetch(url); }');
  assert.equal(row.operation, 'fetch');
  assert.equal(row.expression, 'fetch');
  // Binding, reachability and branch review are deliberately separate witnesses.
  assert.equal('runtime_reachable' in row, false);
});

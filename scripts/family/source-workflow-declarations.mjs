import assert from 'node:assert/strict';

/** An API property may contain multiple request branches. Require each branch to
 * be named explicitly instead of silently choosing one or accepting extras. */
export function checkedDeclarationVariants(rows, variants) {
  if (variants === undefined) {
    assert.equal(rows.length, 1, 'Exact current API declaration required');
    return rows;
  }
  assert.ok(Array.isArray(variants) && variants.length > 1, 'Multiple explicit request variants required');
  assert.equal(rows.length, variants.length, 'Reviewed declaration variant count changed');
  const matchedRows = new Set();
  const keys = variants.map(v => {
    const transportSpecified = Object.hasOwn(v, 'via');
    const locationSpecified = Object.hasOwn(v, 'line');
    const shape = ['method', 'route_expression', 'symbol'];
    if (transportSpecified) shape.push('via');
    if (locationSpecified) shape.push('line');
    assert.deepEqual(Object.keys(v).sort(), shape.sort());
    if (transportSpecified) assert.ok(['api_client', 'multipart'].includes(v.via), 'Unknown request transport');
    if (locationSpecified) assert.ok(Number.isSafeInteger(v.line) && v.line > 0, 'Invalid source call line');
    assert.ok(typeof v.method === 'string' && typeof v.route_expression === 'string');
    const matches = rows.filter(r => r.symbol === v.symbol && r.method === v.method
      && r.route_expression === v.route_expression
      && (!locationSpecified || r.line === v.line)
      && (!transportSpecified || (r.via ?? 'api_client') === v.via));
    assert.equal(matches.length, 1, 'Exact request variant required');
    matchedRows.add(matches[0]);
    return JSON.stringify([v.symbol, v.method, v.route_expression, transportSpecified ? v.via : null,
      locationSpecified ? v.line : null]);
  });
  assert.equal(new Set(keys).size, variants.length, 'Duplicate request variant refused');
  assert.equal(matchedRows.size, rows.length, 'Each request branch must be reviewed exactly once');
  return rows;
}

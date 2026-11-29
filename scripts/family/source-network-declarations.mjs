/** Syntactic direct network calls, never an executed or exhaustive call graph. */
export function networkDeclarations(ts, sf) {
  const rows = [];
  function kind(expression, constructor) {
    if (ts.isParenthesizedExpression(expression)) return kind(expression.expression, constructor);
    const name = ts.isIdentifier(expression) ? expression.text
      : ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression)
        && ['window', 'globalThis', 'self'].includes(expression.expression.text) ? expression.name.text
        : ts.isElementAccessExpression(expression) && ts.isIdentifier(expression.expression)
          && ['window', 'globalThis', 'self'].includes(expression.expression.text)
          && expression.argumentExpression && ts.isStringLiteralLike(expression.argumentExpression)
          ? expression.argumentExpression.text : null;
    if (!constructor && name === 'fetch') return 'fetch';
    if (constructor && ['WebSocket', 'EventSource', 'XMLHttpRequest'].includes(name)) return name;
    return null;
  }
  function visit(node) {
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const operation = kind(node.expression, ts.isNewExpression(node));
      if (operation) rows.push({
        line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
        operation, expression: node.expression.getText(sf),
        destination_expression: node.arguments?.[0]?.getText(sf) ?? null,
        options_expression: node.arguments?.[1]?.getText(sf) ?? null,
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  return rows;
}

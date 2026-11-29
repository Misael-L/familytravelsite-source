/** Resolve source-bound immutable request-client aliases without evaluating code.
 * The caller supplies reviewed import/client declarations. TypeScript binding
 * distinguishes lexical shadowing; names alone never grant client identity.
 */
export function requestClientAlias(ts, checker, trustedDeclarations) {
  return function isClient(expression, trail = new Set()) {
    while (expression && (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression)
      || ts.isSatisfiesExpression(expression) || ts.isNonNullExpression(expression))) expression = expression.expression;
    if (!expression || !ts.isIdentifier(expression) || trail.size >= 8) return false;
    const declarations = checker.getSymbolAtLocation(expression)?.declarations;
    if (declarations?.length !== 1) return false;
    const [declaration] = declarations;
    if (trustedDeclarations.has(declaration)) return true;
    if (trail.has(declaration) || !ts.isVariableDeclaration(declaration)
      || !ts.isIdentifier(declaration.name) || !declaration.initializer
      || !(declaration.parent.flags & ts.NodeFlags.Const)) return false;
    return isClient(declaration.initializer, new Set([...trail, declaration]));
  };
}

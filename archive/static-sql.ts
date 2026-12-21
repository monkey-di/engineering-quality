import ts from 'typescript';

function initializer(node: ts.Identifier, checker: ts.TypeChecker) {
  const symbol = checker.getSymbolAtLocation(node);
  const declaration =
    symbol &&
    (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).valueDeclaration;
  if (
    declaration &&
    ts.isVariableDeclaration(declaration) &&
    declaration.initializer &&
    declaration.parent.flags & ts.NodeFlags.Const
  )
    return declaration.initializer;
  throw Error('dynamic SQL');
}

// Поддерживаем только статический текст запроса. Параметры передаются отдельно в pg.
export function texts(node: ts.Expression, checker: ts.TypeChecker): string[] {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isIdentifier(node)) return texts(initializer(node, checker), checker);
  if (ts.isConditionalExpression(node))
    return [...texts(node.whenTrue, checker), ...texts(node.whenFalse, checker)];
  if (ts.isTemplateExpression(node))
    return [
      node.head.text +
        node.templateSpans.map((s) => constant(s.expression, checker) + s.literal.text).join(''),
    ];
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken)
    return [constant(node.left, checker) + constant(node.right, checker)];
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === 'replace' &&
    node.arguments.length === 2
  )
    return [
      constant(node.expression.expression, checker).replace(
        constant(node.arguments[0]!, checker),
        constant(node.arguments[1]!, checker),
      ),
    ];
  throw Error('dynamic SQL');
}
function constant(node: ts.Expression, checker: ts.TypeChecker) {
  const values = texts(node, checker);
  if (values.length !== 1) throw Error('dynamic SQL fragment');
  return values[0]!;
}

// Не разбираем произвольный PostgreSQL. Неподдерживаемые формы требуют разбора владельцем.
export function targets(sql: string) {
  const result: string[] = [];

  const normalized = sql
    .replace(/'(?:''|[^'])*'/g, "''")
    .toLowerCase()
    .trim();
  if (
    /;|--|\/\*|\$\w*\$|\b(?:copy|truncate|merge|execute|call|alter|drop|create|grant|revoke)\b/.test(
      normalized,
    ) ||
    !/^(?:select|with|insert|update|delete|begin|commit|rollback|savepoint)\b/.test(normalized)
  )
    throw Error('unsupported SQL');
  for (const match of normalized.matchAll(/\b(insert|update|delete)\b/g)) {
    const before = normalized.slice(0, match.index).trimEnd();
    if (match[1] === 'update' && /\b(?:for(?: no key)?|do)$/.test(before)) continue;
    const statement = normalized.slice(match.index);
    const table =
      /^(?:insert\s+into|update|delete\s+from)\s+(?:only\s+)?(?:"?public"?\s*\.\s*)?"?(\w+)"?(?=\s|\(|$)(?!\s*\.)/.exec(
        statement,
      )?.[1];
    if (!table) throw Error('unsupported SQL target');
    result.push(table);
  }
  return result;
}

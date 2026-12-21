import ts from 'typescript';
import { findProp, NodeTypes, type ElementNode, type DirectiveNode } from '@vue/compiler-core';
type Loop = { names: string[]; key: string; index: string };
function binding(node: ElementNode, name: string) {
  const prop = findProp(node, name, true);
  return prop?.type === NodeTypes.DIRECTIVE ? (prop.exp?.loc.source ?? '') : '';
}
function expression(source: string) {
  return ts.createSourceFile('binding.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}
function references(node: ts.Node, names: string[]): boolean {
  if (ts.isIdentifier(node)) return names.includes(node.text);
  if (ts.isPropertyAccessExpression(node)) return references(node.expression, names);
  return !!ts.forEachChild(node, (child) => references(child, names));
}
export function sharedInput(arrays: Set<string>, loop: Loop, node: ElementNode, prop: DirectiveNode, value: string) {
  const model = prop.name === 'model';
  if (!model && !(prop.name === 'on' && /^(input|change|update:.+)$/.test(prop.arg?.loc.source ?? '')))
    return false;
  const targets: ts.Node[] = [];
  function assignments(n: ts.Node) {
    if (
      ts.isBinaryExpression(n) &&
      n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      n.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    )
      targets.push(n.left);
    ts.forEachChild(n, assignments);
  }
  if (model) targets.push(expression(value));
  else assignments(expression(value));
  if (!targets.length) return false;
  const stable = (target: ts.Node) =>
    references(target, loop.names) && (!loop.index || !references(target, [loop.index]));
  if (!stable(expression(loop.key))) return true;
  // В групповом выборе варианты различаются по значению.
  if (
    model &&
    node.tag === 'input' &&
    node.props.some(
      (p) =>
        p.type === NodeTypes.ATTRIBUTE &&
        p.name === 'type' &&
        (p.value?.content === 'radio' || (p.value?.content === 'checkbox' && arrays.has(value))),
    ) &&
    stable(expression(binding(node, 'value')))
  )
    return false;
  return targets.some((target) => !stable(target));
}

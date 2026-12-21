import Ajv from 'ajv';
type Operation = { operationId: string; body: object };
type Shape = {
  type?: string;
  properties?: Record<string, Shape>;
  items?: Shape;
  anyOf?: Shape[];
  oneOf?: Shape[];
  allOf?: Shape[];
};
type Mutation = { rule: string; target: string; field: string; body: object; value: unknown };
export function* leaves(schema: Shape, path: string[] = []): Generator<[string[], Shape]> {
  for (const child of [...(schema.anyOf ?? []), ...(schema.oneOf ?? []), ...(schema.allOf ?? [])])
    yield* leaves(child, path);
  for (const [name, child] of Object.entries(schema.properties ?? {})) yield* leaves(child, [...path, name]);
  if (schema.items) yield* leaves(schema.items, [...path, '[]']);
  if (schema.type === 'integer' || schema.type === 'string') yield [path, schema];
}
function* positions(input: unknown, path: string[], prefix: string[] = []): Generator<string[]> {
  if (!path.length) {
    yield prefix;
    return;
  }
  if (!input || typeof input !== 'object') return;
  const [field, ...rest] = path;
  const names = field === '[]' ? Object.keys(input) : [field!];
  for (const name of names)
    if (Object.hasOwn(input, name)) yield* positions(Reflect.get(input, name), rest, [...prefix, name]);
}
export function changed(input: object, keys: string[], value: unknown) {
  const copy = structuredClone(input);
  let parent = copy;
  for (const key of keys.slice(0, -1)) parent = Reflect.get(parent, key);
  Reflect.set(parent, keys.at(-1)!, value);
  return copy;
}
const ajv = new Ajv({ strict: false });
export function probes(op: Operation) {
  const schema: Shape = JSON.parse(JSON.stringify(op.body));
  const list = [];
  for (const [path, leaf] of leaves(schema)) {
    const name = path.join('.').replaceAll('.[]', '[]');
    const value = leaf.type === 'string' ? 'А\u0000Б' : 2147483648;
    const rule = typeof value === 'string' ? 'nul' : 'range';
    list.push({
      rule,
      path,
      value,
      admitted: ajv.validate(leaf, value),
      target: rule + ':' + op.operationId + ':' + name,
    });
    if (leaf.type === 'integer' && /version$|^assignment$|^revision$/i.test(path.at(-1)!))
      list.push({
        rule: 'revision',
        admitted: true,
        path,
        value: 0,
        target: 'revision:' + op.operationId + ':' + name,
      });
  }
  return list;
}
export function mutations(input: object, op: Operation) {
  const found = new Map<string, Mutation>();
  const schema: object | boolean = op.body;
  const valid = ajv.compile(schema);
  for (const p of probes(op)) {
    for (const keys of positions(input, p.path)) {
      const original = keys.reduce(
        (v: unknown, k) => (v && typeof v === 'object' ? Reflect.get(v, k) : undefined),
        input,
      );
      if (typeof original !== typeof p.value) continue;
      const value = p.rule === 'revision' ? Number(original) + 1 : p.value;
      const body = changed(input, keys, value);
      if (!valid(body) || original === value) continue;
      found.set(p.target, { target: p.target, rule: p.rule, body, field: keys.join('.'), value });
      break;
    }
  }
  return [...found.values()];
}

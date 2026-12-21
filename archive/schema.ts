type Action = string;
type Review = { hash: string; blocks: Action[] };
export function compatible(applied: string[], candidate: string[], actions: Action[], rules: Record<string, Review>) {
  if (!applied.length || applied.some((row, i) => candidate[i] !== row)) return false;
  return candidate.slice(applied.length).every((row) => {
    const [name, hash] = row.split('|');
    const rule = rules[name!];
    return rule && rule.hash === hash && !actions.some((action) => rule.blocks.includes(action));
  });
}

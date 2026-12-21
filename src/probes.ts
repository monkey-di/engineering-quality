import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
export type Evidence = { path: string; title: string; line: number; ok: boolean };

export type Expand = (path: string, expression: string) => string[] | undefined;

// Каждый объявленный пример нужен целиком, включая варианты параметризованных прогонов.
function variants(path: string, expression: string, expand?: Expand) {
  const literal = /^'([^'\\]*)'\s*,/.exec(expression);
  if (literal) return [literal[1]!];
  const names = expand?.(path, expression);
  if (names?.length) return names;
  throw Error('Unregistered example ' + path + ' ' + expression.slice(0, 80));
}
export function probes(path: string, expand?: Expand) {
  const source = readFileSync(path, 'utf8');
  assert.doesNotMatch(source, /\btest\.(?:skip|only|todo|fixme|fail|skipIf|runIf)\s*\(/, path);
  const expected: Evidence[] = [];
  for (const match of source.matchAll(/(?<![\w.])(?:t\.)?test\(\s*/g)) {
    const line = source.slice(0, match.index).split('\n').length;
    for (const title of variants(path, source.slice(match.index + match[0].length), expand)) {
      expected.push({ path, line, title, ok: true });
    }
  }
  assert.ok(expected.length, path);
  return expected;
}
export function checkProbes(path: string, actual: Evidence[], expand?: Expand) {
  const key = (r: Evidence) => JSON.stringify([r.path, r.line, r.title, r.ok]);
  assert.deepEqual(actual.map(key).sort(), probes(path, expand).map(key).sort(), 'Wrong probes ' + path);
}

export function verifyRun(rows: Evidence[], files: string[], expand?: Expand) {
  assert(files.length > 0, 'Empty test selection');
  assert.deepEqual(
    [...new Set(rows.map((r) => r.path))].sort(),
    [...files].sort(),
    'Missing or extra test file',
  );
  for (const file of files)
    checkProbes(
      file,
      rows.filter((r) => r.path === file),
      expand,
    );
}

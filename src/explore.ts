import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

export class Recorder {
  private emit: (row: object) => void;
  private failures = 0;
  private samples = 0;
  constructor(emit: (row: object) => void) {
    this.emit = emit;
  }
  equal(rule: string, input: unknown, expected: unknown, actual: unknown, details: object = {}) {
    assert.notEqual(expected, undefined, rule);
    const ok = isDeepStrictEqual(expected, actual);
    this.samples++;
    if (!ok) this.failures++;
    this.emit({ ...details, rule, input, expected, actual: actual === undefined ? null : actual, ok });
  }
  get totals() {
    return { violations: this.failures, samples: this.samples };
  }
  complete() {
    assert(this.samples > 0, 'empty exploration');
    return this.failures;
  }
}

export function explore<T>(start: T, next: (s: T) => Map<string, T>, check: (s: T, name: string, after: T) => void) {
  const seen = new Set([JSON.stringify(start)]);
  const queue = [{ state: start, path: [] as string[] }];
  let edges = 0;
  for (const { state, path } of queue) {
    for (const [name, after] of next(state)) {
      edges++;
      try {
        check(state, name, after);
      } catch (cause) {
        throw new Error('counterexample ' + [...path, name].join(' → '), { cause });
      }
      const fingerprint = JSON.stringify(after);
      if (seen.has(fingerprint)) continue;
      seen.add(fingerprint);
      queue.push({ state: after, path: [...path, name] });
    }
  }
  return { states: seen.size, edges, depth: queue.at(-1)!.path.length };
}

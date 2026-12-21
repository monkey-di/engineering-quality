import fc from 'fast-check';
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

type Comparison = { expected: unknown; actual: unknown };
export class Recorder {
  private emit: (row: object) => void;
  readonly seed: number;
  private failures = 0;
  private samples = 0;
  constructor(emit: (row: object) => void, seed: number) {
    this.emit = emit;
    this.seed = seed;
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
  async property<T>(
    rule: string,
    arb: fc.Arbitrary<T>,
    observe: (value: T) => Promise<Comparison>,
    numRuns = 1000,
  ) {
    class Mismatch extends Error {}
    const result = await fc.check(
      fc.asyncProperty(arb, async (value) => {
        const { expected, actual } = await observe(value);
        if (!isDeepStrictEqual(expected, actual)) throw new Mismatch();
      }),
      { seed: this.seed, numRuns, interruptAfterTimeLimit: 15000, markInterruptAsFailure: true },
    );
    if (result.errorInstance && !(result.errorInstance instanceof Mismatch)) throw result.errorInstance;
    assert(!result.interrupted, 'time limit: ' + rule);
    const details = { runs: result.numRuns, shrinks: result.numShrinks, path: result.counterexamplePath };
    if (!result.failed) {
      assert.equal(result.numRuns, numRuns);
      this.equal(rule, null, true, true, details);
      return;
    }
    assert(result.counterexample);
    const [input] = result.counterexample;
    const { expected, actual } = await observe(input);
    assert(!isDeepStrictEqual(expected, actual), 'unstable observation: ' + rule);
    this.equal(rule, input, expected, actual, details);
  }
}

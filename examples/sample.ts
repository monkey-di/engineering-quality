import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explore, Recorder } from '../src/explore.ts';

test('Счётчик от нуля до двух', () => {
  const graph = explore<number>(0, n => new Map([
    ['прибавить', Math.min(n + 1, 2)],
    ['сбросить', 0],
  ]), (_, action, value) => {
    assert(value >= 0 && value <= 2);
    if (action === 'сбросить') assert.equal(value, 0);
  });
  assert.deepEqual(graph, { states: 3, edges: 6, depth: 2 });
});

test('Сумма не меняется при перестановке', () => {
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const rows: object[] = [];
  const recorder = new Recorder(row => rows.push(row));
  for (const xs of [[0], [3, -2], [1, 7, 2]]) {
    recorder.equal('перестановка', xs, sum(xs), sum(xs.toReversed()));
  }
  assert.equal(recorder.complete(), 0, JSON.stringify(rows));
  assert.equal(recorder.totals.samples, 3);
});

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { checkProbes, type Expand } from './probes.ts';

const read = (path: string) => readFileSync(path, 'utf8');
const hash = (source: string) => createHash('sha256').update(source).digest('hex');
type Position = { line: number; column: number };
type Mutant = {
  id: string;
  status: string;
  statusReason?: string;
  mutatorName: string;
  replacement: string;
  location: { start: Position; end: Position };
  killedBy?: string[];
};
type Report = {
  framework: { name: string; version: string };
  config: Record<string, unknown>;
  thresholds: { break: number };
  files: Record<string, { source: string; mutants: Mutant[] }>;
  testFiles: Record<
    string,
    { source: string; tests: { id: string; name: string; location: { start: Position } }[] }
  >;
};

export type Policy = {
  files: string[];
  tests: string[];
  version: string;
  config: Record<string, unknown>;
  reviewed?: Record<string, string[]>;
  expand?: Expand;
};

function verifyTests(report: Report, policy: Policy) {
  const tests = new Set<string>();
  assert.deepEqual(Object.keys(report.testFiles).sort(), [...policy.tests].sort());
  for (const [path, file] of Object.entries(report.testFiles)) {
    assert.equal(file.source, read(path), path);
    checkProbes(
      path,
      file.tests.map(({ id, name, location }) => {
        assert(!tests.has(id), id);
        tests.add(id);
        return { path, title: name, line: location.start.line, ok: true };
      }),
      policy.expand,
    );
  }
  assert(tests.size);
  return tests;
}
function verifyConfig(report: Report, { config, version, files }: Policy) {
  assert.equal(report.framework.name, 'StrykerJS');
  assert.equal(report.framework.version, version);
  assert(report.thresholds.break >= 95);
  assert.deepEqual(report.thresholds, config.thresholds);
  for (const [key, value] of Object.entries(config)) assert.deepEqual(report.config[key], value, key);
  for (const key of ['incremental', 'ignoreStatic', 'dryRunOnly'])
    assert.equal(report.config[key], false, key);
  assert.deepEqual(report.config.mutator, { plugins: null, excludedMutations: [] });
  assert.deepEqual(report.config.testFiles, []);
  assert.deepEqual(Object.keys(report.files).sort(), [...files].sort());
}

export function validateMutations(path: string, policy: Policy, log?: string) {
  const source = read(path);
  const report: Report = JSON.parse(source);
  verifyConfig(report, policy);
  const tests = verifyTests(report, policy);
  const ids = new Set<string>();
  const pending: string[] = [];
  let survived = 0;
  for (const [file, { mutants, source }] of Object.entries(report.files)) {
    assert.equal(source, read(file), file);
    assert(mutants.length, file);
    const exceptions = new Set(policy.reviewed?.[hash(source)]);
    for (const {
      id,
      status,
      statusReason,
      mutatorName,
      replacement,
      location: { start },
      killedBy,
    } of mutants) {
      assert(!ids.has(id), id);
      ids.add(id);
      if (status === 'Killed') {
        assert(killedBy?.length && killedBy.every((key) => tests.has(key)), file + ' ' + id);
        // Vitest может завершить тест по своему таймеру раньше Stryker.
        assert(statusReason && statusReason.trim(), 'Missing failure reason ' + file + ' ' + id);
        assert.doesNotMatch(
          statusReason,
          /(?:test|hook) timed out in \d+ms/i,
          'Vitest timeout ' + file + ' ' + id,
        );
        continue;
      }
      const change = status + ' ' + start.line + ':' + start.column + ' ' + mutatorName + ' ' + replacement;
      if (!exceptions.delete(change)) pending.push(file + ' ' + change);
      if (status === 'Survived') survived++;
    }
  }
  assert.deepEqual(pending, [], 'Мутации требуют разбора\n' + pending.join('\n'));
  assert(ids.size && 100 * (ids.size - survived) >= ids.size * report.thresholds.break, 'Mutation score');
  const seal = 'StrykerJS ' + ids.size + ' ' + hash(source);
  if (log !== undefined) {
    assert(log.includes('with ' + ids.size + ' mutant(s)'));
    assert(log.includes('Ran ' + tests.size + ' tests'));
    assert(log.includes(seal));
  }
  return seal;
}

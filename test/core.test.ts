import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { explore, Recorder } from '../src/explore.ts';
import { checkRun, inputs, manifest, modeOf, plan } from '../src/verification.ts';
import { probes, verifyRun } from '../src/probes.ts';
import { encode, fingerprint, validate, plan as qualityPlan } from '../src/quality.ts';
import { validateMutations } from '../src/mutations.ts';

function fixture(t: TestContext) {
  const dir = mkdtempSync('test/sample-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('Планы включают подготовку и итоговую проверку', () => {
  for (const mode of ['critical', 'browser', 'load', 'release']) {
    const names = plan(modeOf(mode));
    assert.equal(names[0], 'prepare');
    assert.equal(names.at(-1), 'validate');
    assert.equal(new Set(names).size, names.length);
  }
  assert.throws(() => modeOf('unknown'));
});

test('Даже успешный протокол теряет силу после изменения входов', t => {
  const dir = fixture(t);
  const scope = { cwd: dir, files: ['config'] };
  writeFileSync(dir + '/config', 'first');
  writeFileSync(dir + '/checks.sha256', 'sample');
  const run = {
    mode: 'load', version: 'v1', passed: true, ms: 4, missing: [],
    inputs: inputs('load', 'v1', scope), manifest: manifest(dir),
    stages: ['prepare', 'load', 'repeat', 'validate'].map(name => ({ name, ms: 1, code: 0 })),
  };
  function check() {
    writeFileSync(dir + '/run.json', JSON.stringify(run));
    checkRun(dir, 'load', 'v1', scope);
  }
  check();
  run.stages.reverse();
  assert.throws(check, /Wrong stages/);
  run.stages.reverse();
  run.stages[1]!.code = 1;
  assert.throws(check, /load/);
  run.stages[1]!.code = 0;
  writeFileSync(dir + '/checks.sha256', 'changed');
  assert.throws(check, /Wrong evidence/);
  writeFileSync(dir + '/config', 'second');
  assert.throws(check, /Inputs changed/);
});

test('Все варианты обязательны, порядок не важен', t => {
  const path = fixture(t) + '/cases.ts';
  writeFileSync(path, 'test(label, fn)');
  const expand = () => ['left', 'right'];
  const rows = expand().map(title => ({ path, line: 1, title, ok: true }));
  const check = (items = rows) => verifyRun(items, [path], expand);
  check(rows.toReversed());
  assert.throws(() => check([rows[0]!, rows[0]!]));
  assert.throws(() => check(rows.slice(1)));
  assert.throws(() => probes(path), /Unregistered/);
  writeFileSync(path, "test('a', fn)\ntest.skip('b', fn)");
  assert.throws(() => probes(path));
});

test('Повторное использование учитывает содержимое, срок и состав примеров', () => {
  const path = 'examples/sample.ts';
  const key = fingerprint('unit', [path]);
  assert.notEqual(key, fingerprint('unit', [path], () => Buffer.from('other')));
  const result = { job: 'unit', key, rows: probes(path), passed: true, time: Date.now() - 1000 };
  const check = (data: string, ttl?: number) => validate(data, 'unit', key, [path], ttl);
  check(encode(result));
  assert.throws(() => check(encode(result), 1), /Stale/);
  assert.throws(() => check(encode(result).replace('true', 'false')));
  assert.throws(() => check(encode({ ...result, rows: result.rows.slice(1) })), /Wrong probes/);
});

test('Обход проверяет и переходы в уже посещённые состояния', () => {
  assert.throws(() => explore<number>(0, n => new Map([['flip', 1 - n]]),
    (_, __, after) => assert.equal(after, 1)), /flip → flip/);
  const rows: object[] = [];
  const recorder = new Recorder(row => rows.push(row));
  assert.throws(() => recorder.complete());
  recorder.equal('обратимость', 1, 1, 2);
  assert.equal(recorder.complete(), 1);
  assert.equal(rows.length, 1);
});

test('Мутант требует известного теста и причины отказа', t => {
  const dir = fixture(t);
  const file = dir + '/f.ts';
  const sample = dir + '/case.ts';
  const source = 'export const one = 1';
  const code = "test('one', fn)";
  writeFileSync(file, source);
  writeFileSync(sample, code);
  const config = {
    thresholds: { break: 95 }, dryRunOnly: false, incremental: false, ignoreStatic: false,
    mutator: { plugins: null, excludedMutations: [] }, testFiles: [],
  };
  const location = { start: { line: 1, column: 19 }, end: { line: 1, column: 20 } };
  const mutant = {
    id: 'm', status: 'Killed', killedBy: ['t'], statusReason: 'assertion failed',
    location, mutatorName: 'Number', replacement: '0',
  };
  const report = {
    framework: { name: 'StrykerJS', version: 'sample' }, config, thresholds: config.thresholds,
    files: { [file]: { source, mutants: [mutant] } },
    testFiles: { [sample]: { source: code, tests: [{ id: 't', name: 'one', location }] } },
  };
  const check = () => {
    writeFileSync(dir + '/report.json', JSON.stringify(report));
    return validateMutations(dir + '/report.json', { files: [file], tests: [sample], version: 'sample', config });
  };
  assert.match(check(), /^StrykerJS 1 /);
  mutant.killedBy = ['unknown'];
  assert.throws(check);
  mutant.killedBy = ['t'];
  mutant.statusReason = 'Test timed out in 500ms';
  assert.throws(check, /Vitest timeout/);
  mutant.status = 'Survived';
  assert.throws(check, /Мутации требуют разбора/);
});

test('План объединяет области, а неизвестный путь расширяет проверку', () => {
  assert.deepEqual(qualityPlan(['docs/guide.md']), { local: [], ci: ['leaks'] });
  const paths = ['client/ui.ts', 'service/core/rule.ts', 'schema/init.sql', 'adapter/read.py', 'checks/test.ts'];
  const mixed = qualityPlan(paths);
  assert.deepEqual(mixed.local, ['types', 'unit', 'model', 'adapter', 'quality']);
  assert.deepEqual(mixed, qualityPlan(paths.toReversed()));
  assert(mixed.ci.includes('smoke'));
  assert(!mixed.ci.includes('mutation'));
  for (const extended of [true, false]) {
    const broad = qualityPlan(['unknown.ext'], extended);
    assert.deepEqual(broad, qualityPlan([...paths, 'unknown.ext'], extended));
    assert(broad.ci.includes('contracts'));
    assert.equal(broad.ci.includes('mutation'), extended);
    for (const path of paths) {
      const single = qualityPlan([path], extended);
      assert(single.ci.every(job => broad.ci.includes(job)));
      assert(single.local.every(job => broad.local.includes(job)));
    }
  }
});

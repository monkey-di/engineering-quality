import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { verifyRun, type Evidence } from '../src/probes.ts';
import { fingerprint, encode, validate } from '../src/quality.ts';

const files = ['examples/sample.ts'];
const paths = [...files, 'src/explore.ts', 'src/evidence.ts', 'src/probes.ts', 'src/quality.ts'];
const key = fingerprint('sample', paths);
const output = execFileSync(process.execPath, [
  '--test', '--test-reporter=./src/evidence.ts', ...files,
], { encoding: 'utf8' });
const rows: Evidence[] = output.trim().split('\n').map(line => JSON.parse(line));
verifyRun(rows, files);
for (const row of rows) console.log('Пройдено:', row.title);
const data = encode({ job: 'sample', key, rows, passed: true, time: Date.now() });
validate(data, 'sample', fingerprint('sample', paths), files, 60_000);
assert.throws(() => verifyRun(rows.slice(1), files), /Wrong probes/);
console.log('Протокол проверен. Пропуск одного примера обнаружен.');

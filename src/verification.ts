import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const browser = ['control', 'e2e', 'restart', 'labels', 'health', 'evidence'];
const load = ['load', 'repeat'];
export const stages = {
  critical: [
    'leaks',
    'check',
    'imports',
    'model',
    'integration',
    'build',
    'contracts',
    'parser',
    'bridge',
    'semgrep',
    'config',
    'npm-audit',
    'pip-audit',
    'quality',
    'mutation',
  ],
  browser: [...browser, 'webkit'],
  load,
  release: [
    'install',
    'maintenance',
    'worker-role',
    'imports',
    'check',
    'test:integration',
    'test:upgrade',
    'test:model',
    'build',
    'security',
    'recovery',
    ...browser,
    'restore',
    'webkit',
    'mutation',
    'upgrade',
    'parser',
    'bridge',
    'audit-parser',
    'semgrep',
    'trivy',
    'alerts',
    'scan',
    ...load,
  ],
};
export type Mode = keyof typeof stages;
export function modeOf(value?: string): Mode {
  assert(
    value === 'critical' || value === 'browser' || value === 'load' || value === 'release',
    'Unknown mode',
  );
  return value;
}
export type Inputs = { cwd: string; files: string[] };
export function inputs(mode: Mode, version: string, { cwd, files }: Inputs) {
  modeOf(mode);
  assert(version.length, 'Empty version');
  const hash = createHash('sha256').update(version);
  if (mode === 'critical') {
    // Одинаковое дерево может иметь разную историю проверяемых коммитов.
    hash.update(execFileSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd }));
  }
  for (const path of [...files].sort()) {
    assert(lstatSync(join(cwd, path)).isFile(), path);
    hash
      .update(path)
      .update('\0')
      .update(
        createHash('sha256')
          .update(readFileSync(join(cwd, path)))
          .digest(),
      );
  }
  return hash.digest('hex');
}
export function plan(mode: Mode) {
  return ['prepare', ...stages[mode], 'validate'];
}
export type Timing = { name: string; ms: number; code: number };
export function manifest(dir: string) {
  return createHash('sha256')
    .update(readFileSync(join(dir, 'checks.sha256')))
    .digest('hex');
}
export function checkRun(dir: string, mode: Mode, version: string, scope: Inputs) {
  const run = JSON.parse(readFileSync(join(dir, 'run.json'), 'utf8'));
  assert.equal(run.mode, mode, 'Wrong mode');
  assert.equal(run.version, version, 'Source changed');
  assert.equal(run.passed, true, 'Incomplete verification');
  assert.equal(run.inputs, inputs(mode, version, scope), 'Inputs changed');
  assert.deepEqual(run.missing, []);
  assert.equal(run.error, undefined);
  assert.deepEqual(
    run.stages.map((s: Timing) => s.name),
    plan(mode),
    'Wrong stages',
  );
  assert(Number.isSafeInteger(run.ms) && run.ms >= 0);
  for (const { name, ms, code } of run.stages) {
    assert(Number.isSafeInteger(ms) && ms >= 0 && ms <= run.ms && code === 0, name);
  }
  assert.equal(run.manifest, manifest(dir), 'Wrong evidence');
}

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { verifyRun, type Evidence, type Expand } from './probes.ts';

const digest = (s: string) => createHash('sha256').update(s).digest('hex');
export function fingerprint(job: string, paths: string[], content: (file: string) => Buffer = readFileSync) {
  const hash = createHash('sha256').update(
    JSON.stringify([job, process.version, process.platform, process.arch]),
  );
  for (const path of [...paths].sort()) {
    hash
      .update(path)
      .update('\0')
      .update(createHash('sha256').update(content(path)).digest());
  }
  return hash.digest('hex');
}
type Result = { job: string; key: string; passed: boolean; rows: Evidence[]; time: number };
export function validate(data: string, job: string, key: string, files: string[], ttl = Infinity, expand?: Expand) {
  const { result, checksum }: { result: Result; checksum: string } = JSON.parse(data);
  assert.equal(digest(JSON.stringify(result)), checksum);
  assert.equal(result.job, job);
  assert.equal(result.key, key);
  assert.equal(result.passed, true);
  const age = Date.now() - result.time;
  assert(Number.isSafeInteger(result.time) && age >= 0 && age <= ttl, 'Stale result');
  if (files.length) verifyRun(result.rows, files, expand);
  else assert.deepEqual(result.rows, []);
}
export function encode(result: Result) {
  return JSON.stringify({ result, checksum: digest(JSON.stringify(result)) });
}

// Пример разметки путей для условного проекта.
function impact(files: string[], extended: boolean) {
  const relevant = files.filter(path => !/^(?:docs\/.*\.md|README\.md)$/.test(path));
  const client = /^client\//;
  const service = /^service\//;
  const adapter = /^adapter\//;
  const schema = /^schema\//;
  const checks = /^checks\//;
  const known = [client, service, adapter, schema];
  if (!extended) known.push(checks);
  const broad = relevant.some(path => !known.some(area => area.test(path)));
  const any = (area: RegExp) => relevant.some(path => area.test(path));
  const server = broad || any(service) || any(schema);
  const external = broad || any(adapter);
  return {
    code: relevant.some(path => !adapter.test(path)),
    server,
    external,
    bridge: external || any(schema) || (extended && server),
    broad,
    quality: broad || any(checks),
    mutate: broad || any(/^service\/core\//),
    security: relevant.length > 0,
  };
}

export function plan(files: string[], extended = false) {
  const { code, server, external, bridge, broad, quality, mutate, security } = impact(files, extended);
  const local = [
    ...(code ? ['types', 'unit'] : []),
    ...(server ? ['model'] : []),
    ...(external ? ['adapter'] : []),
    ...(quality ? ['quality'] : []),
  ];
  const source = extended ? ['check'] : ['types', 'architecture', 'unit'];
  const ci = [
    'leaks',
    ...(code ? [...source, 'build', 'imports'] : []),
    ...(server ? ['model', extended ? 'integration' : 'smoke'] : []),
    ...(bridge ? ['adapter', 'bridge', 'pip-audit'] : []),
    ...(security ? ['semgrep', 'npm-audit'] : []),
    ...(quality ? ['quality'] : []),
    ...(broad ? ['contracts', 'config'] : []),
    ...(extended && mutate ? ['mutation'] : []),
  ];
  return { local, ci };
}

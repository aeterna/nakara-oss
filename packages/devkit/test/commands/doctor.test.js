import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { run } from '../../src/commands/doctor.js';

const BIN = fileURLToPath(new URL('../../bin/fivem-devkit.js', import.meta.url));
const FINDING = {
  id: 'not-implemented',
  severity: 'info',
  message: 'doctor: checks arrive in Kit 0.3 lane E',
};

function cli(args) {
  return spawnSync(process.execPath, [BIN, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GITHUB_ACTIONS: '' },
  });
}

test('doctor run returns the not-implemented info contract', async () => {
  const result = await run({ cwd: process.cwd(), args: [], format: 'text' });
  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.findings, [FINDING]);
});

test('doctor CLI dispatches and prints the finding', () => {
  const out = cli(['doctor', '--format', 'text']);
  assert.equal(out.status, 0);
  assert.match(out.stdout, /doctor: checks arrive in Kit 0\.3 lane E/);
  assert.match(out.stdout, /doctor: 0 error\(s\), 0 warning\(s\)/);
  assert.equal(out.stderr, '');
});

test('doctor --format json prints a parseable findings array', () => {
  const out = cli(['doctor', '--format', 'json']);
  assert.equal(out.status, 0);
  const findings = JSON.parse(out.stdout);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].id, 'not-implemented');
  assert.equal(findings[0].severity, 'info');
  assert.equal(findings[0].message, 'doctor: checks arrive in Kit 0.3 lane E');
});

test('unknown command still errors', () => {
  const out = cli(['no-such-command']);
  assert.equal(out.status, 2);
  assert.match(out.stderr, /unknown command: no-such-command/);
});

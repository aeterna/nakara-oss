import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../../bin/fivem-devkit.js', import.meta.url));
const DIR = path.dirname(BIN);

function cli(args) {
  return spawnSync(process.execPath, [BIN, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GITHUB_ACTIONS: '' },
  });
}

test('doctor CLI reports a missing server.cfg in text and json', () => {
  const text = cli(['doctor', DIR, '--format', 'text']);
  assert.equal(text.status, 1);
  assert.match(text.stdout, /doctor\/server-cfg-missing/);
  assert.match(text.stdout, /doctor: 1 error\(s\), 0 warning\(s\)/);
  assert.equal(text.stderr, '');
  const json = cli(['doctor', DIR, '--format', 'json']);
  assert.equal(json.status, 1);
  const findings = JSON.parse(json.stdout);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].id, 'doctor/server-cfg-missing');
  assert.equal(findings[0].severity, 'error');
});

test('unknown command still errors', () => {
  const out = cli(['no-such-command']);
  assert.equal(out.status, 2);
  assert.match(out.stderr, /unknown command: no-such-command/);
});

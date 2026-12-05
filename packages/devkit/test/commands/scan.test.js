import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { run } from '../../src/commands/scan.js';

const BIN = fileURLToPath(new URL('../../bin/fivem-devkit.js', import.meta.url));
const FINDING = {
  id: 'not-implemented',
  severity: 'info',
  message: 'scan: checks arrive in Kit 0.3 lane I',
};

function cli(args, options = {}) {
  return spawnSync(process.execPath, [BIN, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GITHUB_ACTIONS: '' },
    ...options,
  });
}

function tempFolder(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'devkit-scan-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('scan run defaults to cwd and returns the not-implemented info contract', async (t) => {
  const dir = tempFolder(t);
  const result = await run({ cwd: dir, args: [], format: 'text' });
  assert.equal(result.exitCode, 0);
  assert.equal(result.notScanned, 0);
  assert.deepEqual(result.findings, [FINDING]);
});

test('scan CLI takes a folder and counts an .fxap fixture as not scanned', (t) => {
  const dir = tempFolder(t);
  mkdirSync(path.join(dir, 'escrow'));
  writeFileSync(path.join(dir, 'escrow', 'asset.fxap'), 'escrowed');
  const out = cli(['scan', dir, '--format', 'text']);
  assert.equal(out.status, 0);
  assert.match(out.stdout, /scan: checks arrive in Kit 0\.3 lane I/);
  assert.match(out.stdout, /1 file not scanned/);
});

test('scan CLI defaults to cwd when no folder is given', (t) => {
  const dir = tempFolder(t);
  writeFileSync(path.join(dir, 'asset.fxap'), 'escrowed');
  const out = cli(['scan', '--format', 'text'], { cwd: dir });
  assert.equal(out.status, 0);
  assert.match(out.stdout, /1 file not scanned/);
});

test('scan --format json keeps stdout parseable and reports not scanned on stderr', (t) => {
  const dir = tempFolder(t);
  writeFileSync(path.join(dir, 'asset.fxap'), 'escrowed');
  const out = cli(['scan', dir, '--format', 'json']);
  assert.equal(out.status, 0);
  const findings = JSON.parse(out.stdout);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].id, 'not-implemented');
  assert.equal(findings[0].severity, 'info');
  assert.equal(findings[0].message, 'scan: checks arrive in Kit 0.3 lane I');
  assert.match(out.stderr, /1 file not scanned/);
});

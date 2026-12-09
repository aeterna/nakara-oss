import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { run } from '../../src/commands/guard-migrate.js';
import { runSafety } from '../../src/safety/index.js';

const BIN = fileURLToPath(new URL('../../bin/fivem-devkit.js', import.meta.url));
const FIXTURES = fileURLToPath(new URL('../fixtures/guard-migrate', import.meta.url));

function cli(args, options = {}) {
  return spawnSync(process.execPath, [BIN, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GITHUB_ACTIONS: '' },
    ...options,
  });
}

function tempDir(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'devkit-gm-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('guard-migrate rewrites 0-param RegisterNetEvent, adds manifest script, keeps folder unchanged, and applies cleanly', async (t) => {
  const dir = path.join(FIXTURES, 'zero-param');
  const beforeManifest = readFileSync(path.join(dir, 'fxmanifest.lua'), 'utf8');
  const beforeMain = readFileSync(path.join(dir, 'server/main.lua'), 'utf8');

  const r1 = await run({ cwd: FIXTURES, args: ['zero-param'] });
  const r2 = await run({ cwd: FIXTURES, args: ['zero-param'] });
  assert.equal(r1.exitCode, 0);
  assert.equal(r1.diff, r2.diff);
  assert.deepEqual(r1.reported, []);
  assert.match(r1.diff, /^--- a\/fxmanifest\.lua/m);
  assert.match(r1.diff, /^\+\+\+ b\/fxmanifest\.lua/m);
  assert.match(r1.diff, /^\+server_script '@aeterna_core\/import\.lua'\n\+server_script '@aeterna_guard\/lib\/server\.lua'/m);
  assert.match(r1.diff, /^\+AeternaGuard\.event\('demo:ping', false, \{\}, function\(src\)/m);
  assert.equal(readFileSync(path.join(dir, 'fxmanifest.lua'), 'utf8'), beforeManifest);
  assert.equal(readFileSync(path.join(dir, 'server/main.lua'), 'utf8'), beforeMain);

  const copy = tempDir(t);
  cpSync(dir, copy, { recursive: true });
  const patchPath = path.join(tempDir(t), 'migrate.patch');
  const cliRes = cli(['guard-migrate', copy, '--patch', patchPath]);
  assert.equal(cliRes.status, 0);
  assert.equal(readFileSync(patchPath, 'utf8'), r1.diff);

  const apply = spawnSync('git', ['apply', patchPath], { cwd: copy, encoding: 'utf8' });
  assert.equal(apply.status, 0, apply.stderr);
  const findings = await runSafety({ cwd: copy, paths: [copy] });
  const errors = findings.filter((f) => f.severity === 'error');
  assert.deepEqual(errors, []);
});

test('guard-migrate rewrites 1-param RegisterServerEvent with TODO_SCHEMA_1 and adds only missing manifest line', async () => {
  const r = await run({ cwd: FIXTURES, args: ['one-param'] });
  assert.equal(r.exitCode, 0);
  assert.match(r.diff, /^\+server_script '@aeterna_core\/import\.lua'/m);
  assert.doesNotMatch(r.diff, /^\+server_script '@aeterna_guard\/lib\/server\.lua'/m);
  assert.match(r.diff, /^\+local TODO_SCHEMA_1 = nil -- guard-migrate: describe the payload of 'demo:give' \(aeterna_core § Validation\)/m);
  assert.match(r.diff, /^\+AeternaGuard\.event\('demo:give', TODO_SCHEMA_1, \{\}, function\(src, amount\)/m);
});

test('guard-migrate reports non-rewritable shapes in file:line order with empty diff', async () => {
  const r = await run({ cwd: FIXTURES, args: ['reported-shapes'] });
  assert.equal(r.exitCode, 0);
  assert.equal(r.diff, '');
  assert.equal(r.reported.length, 6);
  assert.deepEqual(r.reported.map((x) => x.line), [6, 7, 8, 9, 10, 12]);
  assert.match(r.reported[0].reason, /runtime/i);
  assert.match(r.reported[1].reason, /2\+|\.\.\./);
  assert.match(r.reported[2].reason, /2\+|\.\.\./);
  assert.match(r.reported[3].reason, /name/i);
  assert.match(r.reported[4].reason, /AddEventHandler/);
  assert.match(r.reported[5].reason, /AeternaGuard\.event/);
});

test('guard-migrate exits 0 with empty diff and nothing-to-migrate message when nothing applies', () => {
  const out = cli(['guard-migrate', path.join(FIXTURES, 'nothing')]);
  assert.equal(out.status, 0);
  assert.equal(out.stdout, '');
  assert.match(out.stderr, /nothing to migrate/i);
});

test('guard-migrate exits 2 when fxmanifest.lua is missing or --patch is inside the resource folder', (t) => {
  const noManifest = cli(['guard-migrate', path.join(FIXTURES, 'no-manifest')]);
  assert.equal(noManifest.status, 2);

  const copy = tempDir(t);
  cpSync(path.join(FIXTURES, 'zero-param'), copy, { recursive: true });
  const badPatch = cli(['guard-migrate', copy, '--patch', path.join(copy, 'out.patch')]);
  assert.equal(badPatch.status, 2);
});

test('guard-migrate reports shared-script registrations without rewriting them', async () => {
  const r = await run({ cwd: FIXTURES, args: ['shared-script'] });
  assert.equal(r.exitCode, 0);
  assert.equal(r.diff, '');
  assert.deepEqual(r.reported, [
    { file: 'shared/events.lua', line: 1, reason: 'shared script: move the handler to a server file' },
  ]);
});

test('guard-migrate reports handler body using outer src and rewrites field/for/nested-fn src', async () => {
  const r = await run({ cwd: FIXTURES, args: ['outer-src'] });
  assert.equal(r.exitCode, 0);
  assert.deepEqual(r.reported, [
    { file: 'server/main.lua', line: 1, reason: 'handler body uses src' },
  ]);
  assert.doesNotMatch(r.diff, /demo:outerSrc', false/);
  assert.match(r.diff, /^\+AeternaGuard\.event\('demo:fieldSrc', TODO_SCHEMA_1, \{\}, function\(src, data\)/m);
  assert.match(r.diff, /^\+AeternaGuard\.event\('demo:forSrc', false, \{\}, function\(src\)/m);
  assert.match(r.diff, /^\+AeternaGuard\.event\('demo:nestedFnSrc', false, \{\}, function\(src\)/m);
});

test('guard-migrate places TODO_SCHEMA_1 after a #! first line', async () => {
  const r = await run({ cwd: FIXTURES, args: ['shebang'] });
  assert.equal(r.exitCode, 0);
  assert.match(
    r.diff,
    /^\+\+\+ b\/server\/main\.lua\n@@ [^\n]+ @@\n #!\/usr\/bin\/env lua\n(?:-[^\n]*\n)*\+local TODO_SCHEMA_1 = nil[^\n]*\n\+AeternaGuard\.event\(/m,
  );
});

test('guard-migrate skips @aeterna_core/import.lua when already in shared_script', async () => {
  const r = await run({ cwd: FIXTURES, args: ['has-core-import'] });
  assert.equal(r.exitCode, 0);
  assert.doesNotMatch(r.diff, /^\+server_script '@aeterna_core\/import\.lua'/m);
  assert.match(r.diff, /^\+server_script '@aeterna_guard\/lib\/server\.lua'/m);
});

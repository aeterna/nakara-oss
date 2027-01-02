import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { run } from '../../src/commands/doctor.js';

const BIN = fileURLToPath(new URL('../../bin/fivem-devkit.js', import.meta.url));
const MANIFEST = "fx_version 'cerulean'\ngame 'gta5'\n";

function server(t, files) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'devkit-doctor-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  return dir;
}

function cfg(commands = []) {
  return ['onesync on', 'sv_scriptHookAllowed 0', ...commands].join('\n') + '\n';
}

const CASES = [
  ['server-cfg-missing', 'error', {}],
  ['onesync-off', 'warn', { 'server.cfg': 'sv_scriptHookAllowed 0\n' }],
  ['scripthook-allowed', 'warn', { 'server.cfg': 'onesync on\nsv_scriptHookAllowed 1\n' }],
  ['missing-resource', 'error', { 'server.cfg': cfg(['ensure ghost_res']) }],
  ['dependency-order', 'error', {
    'server.cfg': cfg(['ensure alpha', 'ensure beta']),
    'resources/alpha/fxmanifest.lua': `${MANIFEST}dependencies { 'beta' }\n`,
    'resources/beta/fxmanifest.lua': MANIFEST,
  }],
  ['multiple-loadscreens', 'warn', {
    'server.cfg': cfg(['ensure load_a', 'ensure load_b']),
    'resources/load_a/fxmanifest.lua': `${MANIFEST}loadscreen 'html/index.html'\n`,
    'resources/load_b/fxmanifest.lua': `${MANIFEST}loadscreen 'html/index.html'\n`,
  }],
  ['conflicting-frameworks', 'error', {
    'server.cfg': cfg(['ensure qbx_core', 'ensure es_extended']),
    'resources/qbx_core/fxmanifest.lua': MANIFEST,
    'resources/es_extended/fxmanifest.lua': MANIFEST,
  }],
  ['esx-lua55', 'warn', {
    'server.cfg': cfg(['ensure es_extended']),
    'resources/es_extended/fxmanifest.lua': MANIFEST,
    'citizen/version': 'FXServer-early-access b180 linux\n',
  }],
  ['build-unknown', 'info', {
    'server.cfg': cfg(['ensure es_extended']),
    'resources/es_extended/fxmanifest.lua': MANIFEST,
  }],
  ['aeterna-core-order', 'error', {
    'server.cfg': cfg(['ensure aeterna_notify', 'ensure aeterna_core']),
    'resources/aeterna_notify/fxmanifest.lua': MANIFEST,
    'resources/aeterna_core/fxmanifest.lua': MANIFEST,
  }],
  ['plaintext-secret', 'error', {
    'server.cfg': cfg(["set sv_licenseKey 'license-do-not-print'", "set mysql_connection_string 'mysql://user:db-do-not-print@host/db'"]),
  }],
  ['rcon-password', 'warn', { 'server.cfg': cfg(["rcon_password 'rcon-do-not-print'"]) }],
];

for (const [id, severity, files] of CASES) {
  test(`doctor reports ${id}`, async (t) => {
    const result = await run({ cwd: server(t, files), args: [] });
    const found = result.findings.find((f) => f.id === `doctor/${id}`);
    assert.ok(found, `expected doctor/${id}, got ${JSON.stringify(result.findings)}`);
    assert.equal(found.severity, severity);
    assert.ok(found.file);
  });
}

test('doctor reports a clean server with no findings and takes args[0]', async (t) => {
  const dir = server(t, { 'server.cfg': cfg(['ensure alpha']), 'resources/alpha/fxmanifest.lua': MANIFEST });
  const result = await run({ cwd: dir, args: [] });
  assert.deepEqual(result.findings, []);
  assert.equal(result.exitCode, 0);
  const viaArg = await run({ cwd: os.tmpdir(), args: [dir] });
  assert.equal(viaArg.exitCode, 0);
});

test('doctor never prints a secret convar value', (t) => {
  const secrets = ['license-do-not-print', 'db-do-not-print', 'rcon-do-not-print'];
  const dir = server(t, {
    'server.cfg': cfg([
      "set sv_licenseKey 'license-do-not-print'",
      "set mysql_connection_string 'mysql://user:db-do-not-print@host/db'",
      "rcon_password 'rcon-do-not-print'",
    ]),
  });
  for (const format of ['text', 'json']) {
    const out = spawnSync(process.execPath, [BIN, 'doctor', dir, '--format', format], {
      encoding: 'utf8',
      env: { ...process.env, GITHUB_ACTIONS: '' },
    });
    assert.equal(out.status, 1);
    for (const secret of secrets) {
      assert.doesNotMatch(out.stdout, new RegExp(secret));
      assert.doesNotMatch(out.stderr, new RegExp(secret));
    }
    assert.match(out.stdout, /sv_licenseKey/);
    assert.match(out.stdout, /mysql_connection_string/);
    assert.match(out.stdout, /rcon_password/);
  }
});

test('doctor/esx-lua55 points ESX Legacy 1.16 to a FiveM Legacy server', async (t) => {
  const dir = server(t, {
    'server.cfg': cfg(['ensure es_extended']),
    'resources/es_extended/fxmanifest.lua': MANIFEST,
    'citizen/version': 'FXServer-early-access b180 linux\n',
  });
  const result = await run({ cwd: dir, args: [] });
  const found = result.findings.find((f) => f.id === 'doctor/esx-lua55');
  assert.ok(found);
  assert.equal(found.severity, 'warn');
  assert.equal(
    found.message,
    'ESX Legacy 1.16 fails on Lua 5.5 (FiveM Enhanced servers, b180+); run ESX on a FiveM Legacy server, see recipes/README.md in nakara-oss',
  );
});

test('doctor preserves finding order across text-only and folder checks', async (t) => {
  const dir = server(t, {
    'server.cfg': [
      'onesync off',
      'sv_scriptHookAllowed 1',
      'ensure ghost_res',
      'ensure qbx_core',
      'ensure es_extended',
      'ensure aeterna_notify',
      'ensure aeterna_core',
      "set sv_licenseKey 'license-order-test'",
      "rcon_password 'rcon-order-test'",
    ].join('\n') + '\n',
    'resources/qbx_core/fxmanifest.lua': MANIFEST,
    'resources/es_extended/fxmanifest.lua': MANIFEST,
    'resources/aeterna_notify/fxmanifest.lua': MANIFEST,
    'resources/aeterna_core/fxmanifest.lua': MANIFEST,
  });
  const result = await run({ cwd: dir, args: [] });
  assert.deepEqual(
    result.findings.map((f) => f.id),
    [
      'doctor/onesync-off',
      'doctor/scripthook-allowed',
      'doctor/missing-resource',
      'doctor/conflicting-frameworks',
      'doctor/build-unknown',
      'doctor/aeterna-core-order',
      'doctor/plaintext-secret',
      'doctor/rcon-password',
    ],
  );
  const expectedFile = path.join(dir, 'server.cfg');
  for (const f of result.findings) assert.equal(f.file, expectedFile);
});

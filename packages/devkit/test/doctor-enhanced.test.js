import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { run } from '../src/commands/doctor.js';

const BIN = fileURLToPath(new URL('../bin/fivem-devkit.js', import.meta.url));
const MANIFEST = "fx_version 'cerulean'\ngame 'gta5'\n";

function server(t, files) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'devkit-doctor-enh-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  return dir;
}

const byId = (findings, id) => findings.filter((f) => f.id === `doctor/${id}`);

test('doctor --target enhanced reports each problem in a bad server', async (t) => {
  const dir = server(t, {
    'server.cfg': 'onesync on\nsv_scriptHookAllowed 0\nensure pma-voice\nensure bad_res\n',
    'resources/bad_res/fxmanifest.lua': `${MANIFEST}ui_page 'html/index.html'\nserver_scripts { 'server/main.lua' }\nclient_scripts { 'client/main.lua' }\n`,
    'resources/bad_res/.fxap': 'escrow',
    'resources/bad_res/stream/prop.ydr': 'stream',
    'resources/bad_res/server/main.lua': "RegisterNetEvent('bad:pay', function()\n  for i = 1, 5 do\n    i = i + 1\n  end\n  Wait(100)\n  local id = source\n  MySQL.query.await('SELECT 1')\n  DropPlayer(source, 'late')\nend)\n",
    'resources/bad_res/client/main.lua': "CreateThread(function()\n  MumbleSetActive(true)\n  NetworkSetTalkerProximity(5.0)\n  exports['pma-voice']:setCallChannel(1)\nend)\n",
    'resources/ignored_res/fxmanifest.lua': MANIFEST,
    'resources/ignored_res/.fxap': 'escrow',
  });

  const result = await run({ cwd: dir, args: ['--target', 'enhanced'] });
  assert.equal(result.exitCode, 1);

  const escrow = byId(result.findings, 'enhanced-escrow');
  assert.equal(escrow.length, 1);
  assert.equal(escrow[0].severity, 'warn');
  assert.match(escrow[0].file, /\.fxap$/);
  assert.match(escrow[0].message, /Asset Escrow is not implemented on FiveM Enhanced yet\./);

  const loop = byId(result.findings, 'enhanced-loop-assign');
  assert.equal(loop.length, 1);
  assert.equal(loop[0].severity, 'error');
  assert.match(loop[0].file, /server\/main\.lua$/);
  assert.equal(loop[0].line, 3);

  const stream = byId(result.findings, 'enhanced-stream');
  assert.equal(stream.length, 1);
  assert.equal(stream[0].severity, 'info');
  assert.match(stream[0].file, /stream$/);

  const mumble = byId(result.findings, 'enhanced-mumble');
  assert.equal(mumble.length, 4);
  assert.ok(mumble.every((f) => f.severity === 'warn' && /Mumble is deprecated on Enhanced; it still works with sv_mumble true\./.test(f.message)));
  assert.ok(mumble.some((f) => /server\.cfg$/.test(f.file) && f.line === 3));
  assert.deepEqual(mumble.filter((f) => /client\/main\.lua$/.test(f.file)).map((f) => f.line), [2, 3, 4]);

  const srcWait = byId(result.findings, 'enhanced-source-after-wait');
  assert.equal(srcWait.length, 2);
  assert.ok(srcWait.every((f) => f.severity === 'warn' && /server\/main\.lua$/.test(f.file) && /server ID may belong to another player/i.test(f.message)));
  assert.deepEqual(srcWait.map((f) => f.line), [6, 8]);

  const nui = byId(result.findings, 'enhanced-nui-strict');
  assert.equal(nui.length, 1);
  assert.equal(nui[0].severity, 'info');
  assert.match(nui[0].file, /fxmanifest\.lua$/);

  const summary = byId(result.findings, 'enhanced-summary');
  assert.equal(summary.length, 1);
  assert.equal(summary[0].severity, 'info');
  assert.match(summary[0].message, /2.*2/);
  assert.equal(result.findings.some((f) => /ignored_res/.test(f.file)), false);
});

test('doctor --target enhanced stays quiet on a clean server', async (t) => {
  const dir = server(t, {
    'server.cfg': 'onesync on\nsv_scriptHookAllowed 0\nensure clean_res\n',
    'resources/clean_res/fxmanifest.lua': `${MANIFEST}ui_page 'html/index.html'\nnui_callback_strict_mode 'true'\nserver_scripts { 'server/main.lua' }\n`,
    'resources/clean_res/stream/prop.ydr': 'stream',
    'resources/clean_res/stream_enhanced/prop.ydr': 'stream',
    'resources/clean_res/server/main.lua': "RegisterNetEvent('clean:pay', function()\n  local src = source\n  Wait(100)\n  TriggerClientEvent('clean:ok', src)\nend)\n",
  });

  const result = await run({ cwd: dir, args: ['--target', 'enhanced'] });
  assert.equal(result.exitCode, 0);
  assert.equal(result.findings.length, 1);
  assert.equal(result.findings[0].id, 'doctor/enhanced-summary');
  assert.equal(result.findings[0].severity, 'info');
  assert.match(result.findings[0].message, /1.*0/);
});

test('doctor without a target is unchanged', async (t) => {
  const dir = server(t, {
    'server.cfg': 'ensure alpha\n',
    'resources/alpha/fxmanifest.lua': MANIFEST,
    'resources/alpha/.fxap': 'escrow',
    'resources/alpha/server.lua': 'for i = 1, 2 do i = 3 end\n',
  });

  const result = await run({ cwd: dir, args: [] });
  assert.ok(result.findings.some((f) => f.id === 'doctor/onesync-off'));
  assert.equal(result.findings.some((f) => f.id.startsWith('doctor/enhanced-')), false);

  const badTarget = spawnSync(process.execPath, [BIN, 'doctor', '--target', 'bogus', dir], { encoding: 'utf8' });
  assert.equal(badTarget.status, 2);
  assert.match(badTarget.stderr, /unknown.*target/i);
});

test('a shadowing local is not a loop assignment', async (t) => {
  const dir = server(t, {
    'server.cfg': 'ensure shadow_res\n',
    'resources/shadow_res/fxmanifest.lua': `${MANIFEST}server_scripts { 'server.lua' }\n`,
    'resources/shadow_res/server.lua': 'for i = 1, 5 do\n  local i = i * 2\n  i = i + 1\nend\nfor k, v in ipairs({ 1, 2 }) do\n  v.x = 1\n  local fn = function(k)\n    k = 9\n  end\nend\n',
  });

  const result = await run({ cwd: dir, args: ['--target', 'enhanced'] });
  assert.equal(result.exitCode, 0);
  assert.deepEqual(byId(result.findings, 'enhanced-loop-assign'), []);
  assert.deepEqual(byId(result.findings, 'enhanced-unparsed'), []);
});

test('an unparsable file is reported and never clean', async (t) => {
  const dir = server(t, {
    'server.cfg': 'ensure broken_res\n',
    'resources/broken_res/fxmanifest.lua': `${MANIFEST}server_scripts { 'broken.lua' }\n`,
    'resources/broken_res/broken.lua': 'for i = 1, do\n  print(i)\nend\n',
  });

  const result = await run({ cwd: dir, args: ['--target', 'enhanced'] });
  const unparsed = byId(result.findings, 'enhanced-unparsed');
  assert.equal(unparsed.length, 1);
  assert.equal(unparsed[0].severity, 'info');
  assert.match(unparsed[0].file, /broken\.lua$/);
  assert.equal(typeof unparsed[0].line, 'number');

  const summary = byId(result.findings, 'enhanced-summary');
  assert.equal(summary.length, 1);
  assert.doesNotMatch(summary[0].message, /\b0 with findings\b|\bclean\b/i);
});

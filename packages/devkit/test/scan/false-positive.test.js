import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { run } from '../../src/commands/scan.js';
// Plain framework code: exports, net events, a MySQL export and NUI callbacks. None of it is a hit;
// the scan must keep its false-positive budget at zero errors for normal resources.
test('normal framework code produces no error findings', async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'devkit-scan-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = {
    'fxmanifest.lua': "fx_version 'cerulean'\ngame 'gta5'\nserver_script 'server.lua'\nclient_script 'client.lua'\nui_page 'html/index.html'",
    'server.lua': [
      "local QBCore = exports['qb-core']:GetCoreObject()",
      "RegisterNetEvent('demo:drop', function(item)",
      '  local src = source',
      "  if type(item) ~= 'string' then return end",
      "  exports.oxmysql:execute('SELECT * FROM users WHERE id = ?', { src }, function(rows)",
      "    TriggerClientEvent('demo:rows', src, rows)",
      '  end)',
      'end)',
      "AddEventHandler('onResourceStart', function()",
      "  print(('started %s'):format(GetCurrentResourceName()))",
      'end)',
      "PerformHttpRequest('https://api.example.com/health', function() end)",
    ].join('\n'),
    'client.lua': "RegisterNUICallback('close', function(_, cb)\n  SendNUIMessage({ action = 'close' })\n  cb({ ok = true })\nend)",
    'html/index.html': "<script>\nconst title = document.getElementById('title')\ntitle.textContent = 'Demo'\n</script>",
  };
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), body);
  }
  const result = await run({ cwd: dir, args: [] });
  assert.deepEqual(result.findings.filter((f) => f.severity === 'error'), []);
  assert.ok(result.findings.some((f) => f.id === 'http' && f.severity === 'info' && /api\.example\.com/.test(f.message)));
  assert.equal(result.exitCode, 0);
});

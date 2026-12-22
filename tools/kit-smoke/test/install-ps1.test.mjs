import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../win/install.ps1', import.meta.url));
const script = readFileSync(SCRIPT, 'utf8');
const lines = script.split(/\r?\n/);
const ACTIONS = [
  'download_file', 'local_file', 'download_github', 'move_path', 'unzip', 'write_file',
  'connect_database', 'query_database', 'waste_time', 'load_vars', 'remove_path',
];
const READERS = /\b(?:Get-Content|Select-String|Write-Output|Write-Host)\b|\b(?:type|cat)\s/i;

test('param block pins -Fw to qbox/esx and makes -In mandatory', () => {
  const block = /param\s*\(([\s\S]*?)\r?\n\)/.exec(script);
  assert.ok(block, 'install.ps1 has a param( ... ) block');
  assert.match(block[1],
    /\[ValidateSet\('qbox',\s*'esx',\s*'qbox-gta5enhanced',\s*'esx-gta5enhanced',\s*'qbox-gta5',\s*'esx-gta5'\)\]/);
  assert.match(block[1], /\[string\]\$Fw/);
  assert.match(block[1], /\[Parameter\(Mandatory\)\]\[string\]\$In/);
  assert.match(script, /\$ErrorActionPreference = 'Stop'/);
});

test('host-setup.ps1 gets root and database flags before connect_database starts the db', () => {
  const call = lines.find((line) => line.includes('host-setup.ps1') && line.includes('-Root'));
  assert.ok(call, 'install.ps1 calls host-setup.ps1');
  for (const flag of ['-Root', '-DbHost', '-DbName']) {
    assert.ok(call.includes(flag), `host-setup call has ${flag}`);
  }
  const setupAt = script.indexOf(call);
  const connectAt = script.indexOf("'connect_database'");
  const envAt = script.indexOf('--env-file');
  assert.ok(connectAt > setupAt, 'host-setup runs before the connect_database handler');
  assert.ok(envAt > setupAt, 'host-setup runs before the database container starts');
});

test('every plan action has a quoted switch handler', () => {
  for (const action of ACTIONS) {
    assert.match(script, new RegExp(`'${action}'\\s*\\{`), `handler for ${action}`);
  }
});

test('reads the uploaded template and trigger folder directly under -In', () => {
  assert.match(script, /Join-Path \$In 'server\.cfg\.template'/, 'template is read as server.cfg.template');
  assert.match(script, /Join-Path \$In 'kitsmoke_trigger'/, 'trigger folder is read directly under -In');
  assert.equal(script.includes("Join-Path $In 'trigger"), false, 'trigger is not read from a nested trigger folder');
});

test('private host files are never read or printed', () => {
  for (const [index, line] of lines.entries()) {
    const privateName = /\bhost\.cfg\b|\bdb\.cfg\b/.test(line) ||
      (/\bdb\.env\b/.test(line) && !line.includes('--env-file'));
    if (!privateName) continue;
    assert.doesNotMatch(line, READERS, `line ${index + 1} reads or prints a private file: ${line.trim()}`);
  }
});

test('MariaDB values are only expanded by sh inside the container', () => {
  for (const name of ['MARIADB_USER', 'MARIADB_PASSWORD', 'MARIADB_DATABASE']) {
    const needle = '$' + name;
    let at = script.indexOf(needle);
    assert.ok(at !== -1, `query_database uses ${needle}`);
    while (at !== -1) {
      assert.equal(script[at - 1], '`', `${needle} must be escaped with a backtick`);
      at = script.indexOf(needle, at + needle.length);
    }
  }
});

test('keeps stdin open for the server container', () => {
  const run = lines.find((line) => line.includes('docker run') && line.includes('$serverContainer'));
  assert.match(run, /docker run -d -i --name \$serverContainer /);
  const database = lines.find((line) => line.includes('docker run') && line.includes('$dbContainer'));
  assert.equal(/ -i /.test(database), false, 'the database container stays without -i');
});

test('server.cfg additions, plan values and install ok line are present', () => {
  for (const line of [
    'sv_master1 ""',
    'ensure kitsmoke_trigger',
    'add_ace resource.kitsmoke_trigger command.aeterna_testkit_run allow',
  ]) {
    assert.ok(script.includes(line), `server.cfg gets ${line}`);
  }
  const okLine = lines.find((line) => line.includes('install ok'));
  assert.ok(okLine, 'prints the install ok line');
  assert.ok(okLine.includes('$Fw') && okLine.includes('$port') && okLine.includes('$image'));
  assert.ok(script.includes('$plan.port') && script.includes('$plan.image'), 'port and image come from plan.json');
  for (const literal of ['30170', '30180', 'b180', 'b177']) {
    assert.equal(script.includes(literal), false, `install.ps1 must not hardcode ${literal}`);
  }
});

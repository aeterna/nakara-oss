import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkCfgText, parseServerCfg, stripComment } from '../../src/doctor/cfg.js';
import { parseServerCfg as indexParseServerCfg, stripComment as indexStripComment } from '../../src/doctor/index.js';

const CFG_SOURCE = readFileSync(new URL('../../src/doctor/cfg.js', import.meta.url), 'utf8');

test('cfg.js has no import statements and no Node globals', () => {
  assert.doesNotMatch(CFG_SOURCE, /\bimport\b/);
  assert.doesNotMatch(CFG_SOURCE, /\b(?:process|Buffer|require|__dirname|__filename|global)\b/);
});

test('doctor/index.js re-exports stripComment and parseServerCfg from cfg.js', () => {
  assert.equal(indexStripComment, stripComment);
  assert.equal(indexParseServerCfg, parseServerCfg);
});

test('stripComment removes comments but keeps quoted # and //', () => {
  assert.equal(stripComment('onesync on # enable onesync'), 'onesync on ');
  assert.equal(stripComment('onesync on // enable onesync'), 'onesync on ');
  assert.equal(stripComment('sets sv_projectName "City #1" # trailing'), 'sets sv_projectName "City #1" ');
  assert.equal(stripComment("sets site 'https://example.test/a#b' // trailing"), "sets site 'https://example.test/a#b' ");
  assert.equal(stripComment('ensure [core]/aeterna_core'), 'ensure [core]/aeterna_core');

  const parsed = parseServerCfg([
    'sets sv_projectName "City #1" # trailing',
    "sets site 'https://example.test/a#b' // trailing",
  ].join('\n'));
  assert.equal(parsed.convars.get('sv_projectname')?.value, 'City #1');
  assert.equal(parsed.convars.get('site')?.value, 'https://example.test/a#b');
});

test('secrets keep name and line but never store or return the value', () => {
  const values = ['license-secret-value', 'db-secret-value', 'rcon-secret-value'];
  const parsed = parseServerCfg([
    'onesync on',
    'sv_scriptHookAllowed 0',
    `set sv_licenseKey "${values[0]}"`,
    `set mysql_connection_string 'mysql://u:${values[1]}@host/db'`,
    `rcon_password "${values[2]}"`,
  ].join('\n'));

  assert.deepEqual(parsed.secrets, [
    { name: 'sv_licenseKey', lower: 'sv_licensekey', line: 3 },
    { name: 'mysql_connection_string', lower: 'mysql_connection_string', line: 4 },
    { name: 'rcon_password', lower: 'rcon_password', line: 5 },
  ]);
  assert.equal(parsed.convars.has('sv_licensekey'), false);
  assert.equal(parsed.convars.has('mysql_connection_string'), false);
  assert.equal(parsed.convars.has('rcon_password'), false);

  const findings = checkCfgText(parsed);
  const serialized = JSON.stringify({
    commands: parsed.commands,
    convars: [...parsed.convars],
    secrets: parsed.secrets,
    findings,
  });
  for (const secret of values) {
    assert.equal(serialized.includes(secret), false, `serialized output leaked ${secret}`);
  }
});

test('checkCfgText reports all five finding ids with exact lines and messages', () => {
  const parsed = parseServerCfg([
    '# sample cfg',
    'onesync off',
    'sv_scriptHookAllowed 1',
    'ensure [qbx]/qbx_core',
    'start [esx]\\es_extended',
    'rcon_password "rcon-hidden"',
    'set sv_licenseKey "license-hidden"',
    'set mysql_connection_string "db-hidden"',
  ].join('\n'));

  assert.deepEqual(checkCfgText(parsed), [
    { id: 'doctor/onesync-off', severity: 'warn', message: 'onesync is not on; add `onesync on` to server.cfg', line: 2 },
    { id: 'doctor/scripthook-allowed', severity: 'warn', message: 'sv_scriptHookAllowed is not 0; set `sv_scriptHookAllowed 0` to refuse ScriptHookV clients', line: 3 },
    { id: 'doctor/conflicting-frameworks', severity: 'error', message: 'qbx_core and es_extended are both ensured; pick one framework', line: 5 },
    { id: 'doctor/rcon-password', severity: 'warn', message: "rcon_password is set in server.cfg; move it to an exec'd file", line: 6 },
    { id: 'doctor/plaintext-secret', severity: 'error', message: "sv_licenseKey is set in plain text in server.cfg; move it to an exec'd file", line: 7 },
    { id: 'doctor/plaintext-secret', severity: 'error', message: "mysql_connection_string is set in plain text in server.cfg; move it to an exec'd file", line: 8 },
  ]);
});

test('checkCfgText omits line when onesync or sv_scriptHookAllowed is absent', () => {
  const findings = checkCfgText(parseServerCfg('ensure alpha\n'));
  assert.deepEqual(findings, [
    { id: 'doctor/onesync-off', severity: 'warn', message: 'onesync is not on; add `onesync on` to server.cfg' },
    { id: 'doctor/scripthook-allowed', severity: 'warn', message: 'sv_scriptHookAllowed is not 0; set `sv_scriptHookAllowed 0` to refuse ScriptHookV clients' },
  ]);
  for (const f of findings) {
    assert.equal('line' in f, false);
    assert.equal('file' in f, false);
  }
});

test('checkCfgText handles CRLF line endings', () => {
  const clean = 'onesync on\r\nsv_scriptHookAllowed 0\r\nensure qbx_core\r\n';
  assert.deepEqual(checkCfgText(parseServerCfg(clean)), []);

  const broken = 'onesync off\r\nsv_scriptHookAllowed 1\r\nrcon_password "crlf-secret"\r\n';
  const findings = checkCfgText(parseServerCfg(broken));
  assert.deepEqual(findings.map((f) => [f.id, f.line]), [
    ['doctor/onesync-off', 1],
    ['doctor/scripthook-allowed', 2],
    ['doctor/rcon-password', 3],
  ]);
  assert.equal(JSON.stringify(findings).includes('crlf-secret'), false);
});

test('checkCfgText returns [] for a clean server.cfg', () => {
  const clean = [
    '# clean config',
    'onesync ON',
    'sv_scriptHookAllowed 0',
    'ensure [qbx]/qbx_core',
    'exec secrets.cfg',
  ].join('\n');
  assert.deepEqual(checkCfgText(parseServerCfg(clean)), []);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLog, expectedFromCfg, redact, stripAnsi } from '../log-check.mjs';

const CLI = fileURLToPath(new URL('../log-check.mjs', import.meta.url));
const tempDir = () => mkdtempSync(join(tmpdir(), 'kit-smoke-log-'));
const run = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });

test('redact drops secret-looking lines and keeps normal lines', () => {
  const licenseWord = `lic${'ense'}`;
  const keyWord = `k${'ey'}`;
  const mysqlScheme = `${'my'}${'sql://'}`;
  assert.equal(redact(`set sv_${licenseWord}${keyWord} abc`), null);
  assert.equal(redact(`set ${mysqlScheme}alice:hunter2@db.example.invalid/nakara`), null);
  assert.equal(redact('Started resource aeterna_core'), 'Started resource aeterna_core');
});

test('stripAnsi removes FXServer CSI colour codes', () => {
  const line = `\x1b[32m[11:14:18] [ info]\x1b[0m \x1b[38;5;205m[citizen-server-i]\x1b[0m \x1b[0mStarted resource aeterna_core\x1b[0m`;
  assert.equal(stripAnsi(line), '[11:14:18] [ info] [citizen-server-i] Started resource aeterna_core');
});

test('checkLog reads coloured started and fatal lines as plain text', () => {
  const line = `\x1b[32m[11:14:18] [ info]\x1b[0m \x1b[38;5;205m[citizen-server-i]\x1b[0m \x1b[0mStarted resource kitsmoke_trigger\x1b[0m`;
  const result = checkLog(line, { expected: ['kitsmoke_trigger'] });
  assert.deepEqual([result.started, result.missing, result.ok], [['kitsmoke_trigger'], [], true]);
  const fatal = checkLog('\x1b[31m[11:14:18] [fatal]\x1b[0m boom', { expected: [] });
  assert.deepEqual([fatal.fatal, fatal.ok], [1, false]);
});

test('expectedFromCfg skips comments, category folders and duplicates', () => {
  const cfg = [
    '# ensure aeterna_commented',
    'ensure aeterna_core',
    'ensure [ox]',
    'ensure aeterna_notify',
    '  ensure aeterna_core',
    'ensure aeterna_hudkit',
  ].join('\n');
  assert.deepEqual(expectedFromCfg(cfg), ['aeterna_core', 'aeterna_notify', 'aeterna_hudkit']);
});

test('checkLog passes a clean log and deduplicates started resources', () => {
  const log = [
    'Started resource aeterna_core',
    'Started resource aeterna_notify',
    'Started resource aeterna_core',
  ].join('\n');
  const result = checkLog(log, { expected: ['aeterna_core', 'aeterna_notify'] });
  assert.deepEqual(result.started, ['aeterna_core', 'aeterna_notify']);
  assert.deepEqual([result.missing, result.fatal, result.scriptErrors, result.ok], [[], 0, 0, true]);
});

test('checkLog fails on fatal, script errors, missing resources and couldntStart', () => {
  const fatal = checkLog('Started resource aeterna_core\n[Fatal] boom', { expected: ['aeterna_core'] });
  assert.deepEqual([fatal.fatal, fatal.ok], [1, false]);
  const script = checkLog('Started resource aeterna_core\nSCRIPT ERROR: nope', { expected: ['aeterna_core'] });
  assert.deepEqual([script.scriptErrors, script.ok], [1, false]);
  const missing = checkLog('Started resource aeterna_core', { expected: ['aeterna_core', 'aeterna_notify'] });
  assert.deepEqual([missing.missing, missing.ok], [['aeterna_notify'], false]);
  const cannot = checkLog("Started resource aeterna_core\n  Couldn't start resource nakara_bad  ");
  assert.deepEqual([cannot.couldntStart, cannot.ok], [["Couldn't start resource nakara_bad"], false]);
});

test('checkLog handles CRLF and ignores secret-looking lines', () => {
  const secret = 's3cr3t-value';
  const log = [
    '[FATAL] set sv_' + 'lic' + 'ense' + 'k' + 'ey ' + secret,
    'Started resource aeterna_core',
  ].join('\r\n');
  const result = checkLog(log, { expected: ['aeterna_core'] });
  assert.deepEqual([result.fatal, result.started, result.ok], [0, ['aeterna_core'], true]);
  assert.equal(JSON.stringify(result).includes(secret), false);
});

test('log-check CLI returns 0, 1 and 2', () => {
  const dir = tempDir();
  try {
    const cfg = join(dir, 'server.cfg');
    writeFileSync(cfg, 'ensure aeterna_core\nensure [ox]\n');
    const good = join(dir, 'good.log');
    writeFileSync(good, 'Started resource aeterna_core\n');
    const bad = join(dir, 'bad.log');
    writeFileSync(bad, '[fatal] boom\n');
    const ok = run([good, '--cfg', cfg]);
    assert.deepEqual([ok.status, JSON.parse(ok.stdout).ok], [0, true]);
    const fail = run([bad, '--cfg', cfg]);
    assert.deepEqual([fail.status, JSON.parse(fail.stdout).ok], [1, false]);
    const usage = run([join(dir, 'missing.log')]);
    assert.equal(usage.status, 2);
    assert.notEqual(usage.stderr, '');
    const throttled = join(dir, 'throttled.log');
    writeFileSync(throttled, '[fatal] Could not authenticate server license key: HTTP 429\n');
    const rate = run([throttled, '--cfg', cfg]);
    assert.deepEqual([rate.status, JSON.parse(rate.stdout).rateLimited], [3, true]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('checkLog flags HTTP 429 from the license server without flagging sv_licenseKey', () => {
  const limited = checkLog('Could not authenticate server license key: HTTP 429', { expected: ['aeterna_core'] });
  assert.deepEqual([limited.rateLimited, limited.ok], [true, false]);
  const keyLine = checkLog('set sv_lic' + 'enseKey my-429-key\nStarted resource aeterna_core', { expected: ['aeterna_core'] });
  assert.deepEqual([keyLine.rateLimited, keyLine.ok], [false, true]);
});

test('redact drops every kind of credential', () => {
  const fake = 'invented';
  for (const line of [`cfx${'k_'}${fake}123`, `license_key ${fake}`, `set mysql_connection_${'string'} "x"`,
    `maria${'db'}://u:${fake}@h/d`, `Server=h;Pwd=${fake}`, `pass${'word'}=${fake}`, `set steam_webApi${'Key'} ${fake}`,
    `set sv_tebex${'Secret'} ${fake}`, `rcon_pass${'word'} ${fake}`, `Authorization: Bear${'er'} ${fake}`,
    `https://discord.com/api/web${'hooks'}/1/${fake}`]) assert.equal(redact(line), null, line);
});

test('a script error on a redacted line still counts', () => {
  const result = checkLog(`SCRIPT ERROR: Pwd=invented\nCouldn't start resource x Pwd=invented`);
  assert.deepEqual([result.scriptErrors, result.couldntStart, result.ok], [1, ['[redacted]'], false]);
});

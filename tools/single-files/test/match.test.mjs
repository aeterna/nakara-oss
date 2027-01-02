// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ANSWERS } from '../../../site/tools/answers.js';
import { answer, clean, fill } from '../../../site/tools/match.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const SPEC_ANSWERS = JSON.parse(
  readFileSync(path.join(ROOT, 'docs/specs/single-pieces-answers.json'), 'utf8'),
);

test('every entry yes line gives kind line with its id and string groups only', () => {
  assert.equal(ANSWERS.length, SPEC_ANSWERS.length);
  assert.ok(SPEC_ANSWERS.length > 0);
  for (const entry of SPEC_ANSWERS) {
    assert.equal(entry.yes.length, 2, `${entry.id} must have two yes lines`);
    for (const line of entry.yes) {
      const res = answer(line);
      assert.equal(res.kind, 'line', `${entry.id}: ${line}`);
      assert.equal(res.id, entry.id, `${entry.id}: ${line}`);
      assert.ok(Array.isArray(res.groups) && res.groups.length > 0, `${entry.id}: non-empty groups`);
      assert.ok(res.groups.every((g) => typeof g === 'string'), `${entry.id}: string groups only`);
    }
  }
});

test('every entry no line gives kind none', () => {
  for (const entry of SPEC_ANSWERS) {
    assert.deepEqual(answer(entry.no), { kind: 'none' }, `${entry.id}: ${entry.no}`);
  }
});

test('db-connection-refused extracts groups for both forms', () => {
  const entry = SPEC_ANSWERS.find((e) => e.id === 'db-connection-refused');
  assert.ok(entry);
  assert.deepEqual(answer(entry.yes[0]), {
    kind: 'line',
    id: 'db-connection-refused',
    groups: ['ECONNREFUSED'],
  });
  assert.deepEqual(answer(entry.yes[1]), {
    kind: 'line',
    id: 'db-connection-refused',
    groups: ['127.0.0.1:3306'],
  });
});

test('clean removes ANSI colours and ^0-^9 codes', () => {
  const raw = '\x1b[31merr\x1b[1;33m \x1b[38:5:196m^0a^1b^2c^3d^4e^5f^6g^7h^8i^9j\x1b[0m ^x';
  assert.equal(clean(raw), 'err abcdefghij ^x');
  assert.equal(clean(null), '');
  assert.equal(clean(undefined), '');
});

test('finds an error in the middle of a long log', () => {
  const filler = Array.from({ length: 400 }, (_, i) => `[info] tick ${i} ok`);
  const log = [...filler, "[script] Table 'qbox.players' doesn't exist", ...filler].join('\n');
  assert.deepEqual(answer(log), {
    kind: 'line',
    id: 'db-table-missing',
    groups: ['qbox', 'players'],
  });
});

test('ignores input past 200000 characters of short filler lines', () => {
  const errLine = "Table 'qbox.players' doesn't exist";
  const filler = '[info] server tick ok, nothing to report here yet\n';
  const past = filler.repeat(Math.ceil(200000 / filler.length)) + errLine;
  assert.deepEqual(answer(past), { kind: 'none' });

  const count = Math.floor((200000 - errLine.length) / filler.length);
  const pad = '\n'.repeat(200000 - count * filler.length - errLine.length);
  const within = filler.repeat(count) + pad + errLine;
  assert.equal(within.length, 200000);
  assert.deepEqual(answer(within), {
    kind: 'line',
    id: 'db-table-missing',
    groups: ['qbox', 'players'],
  });
});

test('single line of 200000 x gives kind none in under 1000 ms', () => {
  const start = performance.now();
  assert.deepEqual(answer('x'.repeat(200000)), { kind: 'none' });
  const elapsed = performance.now() - start;
  assert.ok(elapsed < 1000, `took ${elapsed.toFixed(1)} ms`);
});

test('finds an error starting within the first 1000 characters of a long line', () => {
  const line = `${'x'.repeat(200)} Table 'qbox.players' doesn't exist ${'y'.repeat(2000)}`;
  assert.deepEqual(answer(line), {
    kind: 'line',
    id: 'db-table-missing',
    groups: ['qbox', 'players'],
  });
});

test('single line of 199000 chars of repeated a.lua: finishes in under 1000 ms', () => {
  const line = 'a.lua:'.repeat(Math.ceil(199000 / 6)).slice(0, 199000);
  assert.equal(line.length, 199000);
  const start = performance.now();
  assert.deepEqual(answer(line), { kind: 'none' });
  const elapsed = performance.now() - start;
  assert.ok(elapsed < 1000, `took ${elapsed.toFixed(1)} ms`);
});

test('server.cfg secrets report ids and lines without leaking values', () => {
  const values = ['placeholder-one', 'placeholder-two', 'placeholder-three'];
  const cfg = [
    'endpoint_add_tcp "0.0.0.0:30120"',
    'onesync on',
    'sv_scriptHookAllowed 0',
    `sv_licenseKey "${values[0]}"`,
    `set mysql_connection_string "${values[1]}"`,
    `rcon_password "${values[2]}"`,
  ].join('\n');

  const res = answer(cfg);
  assert.equal(res.kind, 'cfg');
  assert.deepEqual(
    res.findings.map(({ id, line }) => ({ id, line })),
    [
      { id: 'doctor/plaintext-secret', line: 4 },
      { id: 'doctor/plaintext-secret', line: 5 },
      { id: 'doctor/rcon-password', line: 6 },
    ],
  );
  const serialized = JSON.stringify(res);
  for (const val of values) assert.equal(serialized.includes(val), false, `leaked ${val}`);
});

test('clean server.cfg gives kind cfg with no findings', () => {
  const cfg = [
    'endpoint_add_tcp "0.0.0.0:30120"',
    'endpoint_add_udp "0.0.0.0:30120"',
    'onesync on',
    'sv_scriptHookAllowed 0',
    'ensure ox_lib',
  ].join('\n');
  assert.deepEqual(answer(cfg), { kind: 'cfg', findings: [] });
});

test('empty and colour-only input gives kind empty', () => {
  assert.deepEqual(answer(''), { kind: 'empty' });
  assert.deepEqual(answer('   \n\t  '), { kind: 'empty' });
  assert.deepEqual(answer(null), { kind: 'empty' });
  assert.deepEqual(answer('^1^2^7\x1b[31m\x1b[0m'), { kind: 'empty' });
  assert.deepEqual(answer('  ^3 \x1b[1;33m \n ^0\x1b[0m '), { kind: 'empty' });
});

test('fill handles {1}..{3}, missing groups, and groups containing {2}', () => {
  assert.equal(fill('{1} -> {2} ({3}) {1}', ['one', 'two', 'three']), 'one -> two (three) one');
  assert.equal(fill('{1}:{2}:{3}', ['only']), 'only::');
  assert.equal(fill('{1}:{2}', undefined), ':');
  assert.equal(fill('{1} / {2}', ['literal {2}', 'second']), 'literal {2} / second');
  assert.equal(fill('{1}', ['{2}']), '{2}');
});

test('answers.mjs --check exits 0', () => {
  const res = spawnSync(
    process.execPath,
    [path.join(ROOT, 'tools/single-files/answers.mjs'), '--check'],
    { cwd: ROOT, encoding: 'utf8' },
  );
  assert.equal(res.status, 0, res.stderr || res.stdout || String(res.error ?? ''));
  assert.equal(res.stderr, '');
});

test('sv_enforceGameBuild message is not kind cfg', () => {
  const res = answer('sv_enforceGameBuild needs to be at least 2699 (current is 1604)');
  assert.notEqual(res.kind, 'cfg');
  assert.deepEqual(res, { kind: 'none' });
});

test('known error lines match ahead of earlier cfg-like commands', () => {
  assert.deepEqual(
    answer('ensure ox_lib\nCould not find dependency ox_lib for resource ox_inventory.'),
    { kind: 'line', id: 'dependency-not-found', groups: ['ox_lib', 'ox_inventory'] },
  );
  assert.deepEqual(
    answer("start my_hud\nCouldn't find resource my_hud."),
    { kind: 'line', id: 'resource-not-found', groups: ['my_hud'] },
  );
});

test('single rcon_password line is partial cfg with rcon finding and no leaked value', () => {
  const res = answer('rcon_password placeholder-one');
  assert.equal(res.kind, 'cfg');
  assert.equal(res.partial, true);
  assert.deepEqual(
    res.findings.map(({ id, line }) => ({ id, line })),
    [{ id: 'doctor/rcon-password', line: 1 }],
  );
  assert.equal(JSON.stringify(res).includes('placeholder-one'), false);
});

test('mixed-case ensure lines are detected as partial cfg', () => {
  const res = answer('ENSURE qbx_core\nEnsure es_extended');
  assert.equal(res.kind, 'cfg');
  assert.equal(res.partial, true);
  assert.deepEqual(
    res.findings.map(({ id, line }) => ({ id, line })),
    [{ id: 'doctor/conflicting-frameworks', line: 2 }],
  );
});

test('full cfg with endpoint lines is not partial and keeps missing-line findings', () => {
  const cfg = ['endpoint_add_tcp "0.0.0.0:30120"', 'endpoint_add_udp "0.0.0.0:30120"', 'ensure ox_lib'].join('\n');
  const res = answer(cfg);
  assert.equal(res.kind, 'cfg');
  assert.equal(Boolean(res.partial), false);
  assert.deepEqual(
    res.findings.map(({ id, line }) => ({ id, line })),
    [{ id: 'doctor/onesync-off', line: undefined }, { id: 'doctor/scripthook-allowed', line: undefined }],
  );
});

test('resource-not-found rejects semicolon text and cfg requires half non-comment lines', () => {
  assert.deepEqual(answer("Couldn't find resource a; quit."), { kind: 'none' });
  assert.deepEqual(answer('ensure ox_lib\njust a note\nanother note'), { kind: 'none' });
  assert.deepEqual(answer(`${'x'.repeat(500)} Table 'qbox.players' doesn't exist`), { kind: 'none' });
});

test('endpoint line with rcon_password and many add_ace lines is full cfg without leaking secret', () => {
  const cfg = [
    'endpoint_add_tcp "0.0.0.0:30120"',
    'rcon_password placeholder-one',
    ...Array.from({ length: 12 }, (_, i) => `add_ace group.admin "command.cmd${i}" allow`),
  ].join('\n');
  const res = answer(cfg);
  assert.equal(res.kind, 'cfg');
  assert.equal(Boolean(res.partial), false);
  assert.ok(res.findings.some((f) => f.id === 'doctor/rcon-password' && f.line === 2));
  assert.equal(JSON.stringify(res).includes('placeholder-one'), false);
});

test('endpoint overrides ratio; add_ace-only, principal, icon and restart are partial cfg', () => {
  const sparse = answer('endpoint_add_udp "0.0.0.0:30120"\nnote one\nnote two\nnote three');
  assert.equal(sparse.kind, 'cfg');
  assert.equal(Boolean(sparse.partial), false);
  const onlyAce = 'add_ace group.admin command allow\nadd_ace builtin.everyone command.help allow';
  assert.deepEqual(answer(onlyAce), { kind: 'cfg', findings: [], partial: true });
  const extras = [
    'add_principal identifier.fivem:1 group.admin', 'remove_ace group.admin command allow',
    'remove_principal identifier.fivem:1 group.admin', 'load_server_icon logo.png', 'restart ox_lib',
  ];
  for (const line of extras) assert.deepEqual(answer(line), { kind: 'cfg', findings: [], partial: true }, line);
  assert.deepEqual(answer('add_ace only_one'), { kind: 'none' });
});

test('semicolon-separated cfg commands match only when every non-empty part is a cfg line', () => {
  assert.deepEqual(answer('ensure a; ensure b'), { kind: 'cfg', findings: [], partial: true });
  assert.deepEqual(answer('just text; more text'), { kind: 'none' });
  assert.deepEqual(answer('ensure a; just text'), { kind: 'none' });
  assert.deepEqual(answer('; ;'), { kind: 'none' });
});

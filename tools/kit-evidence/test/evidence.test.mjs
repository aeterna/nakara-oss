import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { levelOf, pickCell, validateEvidence, validateTargets } from '../rules.mjs';
import { writeEvidence } from '../write.mjs';
import { buildTable } from '../tables.mjs';

const [TABLES_CLI, WRITE_CLI] = [fileURLToPath(new URL('../tables.mjs', import.meta.url)), fileURLToPath(new URL('../write.mjs', import.meta.url))];
const TARGETS = {
  schema: 'aeterna.kit-targets/1',
  cells: { 'qbox-gta5enhanced': { framework: { name: 'qbx_core', version: '1.24.1' }, fxserver: '180' }, 'esx-gta5enhanced': { waits: 'ESX Lua 5.5 release' }, 'qbox-gta5': { framework: { name: 'qbx_core', version: '1.24.1' }, fxserver: '180' }, 'esx-gta5': { framework: { name: 'es_extended', version: '1.16.4' }, fxserver: '177' } },
  required: { aeterna_core: ['aeterna_core.fw_player', 'aeterna_core.fw_money_roundtrip'], aeterna_firsthour: ['aeterna_firsthour.reward_give'] },
};
const pkgEntry = (o = {}) => ({ version: '0.4.0-pilot.1', core: '0.4.0-pilot.1', date: '2026-12-22', commit: null, fxserver: '180', framework: { name: 'qbx_core', version: '1.24.1' }, level: 'console', pass: 3, playerPass: 0, fail: 0, missing: 0, requiredPassed: [], notRun: [], ...o });
const report2 = (o = {}) => ({
  schema: 'aeterna_testkit.report/2', runId: 'r1-ab12', startedAt: '2026-12-22T12:00:00Z', ms: 5000, by: 'console', playerB: false, destructive: 'off', cancelled: false, complete: true,
  env: { fxserver: '180', gameBuild: null, resolution: null, gamename: 'gta5enhanced', framework: { name: 'qbx_core', version: '1.24.1' } },
  kit: { aeterna_core: '0.4.0-pilot.1', aeterna_uikit: '0.4.0-pilot.1' }, counts: { PASS: 2, FAIL: 0, SKIP: 0, GAP: 0, MOCK: 0, MISSING: 0 }, ok: true,
  rows: [
    { suite: 'core', name: 'aeterna_core.core', kind: 'headless', players: 1, destructive: false, state: 'PASS', detail: 'secret player name', ms: 5, step: null, expected: null },
    { suite: 'core', name: 'aeterna_core.fw_player', kind: 'ped', players: 1, destructive: false, state: 'GAP', detail: 'needs a person', ms: 0, step: null, expected: null },
    { suite: 'uikit', name: 'aeterna_uikit.panel', kind: 'headless', players: 1, destructive: false, state: 'PASS', detail: null, ms: 4, step: null, expected: null },
  ], ...o,
});

test('a skipped or mocked test never raises a level', () => {
  assert.equal(levelOf(pkgEntry({ pass: 0, playerPass: 0, notRun: [{ name: 'aeterna_core.a', state: 'SKIP' }, { name: 'aeterna_core.b', state: 'MOCK' }] })), 'none');
  assert.equal(levelOf(pkgEntry({ pass: 1, playerPass: 0, notRun: [{ name: 'aeterna_core.fw_player', state: 'MOCK' }] })), 'console');
  assert.equal(validateTargets(TARGETS).length, 0);
  const bad = { schema: 'aeterna.kit-evidence/1', cell: 'qbox-gta5enhanced', source: 'kit-smoke', packages: { aeterna_core: pkgEntry({ pass: 0, level: 'console' }) } };
  assert.ok(validateEvidence(bad).some((e) => e.includes('level')));
});

test('one failed row makes the package not tested', () => {
  assert.equal(levelOf(pkgEntry({ pass: 10, playerPass: 2, fail: 1 })), 'none');
  assert.equal(levelOf(pkgEntry({ pass: 10, playerPass: 2, missing: 1 })), 'none');
  const ev = { schema: 'aeterna.kit-evidence/1', cell: 'qbox-gta5enhanced', source: 'kit-smoke', packages: { aeterna_core: pkgEntry({ pass: 5, fail: 1, level: 'none' }) } };
  const picked = pickCell({ cell: 'qbox-gta5enhanced', package: 'aeterna_core', versions: { aeterna_core: '0.4.0-pilot.1' }, targets: TARGETS, evidence: [ev] });
  assert.deepEqual([picked.level, picked.failed], ['none', true]);
  assert.match(buildTable({ packages: ['aeterna_core'], versions: { aeterna_core: '0.4.0-pilot.1' }, targets: TARGETS, evidenceByCell: { 'qbox-gta5enhanced': [ev] } }), /Not tested \(failed\)/);
});

test('player needs a passing row on a real client and every required test', () => {
  const required = TARGETS.required.aeterna_core;
  assert.equal(levelOf(pkgEntry({ pass: 5, playerPass: 0, requiredPassed: required }), required), 'console');
  assert.equal(levelOf(pkgEntry({ pass: 5, playerPass: 1, requiredPassed: [required[0]] }), required), 'console');
  assert.equal(levelOf(pkgEntry({ pass: 5, playerPass: 1, requiredPassed: required }), required), 'player');
});

test('a new package or core version drops the evidence', () => {
  const ev = { schema: 'aeterna.kit-evidence/1', cell: 'qbox-gta5enhanced', source: 'kit-smoke', packages: { aeterna_uikit: pkgEntry({ version: '0.4.0-pilot.1', core: '0.4.0-pilot.1' }) } };
  assert.equal(pickCell({ cell: 'qbox-gta5enhanced', package: 'aeterna_uikit', versions: { aeterna_core: '0.4.0-pilot.1', aeterna_uikit: '0.4.0-pilot.2' }, targets: TARGETS, evidence: [ev] }).level, 'none');
  assert.equal(pickCell({ cell: 'qbox-gta5enhanced', package: 'aeterna_uikit', versions: { aeterna_core: '0.4.0-pilot.2', aeterna_uikit: '0.4.0-pilot.1' }, targets: TARGETS, evidence: [ev] }).level, 'none');
  const oldEsx = { schema: 'aeterna.kit-evidence/1', cell: 'esx-gta5', source: 'outside', packages: { aeterna_uikit: pkgEntry({ framework: { name: 'es_extended', version: '1.15.2' }, fxserver: '177' }) } };
  assert.equal(pickCell({ cell: 'esx-gta5', package: 'aeterna_uikit', versions: { aeterna_core: '0.4.0-pilot.1', aeterna_uikit: '0.4.0-pilot.1' }, targets: TARGETS, evidence: [oldEsx] }).level, 'none');
});

test('an outside report keeps the packages it does not cover', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-evidence-out-'));
  try {
    writeFileSync(join(dir, 'targets.json'), JSON.stringify(TARGETS));
    const [r1, r2] = [join(dir, 'r1.json'), join(dir, 'r2.json')];
    writeFileSync(r1, JSON.stringify(report2()));
    assert.equal(spawnSync(process.execPath, [WRITE_CLI, '--cell', 'qbox-gta5enhanced', '--source', 'outside', '--report', r1, '--dir', dir], { encoding: 'utf8' }).status, 0);
    writeFileSync(r2, JSON.stringify(report2({ by: 'menu', rows: [
      { suite: 'core', name: 'aeterna_core.fw_player', kind: 'ped', players: 1, destructive: false, state: 'PASS', detail: 'NEVER_KEEP', ms: 10, step: null, expected: null },
      { suite: 'core', name: 'aeterna_core.fw_money_roundtrip', kind: 'ped', players: 1, destructive: true, state: 'PASS', detail: null, ms: 12, step: null, expected: null },
    ] })));
    assert.equal(spawnSync(process.execPath, [WRITE_CLI, '--cell', 'qbox-gta5enhanced', '--source', 'outside', '--report', r2, '--dir', dir], { encoding: 'utf8' }).status, 0);
    const written = JSON.parse(readFileSync(join(dir, 'qbox-gta5enhanced.outside.json'), 'utf8'));
    assert.equal(written.packages.aeterna_core.level, 'player');
    assert.equal(written.packages.aeterna_uikit.level, 'console');
    assert.equal(JSON.stringify(written).includes('NEVER_KEEP'), false);
    assert.equal(JSON.stringify(written).includes('secret player name'), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the writer refuses report 1, a cancelled and an incomplete run', () => {
  assert.throws(() => writeEvidence({ cell: 'qbox-gta5enhanced', source: 'kit-smoke', targets: TARGETS, report: report2({ schema: 'aeterna_testkit.report/1' }) }), /report\/2/);
  assert.throws(() => writeEvidence({ cell: 'qbox-gta5enhanced', source: 'kit-smoke', targets: TARGETS, report: report2({ cancelled: true }) }), /cancelled/);
  assert.throws(() => writeEvidence({ cell: 'qbox-gta5enhanced', source: 'kit-smoke', targets: TARGETS, report: report2({ complete: false }) }), /complete/);
  assert.throws(() => writeEvidence({ cell: 'esx-gta5', source: 'kit-smoke', targets: TARGETS, report: report2() }), /gamename|framework/);
});

test('check fails when the table was edited by hand', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-evidence-chk-'));
  try {
    const [evDir, pkgDir, readme, cfg] = [join(dir, 'evidence'), join(dir, 'packages'), join(dir, 'README.md'), join(dir, 'resources.cfg')];
    mkdirSync(evDir, { recursive: true });
    mkdirSync(join(pkgDir, 'core'), { recursive: true });
    writeFileSync(join(pkgDir, 'core', 'fxmanifest.lua'), "name 'aeterna_core'\nversion '0.4.0-pilot.1'\n");
    writeFileSync(cfg, 'ensure aeterna_core\n');
    writeFileSync(readme, '## Pilot\n\n<!-- kit-evidence:start -->\n<!-- kit-evidence:end -->\n');
    const args = (mode) => [TABLES_CLI, mode, '--evidence-dir', evDir, '--readme', readme, '--resources-cfg', cfg, '--packages-dir', pkgDir];
    const miss = spawnSync(process.execPath, args('--check'), { encoding: 'utf8' });
    assert.deepEqual([miss.status, /targets\.json/.test(miss.stderr)], [1, true]);
    writeFileSync(join(evDir, 'targets.json'), JSON.stringify(TARGETS));
    assert.equal(spawnSync(process.execPath, args('--write'), { encoding: 'utf8' }).status, 0);
    assert.equal(spawnSync(process.execPath, args('--check'), { encoding: 'utf8' }).status, 0);
    writeFileSync(readme, readFileSync(readme, 'utf8').replace('Not tested', 'Tested with a real player'));
    assert.equal(spawnSync(process.execPath, args('--check'), { encoding: 'utf8' }).status, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('check fails when a page has no strict mode line', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-evidence-nui-'));
  try {
    const [pkgDir, readme, cfg] = [join(dir, 'packages'), join(dir, 'README.md'), join(dir, 'resources.cfg')];
    mkdirSync(join(pkgDir, 'uikit'), { recursive: true });
    const manifest = join(pkgDir, 'uikit', 'fxmanifest.lua');
    const page = "name 'aeterna_uikit'\nversion '0.4.0'\nui_page 'html/index.html'\n";
    writeFileSync(manifest, `${page}-- nui_callback_strict_mode 'true'\n`);
    writeFileSync(cfg, 'ensure aeterna_uikit\n');
    writeFileSync(readme, '<!-- kit-evidence:start -->\n<!-- kit-evidence:end -->\n');
    writeFileSync(join(dir, 'targets.json'), JSON.stringify(TARGETS));
    const run = (mode) => spawnSync(process.execPath, [TABLES_CLI, mode, '--evidence-dir', dir, '--readme', readme, '--resources-cfg', cfg, '--packages-dir', pkgDir], { encoding: 'utf8' });
    assert.equal(run('--write').status, 0);
    const bad = run('--check');
    assert.deepEqual([bad.status, /aeterna_uikit.*nui_callback_strict_mode/.test(bad.stderr)], [1, true]);
    writeFileSync(manifest, `${page}nui_callback_strict_mode 'true'\n`);
    assert.equal(run('--check').status, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the table prints how many tests did not run', () => {
  const table = (notRun) => {
    const ev = { schema: 'aeterna.kit-evidence/1', cell: 'qbox-gta5enhanced', source: 'kit-smoke', packages: { aeterna_core: pkgEntry({ notRun }) } };
    return buildTable({ packages: ['aeterna_core'], versions: { aeterna_core: '0.4.0-pilot.1' }, targets: TARGETS, evidenceByCell: { 'qbox-gta5enhanced': [ev] } });
  };
  assert.match(table(['a', 'b', 'c'].map((n) => ({ name: `aeterna_core.${n}`, state: 'SKIP' }))), /b180\) · ข้าม 3 · 3 not run \|/);
  assert.doesNotMatch(table([]), /not run/);
});

const claim = (o) => ({ schema: 'aeterna.kit-evidence/1', cell: 'qbox-gta5enhanced', source: 'kit-smoke', packages: { aeterna_core: pkgEntry({ pass: 5, playerPass: 1, level: 'player', ...o }) } });
const pickCore = (doc, targets) => pickCell({ cell: 'qbox-gta5enhanced', package: 'aeterna_core', versions: { aeterna_core: '0.4.0-pilot.1' }, targets, evidence: [doc] });

test('a hand-edited file cannot claim a required test', () => {
  const required = TARGETS.required.aeterna_core;
  const notRun = required.map((name) => ({ name, state: 'GAP' }));
  const empty = claim({ notRun });
  assert.ok(validateEvidence(empty, TARGETS).some((e) => e.includes('level')));
  assert.deepEqual([pickCore(empty, TARGETS).level, pickCore(empty, TARGETS).requiredNotPassed], ['console', required]);
  assert.ok(validateEvidence(claim({ notRun, requiredPassed: required }), TARGETS).some((e) => e.includes('notRun')));
});

test('a required test added later lowers old evidence', () => {
  const old = claim({ requiredPassed: TARGETS.required.aeterna_core });
  assert.deepEqual(validateEvidence(old, TARGETS), []);
  const later = { ...TARGETS, required: { aeterna_core: [...TARGETS.required.aeterna_core, 'aeterna_core.new'] } };
  assert.deepEqual([pickCore(old, later).level, pickCore(old, later).requiredNotPassed], ['console', ['aeterna_core.new']]);
  assert.ok(validateEvidence(old, later).some((e) => e.includes('level')));
});

test('the writer records passed required tests and refuses an unknown state', () => {
  const write = (rows) => writeEvidence({ cell: 'qbox-gta5enhanced', source: 'kit-smoke', targets: TARGETS, report: report2({ rows }) });
  const row = (name, state) => ({ suite: 'core', name, kind: 'headless', state });
  assert.deepEqual(write([row('aeterna_core.fw_player', 'PASS')]).packages.aeterna_core.requiredPassed, ['aeterna_core.fw_player']);
  assert.throws(() => write([row('aeterna_core.a', 'PASS'), row('aeterna_core.b', 'ERROR')]), /state/);
});

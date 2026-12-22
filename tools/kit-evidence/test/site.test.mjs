import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSiteTable } from '../site.mjs';

const CLI = fileURLToPath(new URL('../tables.mjs', import.meta.url));
const CELL = 'qbox-gta5';
const TARGETS = {
  schema: 'aeterna.kit-targets/1',
  cells: { [CELL]: { framework: { name: 'qbx_core', version: '1.24.1' }, fxserver: '180' }, 'esx-gta5': { waits: 'ESX release' } },
  required: { aeterna_core: ['aeterna_core.fw_player'] },
};
const entry = (o = {}) => ({ version: '0.4.0', core: '0.4.0', date: '2026-12-22', commit: null, fxserver: '180', framework: { name: 'qbx_core', version: '1.24.1' }, level: 'console', pass: 3, playerPass: 0, fail: 0, missing: 0, requiredPassed: [], notRun: [], ...o });
const doc = (packages) => ({ schema: 'aeterna.kit-evidence/1', cell: CELL, source: 'kit-smoke', packages });
const table = (lang, e, versions = { aeterna_core: '0.4.0' }) => buildSiteTable({ lang, packages: ['aeterna_core'], versions, targets: TARGETS, evidenceByCell: { [CELL]: [doc({ aeterna_core: e })] } });

test('a package with required tests not passed is not shown as a full pass', () => {
  for (const [lang, line] of [['th', 'บางส่วนยังไม่ทดสอบ'], ['en', 'partly untested']]) {
    const part = table(lang, entry());
    assert.ok(part.includes(line) && part.includes('st-warn') && !part.includes('st-ok'), part);
    const full = table(lang, entry({ requiredPassed: ['aeterna_core.fw_player'] }));
    assert.ok(!full.includes(line) && full.includes('st-ok'), full);
  }
});

test('a package with checks not run is not green and shows the count', () => {
  const notRun = [{ name: 'aeterna_core.a', state: 'GAP' }, { name: 'aeterna_core.b', state: 'SKIP' }];
  for (const [lang, count, partial] of [['th', 'ไม่ได้รัน 2 ข้อ', 'บางส่วนยังไม่ทดสอบ'], ['en', '2 not run', 'partly untested']]) {
    const skipped = table(lang, entry({ notRun, requiredPassed: ['aeterna_core.fw_player'] }));
    assert.ok(skipped.includes('st-warn') && !skipped.includes('st-ok') && skipped.includes(`<span class="part">${count}</span>`) && !skipped.includes(partial), skipped);
    const both = table(lang, entry({ notRun }));
    assert.ok(both.includes(`<span class="part">${count}</span><br><span class="part">${partial}</span>`), both);
  }
});

test('each page is in one language and lists tested versions from the evidence', () => {
  const [th, en] = [table('th', entry()), table('en', entry({ fail: 1, level: 'none' }))];
  assert.ok(!th.includes('Tested') && th.includes('ทดสอบจากคอนโซล') && th.includes('รออัปสตรีม'));
  assert.ok(!/[\u0e00-\u0e7f]/.test(en) && en.includes('Test failed') && en.includes('Waits for upstream') && !en.includes('st-ok'));
  assert.ok(en.includes('Qbox · Legacy: qbx_core 1.24.1, b180, 2026-12-22'), en);
});

test('values are HTML-escaped and never emit {{', () => {
  const html = table('en', entry({ version: '<{{"&\'>', core: '0.4.0' }), { aeterna_core: '0.4.0' });
  const bad = table('en', entry(), { aeterna_core: '<{{"&\'>' });
  assert.ok(bad.includes('&lt;&#123;&#123;&quot;&amp;&#39;&gt;'), bad);
  assert.ok(!bad.includes('{{') && !html.includes('{{'));
});

test('--check names each stale site page; --write then --check passes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'kit-evidence-site-'));
  try {
    const [pkg, readme, th, en, cfg] = ['packages', 'README.md', 'th.html', 'en.html', 'resources.cfg'].map((f) => join(dir, f));
    mkdirSync(join(pkg, 'core'), { recursive: true });
    writeFileSync(join(pkg, 'core', 'fxmanifest.lua'), "name 'aeterna_core'\nversion '0.4.0'\n");
    writeFileSync(cfg, 'ensure aeterna_core\n');
    writeFileSync(join(dir, 'targets.json'), JSON.stringify(TARGETS));
    for (const f of [readme, th, en]) writeFileSync(f, '      <!-- kit-evidence:start -->\n      <!-- kit-evidence:end -->\n');
    const run = (mode) => spawnSync(process.execPath, [CLI, mode, '--evidence-dir', dir, '--readme', readme, '--site-th', th, '--site-en', en, '--resources-cfg', cfg, '--packages-dir', pkg], { encoding: 'utf8' });
    const miss = run('--check');
    assert.equal(miss.status, 1);
    for (const f of [readme, th, en]) assert.ok(miss.stderr.includes(f), miss.stderr);
    assert.equal(run('--write').status, 0);
    assert.equal(run('--check').status, 0);
    assert.match(readFileSync(th, 'utf8'), /start -->\n {6}<div class="table-scroll"><table class="kit-support">\n[\s\S]*\n {6}<!-- kit-evidence:end -->\n$/);
    writeFileSync(en, readFileSync(en, 'utf8').replace('Not tested', 'Tested'));
    const stale = run('--check');
    assert.deepEqual([stale.status, stale.stderr.includes(en), stale.stderr.includes(th), stale.stderr.includes(readme)], [1, true, false, false]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

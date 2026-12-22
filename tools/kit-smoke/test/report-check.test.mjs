import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkReport, toMarkdown } from '../report-check.mjs';

const CLI = fileURLToPath(new URL('../report-check.mjs', import.meta.url));
const tempDir = () => mkdtempSync(join(tmpdir(), 'kit-smoke-report-'));
const run = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });

function passingReport(overrides = {}) {
  return {
    schema: 'aeterna_testkit.report/2',
    runId: 'run-1',
    startedAt: '2026-12-07T00:00:00.000Z',
    ms: 1234,
    by: 'console',
    playerB: false,
    destructive: 'off',
    cancelled: false,
    complete: true,
    env: {
      fxserver: '180',
      gameBuild: null,
      resolution: null,
      gamename: 'gta5enhanced',
      framework: { name: 'qbx_core', version: '1.24.1' },
    },
    kit: { aeterna_core: '0.4.0' },
    counts: { PASS: 3, FAIL: 0, SKIP: 0, GAP: 1, MOCK: 0, MISSING: 0 },
    ok: true,
    rows: [...['a', 'b', 'c'].map((name) => ({ suite: 'core', name, state: 'PASS' })),
      { suite: 'core', name: 'boots', state: 'GAP', detail: 'later' }],
    ...overrides,
  };
}

test('checkReport passes a valid report and lists gaps without failing', () => {
  const result = checkReport(passingReport());
  assert.deepEqual([result.schemaErrors, result.failures, result.ok], [[], [], true]);
  assert.deepEqual(result.gaps, [{ suite: 'core', name: 'boots', state: 'GAP', detail: 'later' }]);
});

test('checkReport fails on FAIL and MISSING rows and cancellations', () => {
  const failRow = { suite: 'core', name: 'breaks', state: 'FAIL', detail: 'boom' };
  const failed = checkReport(passingReport({
    counts: { PASS: 0, FAIL: 1, SKIP: 0, GAP: 0, MOCK: 0, MISSING: 0 },
    rows: [failRow],
  }));
  assert.deepEqual([failed.ok, failed.failures], [false, [failRow]]);
  const missing = checkReport(passingReport({
    counts: { PASS: 0, FAIL: 0, SKIP: 0, GAP: 0, MOCK: 0, MISSING: 1 },
    rows: [{ suite: 'core', name: 'gone', state: 'MISSING', detail: 'not found' }],
  }));
  assert.equal(missing.ok, false);
  assert.equal(checkReport(passingReport({ cancelled: true })).ok, false);
});

test('checkReport reports schema errors and never throws on bad input', () => {
  const wrongSchema = checkReport(passingReport({ schema: 'wrong' }));
  assert.deepEqual([wrongSchema.ok, wrongSchema.schemaErrors.some((error) => error.includes('schema'))], [false, true]);
  const badCounts = checkReport(passingReport({ counts: { PASS: -1 } }));
  assert.deepEqual([badCounts.ok, badCounts.schemaErrors.length > 0], [false, true]);
  const nullResult = checkReport(null);
  assert.deepEqual([nullResult.ok, nullResult.schemaErrors.length], [false, 1]);
});

test('toMarkdown renders status, counts, failures and gaps', () => {
  const pass = toMarkdown(checkReport(passingReport()), { fw: 'dev', sha: 'abcdef123456' });
  assert.ok(pass.includes('### kit-smoke dev @ abcdef12'));
  assert.ok(pass.includes('gta5enhanced'));
  assert.ok(pass.includes('qbx_core 1.24.1'));
  assert.ok(pass.includes('**PASS**'));
  assert.ok(pass.includes('| PASS | FAIL | SKIP | GAP | MOCK | MISSING |'));
  assert.ok(pass.includes('| 3 | 0 | 0 | 1 | 0 | 0 |'));
  assert.ok(pass.includes('GAP (not blocking)'));
  assert.ok(pass.includes('core · boots · GAP · later'));
  const failed = toMarkdown(checkReport(passingReport({
    counts: { PASS: 0, FAIL: 1, SKIP: 0, GAP: 0, MOCK: 0, MISSING: 0 },
    rows: [{ suite: 'core', name: 'breaks', state: 'FAIL', detail: 'boom' }],
  })), { fw: 'dev', sha: 'abcdef123456' });
  assert.ok(failed.includes('**FAIL**'));
  assert.ok(failed.includes('core · breaks · FAIL · boom'));
});

test('report-check CLI returns 0, 1 and 2', () => {
  const dir = tempDir();
  try {
    const good = join(dir, 'good.json');
    writeFileSync(good, JSON.stringify(passingReport()));
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, JSON.stringify(passingReport({
      counts: { PASS: 0, FAIL: 1, SKIP: 0, GAP: 0, MOCK: 0, MISSING: 0 },
      rows: [{ suite: 'core', name: 'breaks', state: 'FAIL', detail: 'boom' }],
    })));
    const broken = join(dir, 'broken.json');
    writeFileSync(broken, '{not json');
    const ok = run([good, '--fw', 'dev', '--sha', 'abcdef123456']);
    assert.equal(ok.status, 0);
    assert.ok(ok.stdout.includes('**PASS**'));
    const fail = run([bad, '--fw', 'dev', '--sha', 'abcdef123456']);
    assert.equal(fail.status, 1);
    assert.ok(fail.stdout.includes('**FAIL**'));
    const invalid = run([broken, '--fw', 'dev', '--sha', 'abcdef123456']);
    assert.equal(invalid.status, 2);
    assert.notEqual(invalid.stderr, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('report-check refuses report 1 and an incomplete report', () => {
  const report1 = checkReport(passingReport({ schema: 'aeterna_testkit.report/1' }));
  assert.equal(report1.ok, false);
  assert.ok(report1.schemaErrors.some((error) => error.includes('aeterna_testkit.report/2')));

  const incomplete = checkReport(passingReport({ complete: false }));
  assert.deepEqual([incomplete.ok, incomplete.schemaErrors], [false, []]);
  assert.ok(toMarkdown(incomplete, { fw: 'qbox', sha: 'abcdef123456' }).includes('**FAIL**'));

  const missingComplete = passingReport();
  delete missingComplete.complete;
  const noComplete = checkReport(missingComplete);
  assert.equal(noComplete.ok, false);
  assert.ok(noComplete.schemaErrors.some((error) => error.includes('complete')));
});

test('counts must match the rows, with a PASS, known states and no duplicate', () => {
  const pass = { suite: 'core', name: 'a', state: 'PASS' };
  const counts = (o) => ({ PASS: 0, FAIL: 0, SKIP: 0, GAP: 0, MOCK: 0, MISSING: 0, ...o });
  const errors = (rows, c) => {
    const result = checkReport(passingReport({ rows, counts: counts(c) }));
    assert.equal(result.ok, false);
    return result.schemaErrors.join(' | ');
  };
  assert.match(errors([], {}), /no PASS row/);
  assert.match(errors([pass], { PASS: 3 }), /counts\.PASS does not match/);
  assert.match(errors([pass, { suite: 'core', name: 'b', state: 'ERROR' }], { PASS: 1 }), /unknown state/);
  assert.match(errors([pass, pass], { PASS: 2 }), /duplicate row/);
});

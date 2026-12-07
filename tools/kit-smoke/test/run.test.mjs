import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main, parseArgs } from '../run.mjs';
import { expectedFromCfg } from '../log-check.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const read = (path) => readFileSync(path, 'utf8');

function goodLog(fw) {
  const cfg = read(join(ROOT, 'recipes', fw, 'server.cfg'));
  return [...expectedFromCfg(cfg), 'aeterna_smoke_trigger'].map((name) => `Started resource ${name}`).join('\n');
}

function passingReport(overrides = {}) {
  return {
    schema: 'aeterna_testkit.report/1', runId: 'run-1', startedAt: '2030-01-01T00:00:00Z', ms: 1,
    by: 'console', playerB: false, destructive: false, cancelled: false, env: 'ci', kit: 'kit',
    counts: { PASS: 1, FAIL: 0, SKIP: 0, GAP: 0, MOCK: 0, MISSING: 0 }, ok: true, rows: [],
    ...overrides,
  };
}

function makeDeps(overrides = {}) {
  const calls = [];
  const files = new Map();
  const logs = [];
  const exec = (file, args, options = {}) => {
    calls.push({ file, args, options });
    const cmd = args.join(' ');
    if (file === 'git') return { status: 0, stdout: 'abcdef123456\n', stderr: '' };
    if (file === 'scp') return { status: 0, stdout: '', stderr: '' };
    if (cmd.includes('install.ps1')) return { status: 0, stdout: 'install ok qbox port 30170 image test\n', stderr: '' };
    if (cmd.includes('docker logs')) return { status: 0, stdout: overrides.log ?? '', stderr: '' };
    if (cmd.includes('type ') && overrides.report !== undefined) return { status: 0, stdout: overrides.report, stderr: '' };
    if (cmd.includes('type ')) return { status: 1, stdout: '', stderr: 'not found' };
    return { status: 0, stdout: '', stderr: '' };
  };
  return {
    calls, files, logs,
    deps: {
      exec, writeFile: (path, data) => files.set(path, data), readFile: read,
      mkdir: () => {}, now: overrides.now ?? (() => 1000000), sleep: async () => {},
      log: (line) => logs.push(line),
    },
  };
}

const outDir = () => join(tmpdir(), `kit-smoke-run-${process.pid}-${Math.random().toString(16).slice(2)}`);

function assertSafe(calls) {
  for (const { file, args, options } of calls) {
    const line = args.join(' ');
    if (file === 'ssh' || file === 'scp') {
      assert.ok(Number.isFinite(options.timeout) && options.timeout > 0, `${file} call needs a timeout`);
    }
    for (const secret of ['host.cfg', 'db.env', 'db.cfg']) {
      assert.equal(line.includes(secret), false, `${file} call touches ${secret}`);
    }
  }
}

test('parseArgs defaults host and timeout and accepts every option', () => {
  assert.deepEqual(parseArgs(['--fw', 'qbox']), { fw: 'qbox', host: 'pik-windows', timeoutMin: 25, keep: false });
  assert.deepEqual(parseArgs(['--fw', 'esx', '--host', 'h', '--kit-dir', '/k', '--out', '/o', '--keep', '--timeout-min', '10']),
    { fw: 'esx', host: 'h', kitDir: '/k', out: '/o', keep: true, timeoutMin: 10 });
});

test('parseArgs rejects missing and unknown frameworks and unknown options', () => {
  assert.throws(() => parseArgs([]), /--fw/);
  assert.throws(() => parseArgs(['--fw', 'vrp']), /unknown framework/);
  assert.throws(() => parseArgs(['--fw']), /needs a value/);
  assert.throws(() => parseArgs(['--fw', 'qbox', '--nope']), /unknown option/);
  assert.throws(() => parseArgs(['--fw', 'qbox', '--timeout-min', '0']), /positive/);
});

test('main happy path passes, writes the summary and redacted log, and tears down', async () => {
  const out = outDir();
  const { deps, calls, files } = makeDeps({
    log: `${goodLog('qbox')}\nset sv_licenseKey hidden-value`,
    report: JSON.stringify(passingReport()),
  });
  const code = await main(['--fw', 'qbox', '--out', out], deps);
  assert.equal(code, 0);
  assert.ok(files.get(join(out, 'summary.md')).includes('Log: PASS'));
  assert.ok(files.get(join(out, 'summary.md')).includes('**PASS**'));
  assert.equal(files.get(join(out, 'server.log')).includes('hidden-value'), false);
  assert.ok(files.has(join(out, 'latest.json')));
  assert.ok(calls.some((call) => call.args.join(' ').includes('teardown.ps1')));
  assertSafe(calls);
});

test('main fails on a fatal log before writing the trigger', async () => {
  const out = outDir();
  const { deps, calls, files } = makeDeps({
    log: `${goodLog('qbox')}\n[fatal] boom`,
    report: JSON.stringify(passingReport()),
  });
  const code = await main(['--fw', 'qbox', '--out', out], deps);
  assert.equal(code, 1);
  assert.equal(calls.some((call) => call.args.join(' ').includes('Set-Content')), false);
  assert.equal(files.has(join(out, 'latest.json')), false);
  assert.equal(JSON.parse(files.get(join(out, 'log-check.json'))).fatal, 1);
  assertSafe(calls);
});

test('main fails when the report has a FAIL row', async () => {
  const out = outDir();
  const report = JSON.stringify(passingReport({
    counts: { PASS: 0, FAIL: 1, SKIP: 0, GAP: 0, MOCK: 0, MISSING: 0 },
    rows: [{ suite: 'core', name: 'breaks', state: 'FAIL', detail: 'boom' }],
  }));
  const { deps, files } = makeDeps({ log: goodLog('qbox'), report });
  const code = await main(['--fw', 'qbox', '--out', out], deps);
  assert.equal(code, 1);
  assert.ok(files.has(join(out, 'latest.json')));
  assert.ok(files.get(join(out, 'summary.md')).includes('**FAIL**'));
});

test('main returns 3 when the report never appears', async () => {
  const out = outDir();
  let clock = 1000000;
  const { deps, calls } = makeDeps({
    log: goodLog('qbox'),
    now: () => { clock += 1000; return clock; },
  });
  const code = await main(['--fw', 'qbox', '--out', out], deps);
  assert.equal(code, 3);
  assert.equal(calls.some((call) => call.args.join(' ').includes('Set-Content')), true);
});

test('main skips teardown with --keep', async () => {
  const out = outDir();
  const { deps, calls } = makeDeps({ log: goodLog('qbox'), report: JSON.stringify(passingReport()) });
  const code = await main(['--fw', 'qbox', '--out', out, '--keep'], deps);
  assert.equal(code, 0);
  assert.equal(calls.some((call) => call.args.join(' ').includes('teardown.ps1')), false);
});

test('main returns 2 and names the missing kit zip', async () => {
  const kitDir = mkdtempSync(join(tmpdir(), 'kit-smoke-kit-'));
  try {
    const { deps, logs, calls } = makeDeps({ log: goodLog('qbox') });
    const code = await main(['--fw', 'qbox', '--kit-dir', kitDir, '--out', outDir()], deps);
    assert.equal(code, 2);
    assert.ok(logs.some((line) => line.includes('aeterna_core-0.3.0-pilot.1.zip')));
    assert.equal(calls.length, 0);
  } finally {
    rmSync(kitDir, { recursive: true, force: true });
  }
});

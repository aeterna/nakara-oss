import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main, parseArgs } from '../run.mjs';
import { expectedFromCfg } from '../log-check.mjs';
import { parseRecipe, releaseZipNames } from '../plan.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const read = (path) => readFileSync(path, 'utf8');

function goodLog(fw) {
  const cfg = read(join(ROOT, 'recipes', fw, 'server.cfg'));
  return [...expectedFromCfg(cfg), 'kitsmoke_trigger'].map((name) => `Started resource ${name}`).join('\n');
}

function passingReport(overrides = {}) {
  return {
    schema: 'aeterna_testkit.report/2', runId: 'run-1', startedAt: '2030-01-01T00:00:00Z', ms: 1,
    by: 'console', playerB: false, destructive: 'off', cancelled: false, complete: true,
    env: {
      fxserver: '180', gameBuild: null, resolution: null, gamename: 'gta5enhanced',
      framework: { name: 'qbx_core', version: '1.24.1' },
    },
    kit: { aeterna_core: '0.4.0' },
    counts: { PASS: 1, FAIL: 0, SKIP: 0, GAP: 0, MOCK: 0, MISSING: 0 }, ok: true,
    rows: [{ suite: 'core', name: 'boots', state: 'PASS', detail: 'ok' }],
    ...overrides,
  };
}

function makeDeps(overrides = {}) {
  const calls = [];
  const files = new Map();
  const logs = [];
  let triggered = false;
  let reportReads = 0;
  const exec = (file, args, options = {}) => {
    calls.push({ file, args, options });
    const cmd = args.join(' ');
    if (cmd.includes('Set-Content')) triggered = true;
    if (file === 'git') return { status: 0, stdout: 'abcdef123456\n', stderr: '' };
    if (file === 'scp') return { status: 0, stdout: '', stderr: '' };
    if (cmd.includes('install.ps1')) return { status: 0, stdout: 'install ok qbox port 30170 image test\n', stderr: '' };
    if (cmd.includes('docker inspect')) return { status: 0, stdout: overrides.running ?? 'true\n', stderr: '' };
    if (cmd.includes('docker logs')) return { status: 0, stdout: (triggered && overrides.logAfter) || (overrides.log ?? ''), stderr: overrides.logStderr ?? '' };
    if (cmd.includes('type ') && overrides.reports !== undefined) {
      const value = overrides.reports[Math.min(reportReads, overrides.reports.length - 1)];
      reportReads += 1;
      return value === undefined
        ? { status: 1, stdout: '', stderr: 'not found' }
        : { status: 0, stdout: value, stderr: '' };
    }
    if (cmd.includes('type ') && overrides.report !== undefined) {
      return triggered
        ? { status: 0, stdout: overrides.report, stderr: '' }
        : { status: 1, stdout: '', stderr: 'not found' };
    }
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

test('no file under tools/kit-smoke mentions the old trigger resource name', () => {
  const oldName = 'aeterna_' + 'smoke_trigger';
  const root = join(ROOT, 'tools', 'kit-smoke');
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
  for (const file of walk(root)) {
    assert.equal(read(file).includes(oldName), false, `${file} mentions ${oldName}`);
  }
});

test('main happy path passes, writes the summary and redacted log, and tears down', async () => {
  const out = outDir();
  const { deps, calls, files } = makeDeps({
    log: `${goodLog('qbox')}\n\x1b[32m[11:14:18] [ info]\x1b[0m booted\nset sv_licenseKey hidden-value`,
    report: JSON.stringify(passingReport()),
  });
  const code = await main(['--fw', 'qbox', '--out', out], deps);
  assert.equal(code, 0);
  assert.ok(files.get(join(out, 'summary.md')).includes('Log: PASS'));
  assert.ok(files.get(join(out, 'summary.md')).includes('**PASS**'));
  assert.equal(files.get(join(out, 'server.log')).includes('hidden-value'), false);
  assert.equal(files.get(join(out, 'server.log')).includes('\x1b'), false);
  assert.ok(files.has(join(out, 'latest.json')));
  const teardown = calls.find((call) => call.file === 'ssh' && call.args.join(' ').includes('teardown.ps1'));
  assert.ok(teardown, 'ssh runs teardown.ps1 without --keep');
  assert.equal(teardown.args.join(' ').includes('--keep'), false);
  const scp = calls.filter((call) => call.file === 'scp');
  const destinations = scp.map((call) => call.args[call.args.length - 1]);
  assert.ok(destinations.includes('pik-windows:C:/aeterna-smoke/qbox-in/server.cfg.template'), 'uploads server.cfg.template');
  const triggerUpload = scp.find((call) => call.args.some((arg) => String(arg).endsWith(join('trigger', 'kitsmoke_trigger'))));
  assert.ok(triggerUpload, 'uploads the trigger folder');
  assert.equal(triggerUpload.args[triggerUpload.args.length - 1], 'pik-windows:C:/aeterna-smoke/qbox-in/',
    'trigger folder lands directly under -In');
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
  assert.equal(calls.some((call) => call.file === 'ssh' && call.args.join(' ').includes('teardown.ps1')), false);
});

test('main ignores a stale report whose runId did not change', async () => {
  const out = outDir();
  let clock = 1000000;
  const stale = JSON.stringify(passingReport({ runId: 'run-1', startedAt: '2030-01-01T00:00:00Z' }));
  const { deps } = makeDeps({
    log: goodLog('qbox'),
    reports: [stale, stale],
    now: () => { clock += 1000; return clock; },
  });
  const code = await main(['--fw', 'qbox', '--out', out], deps);
  assert.equal(code, 3);
});

test('main accepts a new runId even when its startedAt is older', async () => {
  const out = outDir();
  const { deps, files } = makeDeps({
    log: goodLog('qbox'),
    reports: [
      JSON.stringify(passingReport({ runId: 'run-old', startedAt: '2030-01-01T00:00:00Z' })),
      JSON.stringify(passingReport({ runId: 'run-new', startedAt: '1969-12-31T23:59:00Z' })),
    ],
  });
  const code = await main(['--fw', 'qbox', '--out', out], deps);
  assert.equal(code, 0);
  assert.equal(JSON.parse(files.get(join(out, 'latest.json'))).runId, 'run-new');
});

test('main reads Started resource lines from docker logs stderr too', async () => {
  const out = outDir();
  let clock = 1000000;
  const lines = goodLog('qbox').split('\n');
  const half = Math.ceil(lines.length / 2);
  const { deps } = makeDeps({
    log: lines.slice(0, half).join('\n'),
    logStderr: lines.slice(half).join('\n'),
    report: JSON.stringify(passingReport()),
    now: () => { clock += 1000; return clock; },
  });
  const code = await main(['--fw', 'qbox', '--out', out], deps);
  assert.equal(code, 0);
});

test('main returns 2 and names the missing kit zip', async () => {
  const kitDir = mkdtempSync(join(tmpdir(), 'kit-smoke-kit-'));
  try {
    const { deps, logs, calls } = makeDeps({ log: goodLog('qbox') });
    const code = await main(['--fw', 'qbox', '--kit-dir', kitDir, '--out', outDir()], deps);
    assert.equal(code, 2);
    assert.ok(logs.some((line) => line.includes('aeterna_core-0.4.0-pilot.2.zip')));
    assert.equal(calls.length, 0);
  } finally {
    rmSync(kitDir, { recursive: true, force: true });
  }
});

test('the esx-gta5enhanced cell waits and starts nothing', async () => {
  const { deps, calls, files, logs } = makeDeps();
  const code = await main(['--cell', 'esx-gta5enhanced', '--out', outDir()], deps);
  assert.equal(code, 0);
  assert.equal(calls.length, 0);
  assert.equal(files.size, 0);
  assert.equal(logs.length, 1);
  assert.ok(logs[0].includes('esx-gta5enhanced'));
  assert.ok(logs[0].includes('an ESX release that runs on Lua 5.5'));
});

test('--cell and --fw together is a usage error', async () => {
  assert.throws(() => parseArgs(['--cell', 'qbox-gta5', '--fw', 'qbox']), /together/);
  const { deps, calls, logs } = makeDeps();
  const code = await main(['--cell', 'qbox-gta5', '--fw', 'qbox', '--out', outDir()], deps);
  assert.equal(code, 2);
  assert.equal(calls.length, 0);
  assert.ok(logs.some((line) => line.includes('together')));
});

test('a license server 429 is a tool problem', async () => {
  const out = outDir();
  const { deps, calls, files, logs } = makeDeps({
    log: '[fatal] Could not authenticate server license key: HTTP 429',
    report: JSON.stringify(passingReport()),
  });
  const code = await main(['--cell', 'qbox-gta5', '--out', out], deps);
  assert.equal(code, 3);
  assert.equal(calls.some((call) => call.args.join(' ').includes('Set-Content')), false);
  assert.ok(logs.some((line) => /wait/i.test(line) && /repeat/i.test(line)));
  assert.equal(JSON.parse(files.get(join(out, 'log-check.json'))).rateLimited, true);
});

test('main uses cell names for host folders, containers and plan', async () => {
  const out = outDir();
  const { deps, calls, files } = makeDeps({
    log: goodLog('qbox'),
    report: JSON.stringify(legacyReport()),
  });
  const code = await main(['--cell', 'qbox-gta5', '--out', out], deps);
  assert.equal(code, 0);
  const plan = JSON.parse(files.get(join(out, 'plan.json')));
  assert.deepEqual([plan.cell, plan.fw, plan.port, plan.image],
    ['qbox-gta5', 'qbox', 30190, 'game-server-fxserver-legacy:38435']);
  assert.ok(calls.some((c) => c.file === 'ssh' && c.args.join(' ').includes('-Fw qbox-gta5 -In C:\\aeterna-smoke\\qbox-gta5-in')));
  assert.ok(calls.some((c) => c.file === 'ssh' && c.args.join(' ').includes('docker logs --tail 20000 aeterna-smoke-qbox-gta5')));
  assert.ok(calls.some((c) => c.file === 'ssh' && c.args.join(' ').includes('teardown.ps1 -Fw qbox-gta5')));
  assertSafe(calls);
});

function legacyReport(env = {}) {
  return passingReport({ env: { ...passingReport().env, gamename: 'gta5', fxserver: '38435', ...env } });
}

async function runWith(overrides, args = ['--fw', 'qbox']) {
  const out = outDir();
  const made = makeDeps({ log: goodLog('qbox'), report: JSON.stringify(passingReport()), ...overrides });
  const code = await main([...args, '--out', out], made.deps);
  return { ...made, code, summary: made.files.get(join(out, 'summary.md')), latest: made.files.get(join(out, 'latest.json')) };
}

test('a script error or a stopped container after the report fails the run', async () => {
  const script = await runWith({ logAfter: `${goodLog('qbox')}\nSCRIPT ERROR: during tests` });
  assert.deepEqual([script.code, /Log: FAIL .* script errors 1/.test(script.summary)], [1, true]);
  const stopped = await runWith({ running: 'false\n' });
  assert.deepEqual([stopped.code, /container stopped/.test(stopped.summary)], [1, true]);
});

test('a report that is not from the cell fails', async () => {
  for (const env of [{ gamename: 'gta5enhanced' }, { fxserver: '1' }, { framework: { name: 'qbx_core', version: '1.0.0' } },
    { framework: { name: 'es_extended', version: '1.24.1' } }]) {
    const run = await runWith({ report: JSON.stringify(legacyReport(env)) }, ['--cell', 'qbox-gta5']);
    assert.deepEqual([run.code, /does not match the cell/.test(run.summary)], [1, true], JSON.stringify(env));
  }
});

test('the heading names the commit only with --kit-dir', async () => {
  const released = await runWith({});
  assert.match(released.summary, /### kit-smoke qbox @ released zips\n/);
  assert.equal(released.calls.some((call) => call.file === 'git'), false);
  const kitDir = mkdtempSync(join(tmpdir(), 'kit-smoke-kit-'));
  try {
    for (const name of releaseZipNames(parseRecipe(read(join(ROOT, 'recipes', 'qbox', 'recipe.yaml'))))) writeFileSync(join(kitDir, name), '');
    assert.match((await runWith({}, ['--fw', 'qbox', '--kit-dir', kitDir])).summary, /### kit-smoke qbox @ abcdef12\n/);
  } finally { rmSync(kitDir, { recursive: true, force: true }); }
});

test('row details are redacted in latest.json and summary.md', async () => {
  const report = passingReport({
    counts: { PASS: 1, FAIL: 1, SKIP: 0, GAP: 0, MOCK: 0, MISSING: 0 },
    rows: [{ suite: 'core', name: 'a', state: 'PASS' }, { suite: 'core', name: 'b', state: 'FAIL', detail: 'Pwd=invented', expected: 'Pwd=invented' }],
  });
  const run = await runWith({ report: JSON.stringify(report) });
  assert.equal(`${run.latest}${run.summary}`.includes('invented'), false);
  assert.match(run.summary, /core · b · FAIL · \[redacted\]/);
});

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkLog, expectedFromCfg, redact, stripAnsi } from './log-check.mjs';
import { parseRecipe, releaseZipNames, toPlan } from './plan.mjs';
import { checkReport, toMarkdown } from './report-check.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const FRAMEWORKS = ['qbox', 'esx'];
const POLL_MS = 10000;
const LOG_WAIT_MS = 8 * 60 * 1000;
const REPORT_WAIT_MS = 5 * 60 * 1000;
const SSH_TIMEOUT = 120000;
const SCP_TIMEOUT = 600000;
const DOCKER_TIMEOUT = 60000;
const GIT_TIMEOUT = 15000;

const defaultDeps = {
  exec: (file, args, options = {}) => spawnSync(file, args, { encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: options.timeout }),
  writeFile: (path, data) => writeFileSync(path, data),
  readFile: (path) => readFileSync(path, 'utf8'),
  mkdir: (path) => mkdirSync(path, { recursive: true }),
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log: (line) => process.stdout.write(`${line}\n`),
};

function stamp(ms) {
  const d = new Date(ms);
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}-${two(d.getUTCHours())}${two(d.getUTCMinutes())}${two(d.getUTCSeconds())}`;
}

function runIdOf(value) {
  return value && typeof value === 'object' && value.runId !== undefined ? value.runId : null;
}

function listZips(dir) {
  const zips = {};
  for (const name of readdirSync(dir).sort()) {
    if (name.toLowerCase().endsWith('.zip')) zips[name] = join(dir, name);
  }
  return zips;
}

function listSuffix(dir, suffix) {
  return readdirSync(dir).filter((name) => name.endsWith(suffix)).sort().map((name) => join(dir, name));
}

/** Parse runner arguments, defaulting host and timeout and rejecting unknown options or frameworks. */
export function parseArgs(argv) {
  const args = { host: 'pik-windows', timeoutMin: 25, keep: false };
  const value = (i, flag) => {
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) throw new Error(`${flag} needs a value`);
    return next;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--fw') { args.fw = value(i, arg); i += 1; }
    else if (arg === '--host') { args.host = value(i, arg); i += 1; }
    else if (arg === '--kit-dir') { args.kitDir = value(i, arg); i += 1; }
    else if (arg === '--out') { args.out = value(i, arg); i += 1; }
    else if (arg === '--timeout-min') { args.timeoutMin = Number(value(i, arg)); i += 1; }
    else if (arg === '--keep') args.keep = true;
    else if (arg.startsWith('--')) throw new Error(`unknown option: ${arg}`);
    else throw new Error(`unexpected argument: ${arg}`);
  }
  if (args.fw === undefined) throw new Error('usage: run.mjs --fw <qbox|esx> [--host <name>] [--kit-dir <dir>] [--out <dir>] [--keep] [--timeout-min <n>]');
  if (!FRAMEWORKS.includes(args.fw)) throw new Error(`unknown framework: ${args.fw} (qbox or esx)`);
  if (!Number.isFinite(args.timeoutMin) || args.timeoutMin <= 0) throw new Error('--timeout-min must be a positive number');
  return args;
}

/** Run the kit-smoke gate for one framework and return its exit code. */
export async function main(argv, deps = {}) {
  const d = { ...defaultDeps, ...deps };
  let args;
  try { args = parseArgs(argv); }
  catch (error) { d.log(`kit-smoke: ${error.message}`); return 2; }

  const fw = args.fw;
  let template;
  let plan;
  let kitZips = {};
  try {
    const tasks = parseRecipe(d.readFile(join(ROOT, 'recipes', fw, 'recipe.yaml')));
    template = d.readFile(join(ROOT, 'recipes', fw, 'server.cfg'));
    if (args.kitDir !== undefined) {
      kitZips = listZips(args.kitDir);
      const missing = releaseZipNames(tasks).filter((name) => !Object.hasOwn(kitZips, name));
      if (missing.length) { d.log(`kit-smoke: missing kit zips: ${missing.join(', ')}`); return 2; }
    }
    plan = toPlan(tasks, { fw, kitZips });
  } catch (error) {
    d.log(`kit-smoke: ${error.message}`);
    return 2;
  }

  const out = args.out ?? join(tmpdir(), 'kit-smoke', `${fw}-${stamp(d.now())}`);
  try { d.mkdir(out); } catch (error) { d.log(`kit-smoke: cannot create ${out}: ${error.message}`); return 3; }
  const planPath = join(out, 'plan.json');
  d.writeFile(planPath, `${JSON.stringify(plan, null, 2)}\n`);

  const host = args.host;
  const remoteIn = `C:\\aeterna-smoke\\${fw}-in`;
  const remoteScp = `${host}:C:/aeterna-smoke/${fw}-in/`;
  const remoteData = `C:\\aeterna-smoke\\${fw}\\server-data`;
  const remoteTrigger = `${remoteData}\\resources\\[smoke]\\kitsmoke_trigger\\trigger.txt`;
  const remoteReport = `${remoteData}\\resources\\[aeterna_kit]\\aeterna_testkit\\reports\\latest.json`;
  const expected = [...expectedFromCfg(template), 'kitsmoke_trigger'];
  const ok = (result) => Boolean(result) && result.status === 0;
  const text = (result) => String((result && result.stdout) || '');
  let uploaded = false;

  try {
    const clean = `powershell -NoProfile -Command "Remove-Item -LiteralPath '${remoteIn}' -Recurse -Force -ErrorAction SilentlyContinue; New-Item -ItemType Directory -Force -Path '${remoteIn}\\kit' | Out-Null"`;
    if (!ok(d.exec('ssh', [host, clean], { timeout: SSH_TIMEOUT }))) {
      d.log('kit-smoke: cannot prepare the host folder');
      return 3;
    }

    const scp = (sources, destination) => d.exec('scp', ['-r', ...sources, destination], { timeout: SCP_TIMEOUT });
    const uploads = [
      scp([planPath], remoteScp),
      scp([join(ROOT, 'recipes', fw, 'server.cfg')], `${remoteScp}server.cfg.template`),
      scp(listSuffix(join(ROOT, 'tools', 'kit-smoke', 'win'), '.ps1'), remoteScp),
      scp([join(ROOT, 'tools', 'kit-smoke', 'trigger', 'kitsmoke_trigger')], remoteScp),
    ];
    if (Object.keys(kitZips).length) uploads.push(scp(Object.values(kitZips), `${remoteScp}kit/`));
    if (uploads.some((result) => !ok(result))) { d.log('kit-smoke: upload failed'); return 3; }
    uploaded = true;

    const install = d.exec('ssh', [host, 'powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
      `${remoteIn}\\install.ps1`, '-Fw', fw, '-In', remoteIn], { timeout: Math.max(60000, args.timeoutMin * 60000) });
    if (!ok(install) || !/^install ok /m.test(text(install))) { d.log('kit-smoke: install failed'); return 3; }

    const logStart = d.now();
    let logText = '';
    let logResult = checkLog('', { expected });
    let logTimedOut = false;
    for (;;) {
      const logged = d.exec('ssh', [host, 'docker', 'logs', '--tail', '20000', `aeterna-smoke-${fw}`], { timeout: DOCKER_TIMEOUT });
      if (ok(logged)) logText = `${text(logged)}\n${String(logged.stderr || '')}`;
      logResult = checkLog(logText, { expected });
      if (logResult.ok || logResult.fatal > 0 || logResult.missing.length === 0) break;
      if (d.now() - logStart >= LOG_WAIT_MS) { logTimedOut = true; break; }
      await d.sleep(POLL_MS);
    }
    const redacted = logText.split(/\r?\n/).map((line) => redact(stripAnsi(line))).filter((line) => line !== null).join('\n');
    d.writeFile(join(out, 'server.log'), redacted ? `${redacted}\n` : '');
    d.writeFile(join(out, 'log-check.json'), `${JSON.stringify(logResult, null, 2)}\n`);
    if (logTimedOut) { d.log('kit-smoke: server log did not settle within 8 minutes'); return 3; }
    if (!logResult.ok) {
      d.log(`kit-smoke: log check failed (fatal ${logResult.fatal}, script errors ${logResult.scriptErrors}, missing ${logResult.missing.join(', ') || '0'})`);
      return 1;
    }

    const previousRead = d.exec('ssh', [host, 'type', remoteReport], { timeout: SSH_TIMEOUT });
    let previousRunId = null;
    if (ok(previousRead)) {
      try { previousRunId = runIdOf(JSON.parse(text(previousRead))); }
      catch { /* the testkit has not written the report yet */ }
    }

    const writtenMs = d.now();
    const id = `kit-smoke-${writtenMs}`;
    const trigger = `powershell -NoProfile -Command "Set-Content -LiteralPath '${remoteTrigger}' -Value '${id}' -Encoding ascii"`;
    if (!ok(d.exec('ssh', [host, trigger], { timeout: SSH_TIMEOUT }))) { d.log('kit-smoke: cannot write the trigger'); return 3; }

    const reportStart = d.now();
    let report = null;
    let reportText = '';
    let reportTimedOut = false;
    for (;;) {
      const read = d.exec('ssh', [host, 'type', remoteReport], { timeout: SSH_TIMEOUT });
      if (ok(read)) {
        const json = text(read);
        try {
          const candidate = JSON.parse(json);
          if (candidate && typeof candidate === 'object' && runIdOf(candidate) !== previousRunId) {
            report = candidate;
            reportText = json;
            break;
          }
        } catch { /* the testkit has not written the report yet */ }
      }
      if (d.now() - reportStart >= REPORT_WAIT_MS) { reportTimedOut = true; break; }
      await d.sleep(POLL_MS);
    }
    if (reportTimedOut) { d.log('kit-smoke: report never appeared within 5 minutes'); return 3; }
    d.writeFile(join(out, 'latest.json'), reportText);

    const shaResult = d.exec('git', ['rev-parse', 'HEAD'], { timeout: GIT_TIMEOUT });
    const sha = ok(shaResult) ? text(shaResult).trim() : 'unknown';
    const result = checkReport(report);
    const logLine = `Log: ${logResult.ok ? 'PASS' : 'FAIL'} · fatal ${logResult.fatal} · script errors ${logResult.scriptErrors} · started ${logResult.started.length} · missing ${logResult.missing.length ? logResult.missing.join(', ') : '0'}`;
    const summary = `${logLine}\n\n${toMarkdown(result, { fw, sha })}\n`;
    d.writeFile(join(out, 'summary.md'), summary);
    d.log(summary.trimEnd());
    return result.ok ? 0 : 1;
  } finally {
    if (uploaded && !args.keep) {
      const torn = d.exec('ssh', [host, 'powershell', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
        `${remoteIn}\\teardown.ps1`, '-Fw', fw], { timeout: SSH_TIMEOUT });
      d.log(ok(torn) ? 'kit-smoke: teardown ok' : 'kit-smoke: teardown failed; containers may remain');
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }).catch((error) => {
    process.stderr.write(`kit-smoke: ${error.message}\n`);
    process.exitCode = 3;
  });
}

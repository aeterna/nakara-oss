#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { builtinChecks } from '../src/checks/index.js';
import commands from '../src/commands/index.js';
import { loadConfig, runChecks } from '../src/index.js';
import { format } from '../src/report.js';
import { runSafety } from '../src/safety/index.js';

const USAGE = `fivem-devkit <command> [options]

commands:
  check [ids...]     run static checks (all enabled checks by default)
  doctor [folder]    check a server install (default: current directory; --target enhanced)
  safety [paths...]  scan for dangerous code + capability violations (default: config roots)
  scan [folder]      scan a third-party script before you install it; needs no config (default: current directory)
  guard-migrate <folder> [--patch <file>]
                     emit a unified diff moving server net events onto AeternaGuard.event
  list               list built-in checks

options:
  --config <file>    config file (default: ./.fivem-devkit.json)
  --format <fmt>     text | json | github   (default: github when $GITHUB_ACTIONS, else text)
  --cwd <dir>        project root (default: current directory)
  --target <name>    target for doctor (enhanced)
`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    config: { type: 'string' },
    format: { type: 'string' },
    cwd: { type: 'string' },
    patch: { type: 'string' },
    target: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});

const [cmd, ...rest] = positionals;
if (values.help || !cmd) {
  process.stdout.write(USAGE);
  process.exit(cmd ? 0 : 2);
}

const cwd = values.cwd ? new URL(values.cwd, `file://${process.cwd()}/`).pathname : process.cwd();
const fmt = values.format ?? (process.env.GITHUB_ACTIONS ? 'github' : 'text');

try {
  if (values.target !== undefined && cmd !== 'doctor') throw new Error('--target is only supported with doctor');
  const config = loadConfig(cwd, values.config);
  let findings;
  let result;
  if (cmd === 'list') {
    for (const c of builtinChecks) console.log(`${c.id.padEnd(24)} ${c.description}`);
    process.exit(0);
  } else if (cmd === 'check') {
    findings = await runChecks({ cwd, config, only: rest });
  } else if (cmd === 'safety') {
    findings = await runSafety({ cwd, config, paths: rest });
  } else if (cmd === 'doctor' || cmd === 'scan') {
    const cmdArgs = cmd === 'doctor' && values.target !== undefined ? ['--target', values.target, ...rest] : rest;
    result = await commands[cmd]({ cwd, args: cmdArgs, format: fmt });
    findings = result.findings;
  } else if (cmd === 'guard-migrate') {
    const gmArgs = values.patch !== undefined ? [...rest, '--patch', values.patch] : rest;
    result = await commands['guard-migrate']({ cwd, args: gmArgs, format: fmt });
    if (result.diff && values.patch === undefined) process.stdout.write(result.diff);
    for (const r of result.reported) process.stderr.write(`${r.file}:${r.line}: ${r.reason}\n`);
    if (result.message) process.stderr.write(`${result.message}\n`);
    process.exit(result.exitCode);
  } else {
    process.stderr.write(`unknown command: ${cmd}\n\n${USAGE}`);
    process.exit(2);
  }
  if (result) {
    const errors = findings.filter((f) => f.severity === 'error');
    const warnings = findings.filter((f) => f.severity === 'warn');
    const reportFindings = fmt === 'json' ? findings : findings.map((f) => ({ ...f, check: f.id }));
    if (findings.length) console.log(format(reportFindings, fmt, cwd));
    const notScanned = result.notScanned ?? 0;
    const suffix = cmd === 'scan' ? `, ${notScanned} file${notScanned === 1 ? '' : 's'} not scanned` : '';
    const summary = `\n${cmd}: ${errors.length} error(s), ${warnings.length} warning(s)${suffix}`;
    // JSON output stays one parseable document on stdout; the human summary goes to stderr.
    if (fmt === 'json') process.stderr.write(`${summary}\n`);
    else console.log(summary);
    process.exit(result.exitCode);
  }
  const errors = findings.filter((f) => f.severity !== 'warn');
  if (findings.length) console.log(format(findings, fmt, cwd));
  console.log(`\n${cmd}: ${errors.length} error(s), ${findings.length - errors.length} warning(s)`);
  process.exit(errors.length ? 1 : 0);
} catch (err) {
  console.error(`fivem-devkit: ${err.message}`);
  process.exit(2);
}

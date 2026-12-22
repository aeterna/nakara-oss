import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SECRET_PATTERNS = [/license\s?key/i, /mysql:\/\//i, /(?:rcon_)?password/i];
const LICENSE_429_PATTERN = /(?:HTTP(?:\s+(?:error|status|code))?\s*:?\s*429\b|\b429\s+Too\s+Many\s+Requests\b|(?:license(?:\s+server)?|keymaster|authenticate)[^=\n]*\b429\b)/i;

/** Remove ANSI CSI colour codes so console text can be matched as plain text. */
export function stripAnsi(line) {
  return line.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '');
}

/** Return null for a secret-looking console line, otherwise the line unchanged. */
export function redact(line) {
  return SECRET_PATTERNS.some((pattern) => pattern.test(line)) ? null : line;
}

/** Return ordered unique resource names from ensure lines in a server.cfg. */
export function expectedFromCfg(cfgText) {
  const names = [];
  for (const line of cfgText.split(/\r?\n/)) {
    if (/^\s*#/.test(line)) continue;
    const match = /^\s*ensure\s+(\S+)/.exec(line);
    if (!match || match[1].startsWith('[') || names.includes(match[1])) continue;
    names.push(match[1]);
  }
  return names;
}

/** Summarize a console log against expected resources and report whether it passed. */
export function checkLog(text, { expected = [] } = {}) {
  let fatal = 0;
  let scriptErrors = 0;
  let rateLimited = false;
  const started = [];
  const couldntStart = [];
  for (const raw of text.split(/\r?\n/)) {
    const plain = stripAnsi(raw);
    if (!/sv_licenseKey/i.test(plain) && LICENSE_429_PATTERN.test(plain)) rateLimited = true;
    const line = redact(plain);
    if (line === null) continue;
    if (/\[fatal\]/i.test(line)) fatal += 1;
    if (/SCRIPT ERROR|Error loading script|stack traceback/.test(line)) scriptErrors += 1;
    const match = /Started resource (\S+)/.exec(line);
    if (match && !started.includes(match[1])) started.push(match[1]);
    if (/Couldn't start resource|Couldn't find resource|Failed to start/.test(line)) couldntStart.push(line.trim());
  }
  const missing = expected.filter((name) => !started.includes(name));
  const ok = !rateLimited && fatal === 0 && scriptErrors === 0 && couldntStart.length === 0 && missing.length === 0;
  return { fatal, scriptErrors, rateLimited, started, couldntStart, missing, ok };
}

function parseArgs(argv) {
  const cfgs = [];
  let logFile;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--cfg') {
      if (argv[i + 1] === undefined) throw new Error('--cfg needs a file');
      cfgs.push(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--')) throw new Error(`unknown option: ${arg}`);
    else if (logFile === undefined) logFile = arg;
    else throw new Error(`unexpected argument: ${arg}`);
  }
  if (logFile === undefined) throw new Error('usage: log-check.mjs <log-file> [--cfg <server.cfg> ...]');
  return { logFile, cfgs };
}

function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); }
  catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 2; return; }
  const expected = [];
  let text;
  try {
    text = readFileSync(args.logFile, 'utf8');
    for (const cfg of args.cfgs) {
      for (const name of expectedFromCfg(readFileSync(cfg, 'utf8'))) {
        if (!expected.includes(name)) expected.push(name);
      }
    }
  } catch (error) { process.stderr.write(`cannot read file: ${error.message}\n`); process.exitCode = 2; return; }
  const result = checkLog(text, { expected });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (result.rateLimited) {
    process.stderr.write('license server returned HTTP 429; wait and repeat\n');
    process.exitCode = 3;
    return;
  }
  process.exitCode = result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

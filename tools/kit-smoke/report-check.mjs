import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SCHEMA_ID = 'aeterna_testkit.report/2';
const REQUIRED_KEYS = ['schema', 'runId', 'startedAt', 'ms', 'by', 'playerB', 'destructive', 'cancelled', 'complete',
  'env', 'kit', 'counts', 'ok', 'rows'];
const COUNT_KEYS = ['PASS', 'FAIL', 'SKIP', 'GAP', 'MOCK', 'MISSING'];
const FRAMEWORKS = ['qbx_core', 'es_extended', 'standalone'];
const zeroCounts = () => ({ PASS: 0, FAIL: 0, SKIP: 0, GAP: 0, MOCK: 0, MISSING: 0 });

/** Check an aeterna_testkit report and return its schema errors, counts, failures and gaps. */
export function checkReport(report) {
  if (report === null || typeof report !== 'object' || Array.isArray(report)) {
    return {
      ok: false, schemaErrors: ['report must be an object'], counts: zeroCounts(), failures: [], gaps: [],
      gamename: '', framework: null,
    };
  }
  const schemaErrors = [];
  if (report.schema !== SCHEMA_ID) schemaErrors.push(`schema must be ${SCHEMA_ID}`);
  for (const key of REQUIRED_KEYS) if (!(key in report)) schemaErrors.push(`missing key: ${key}`);
  if ('complete' in report && typeof report.complete !== 'boolean') {
    schemaErrors.push('complete must be a boolean');
  }
  let gamename = '';
  let framework = null;
  if (report.env === null || typeof report.env !== 'object' || Array.isArray(report.env)) {
    if ('env' in report) schemaErrors.push('env must be an object');
  } else {
    if (typeof report.env.gamename === 'string') gamename = report.env.gamename;
    else schemaErrors.push('env.gamename must be a string');
    const fw = report.env.framework;
    if (fw === null || typeof fw !== 'object' || Array.isArray(fw)) {
      schemaErrors.push('env.framework must be an object');
    } else if (!FRAMEWORKS.includes(fw.name) || (fw.version !== null && typeof fw.version !== 'string')) {
      schemaErrors.push('env.framework must have valid name and version');
    } else {
      framework = { name: fw.name, version: fw.version };
    }
  }
  const counts = zeroCounts();
  for (const key of COUNT_KEYS) {
    const value = report.counts && typeof report.counts === 'object' ? report.counts[key] : undefined;
    if (Number.isInteger(value) && value >= 0) counts[key] = value;
    else schemaErrors.push(`counts.${key} must be a non-negative integer`);
  }
  if (!Array.isArray(report.rows)) schemaErrors.push('rows must be an array');
  const failures = [];
  const gaps = [];
  const recount = zeroCounts();
  const seen = new Set();
  for (const row of Array.isArray(report.rows) ? report.rows : []) {
    if (!row || typeof row !== 'object') { schemaErrors.push('row must be an object'); continue; }
    if (COUNT_KEYS.includes(row.state)) recount[row.state] += 1;
    else schemaErrors.push(`unknown state: ${row.state}`);
    const key = JSON.stringify([row.suite, row.name]);
    if (seen.has(key)) schemaErrors.push(`duplicate row: ${row.suite} ${row.name}`);
    seen.add(key);
    const item = { suite: row.suite, name: row.name, state: row.state, detail: row.detail };
    if (row.state === 'FAIL' || row.state === 'MISSING') failures.push(item);
    if (row.state === 'GAP') gaps.push(item);
  }
  if (Array.isArray(report.rows)) {
    for (const key of COUNT_KEYS) if (counts[key] !== recount[key]) schemaErrors.push(`counts.${key} does not match the rows`);
    if (!recount.PASS) schemaErrors.push('no PASS row');
  }
  const ok = schemaErrors.length === 0 && counts.FAIL === 0 && counts.MISSING === 0
    && report.cancelled === false && report.complete === true;
  return { ok, schemaErrors, counts, failures, gaps, gamename, framework };
}

/** Render a report-check result as a Markdown summary for the smoke gate. */
export function toMarkdown(result, { fw, sha }) {
  const rowLine = (row) => `- ${[row.suite, row.name, row.state, row.detail].filter((part) => part !== undefined).join(' · ')}`;
  const fwText = result.framework
    ? `${result.framework.name}${result.framework.version ? ` ${result.framework.version}` : ''}`
    : '-';
  const gamenameText = result.gamename || '-';
  const lines = [
    `### kit-smoke ${fw} @ ${sha ? String(sha).slice(0, 8) : 'released zips'}`,
    `gamename: ${gamenameText} · framework: ${fwText}`,
    result.ok ? '**PASS**' : '**FAIL**',
    '',
  ];
  if (result.schemaErrors.length) lines.push('Schema errors', ...result.schemaErrors.map((error) => `- ${error}`), '');
  lines.push(
    '| PASS | FAIL | SKIP | GAP | MOCK | MISSING |',
    '| --- | --- | --- | --- | --- | --- |',
    `| ${COUNT_KEYS.map((key) => result.counts[key]).join(' | ')} |`,
    '',
    'Failures:',
    ...result.failures.map(rowLine),
    '',
    'GAP (not blocking)',
    ...result.gaps.map(rowLine),
  );
  return lines.join('\n');
}

function parseArgs(argv) {
  let file;
  let fw;
  let sha;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--fw' || arg === '--sha') {
      if (argv[i + 1] === undefined) throw new Error(`${arg} needs a value`);
      if (arg === '--fw') fw = argv[i + 1];
      else sha = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--')) throw new Error(`unknown option: ${arg}`);
    else if (file === undefined) file = arg;
    else throw new Error(`unexpected argument: ${arg}`);
  }
  if (file === undefined || fw === undefined || sha === undefined) {
    throw new Error('usage: report-check.mjs <latest.json> --fw <name> --sha <sha>');
  }
  return { file, fw, sha };
}

function main() {
  let args;
  try { args = parseArgs(process.argv.slice(2)); }
  catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 2; return; }
  let report;
  try { report = JSON.parse(readFileSync(args.file, 'utf8')); }
  catch (error) { process.stderr.write(`cannot read report: ${error.message}\n`); process.exitCode = 2; return; }
  const result = checkReport(report);
  process.stdout.write(`${toMarkdown(result, { fw: args.fw, sha: args.sha })}\n`);
  process.exitCode = result.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

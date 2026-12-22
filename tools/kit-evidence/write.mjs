import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CELL_META, levelOf, validateEvidence, validateTargets } from './rules.mjs';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const suiteToPkg = (suite) => (suite.startsWith('aeterna_') || suite.startsWith('nakara_') ? suite : `aeterna_${suite}`);

const STATES = ['PASS', 'FAIL', 'SKIP', 'GAP', 'MOCK', 'MISSING'];

/** Build (and optionally merge) an evidence document from an aeterna_testkit.report/2 report. */
export function writeEvidence({ cell, source, report, targets, commit = null, existing = null }) {
  const meta = CELL_META[cell];
  if (!meta) throw new Error(`unknown cell: ${cell}`);
  if (source !== 'kit-smoke' && source !== 'outside') throw new Error(`unknown source: ${source}`);
  const targetErrs = validateTargets(targets);
  if (targetErrs.length) throw new Error(`invalid targets: ${targetErrs[0]}`);
  if (!isObj(report) || report.schema !== 'aeterna_testkit.report/2') throw new Error(`refused schema: ${report?.schema} (requires aeterna_testkit.report/2)`);
  if (report.cancelled !== false) throw new Error('refused cancelled run');
  if (report.complete !== true) throw new Error('refused incomplete run (complete must be true)');
  if (report.by !== 'console' && report.by !== 'menu') throw new Error(`invalid report.by: ${report.by}`);
  if (typeof report.startedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(report.startedAt)) throw new Error('invalid startedAt');
  const env = report.env;
  if (!isObj(env) || env.gamename !== meta.gamename || env.framework?.name !== meta.framework) throw new Error(`env gamename/framework does not match cell ${cell}`);
  const fx = env.fxserver;
  if (!((source === 'outside' && fx === null) || (typeof fx === 'string' && /^\d+$/.test(fx)))) throw new Error(`invalid env.fxserver: ${fx}`);
  if (!isObj(report.kit) || typeof report.kit.aeterna_core !== 'string' || !report.kit.aeterna_core.trim()) throw new Error('report.kit.aeterna_core is required');
  if (!Array.isArray(report.rows)) throw new Error('report.rows must be an array');

  let cleanCommit = null;
  if (source === 'kit-smoke' && commit !== null && commit !== undefined) {
    if (typeof commit !== 'string' || !/^[0-9a-f]{40}$/i.test(commit)) throw new Error(`invalid commit: ${commit}`);
    cleanCommit = commit.toLowerCase();
  }
  const byPkg = new Map();
  for (const row of report.rows) {
    if (!isObj(row) || typeof row.suite !== 'string' || typeof row.name !== 'string' || typeof row.state !== 'string') throw new Error('invalid report row');
    if (!STATES.includes(row.state)) throw new Error(`unknown row state: ${row.state}`);
    const pkg = suiteToPkg(row.suite);
    if (!pkg.startsWith('aeterna_')) continue;
    if (!byPkg.has(pkg)) byPkg.set(pkg, []);
    byPkg.get(pkg).push(row);
  }
  const date = report.startedAt.slice(0, 10);
  const nextPackages = {};
  for (const [pkg, rows] of byPkg) {
    const version = report.kit[pkg];
    if (typeof version !== 'string' || !version.trim()) throw new Error(`missing report.kit version for ${pkg}`);
    let [pass, playerPass, fail, missing] = [0, 0, 0, 0];
    const [passedNames, notRun] = [new Set(), []];
    for (const row of rows) {
      if (row.state === 'PASS') { pass += 1; passedNames.add(row.name); if (report.by === 'menu' && (row.kind === 'ped' || row.kind === 'eye')) playerPass += 1; }
      else if (row.state === 'FAIL') fail += 1;
      else if (row.state === 'MISSING') missing += 1;
      else if (row.state === 'SKIP' || row.state === 'MOCK' || row.state === 'GAP') notRun.push({ name: row.name, state: row.state });
    }
    const entry = {
      version, core: report.kit.aeterna_core, date, commit: cleanCommit, fxserver: fx,
      framework: { name: env.framework.name, version: env.framework.version ?? null },
      level: 'none', pass, playerPass, fail, missing,
      requiredPassed: (targets.required?.[pkg] ?? []).filter((n) => passedNames.has(n)),
      notRun,
    };
    entry.level = levelOf(entry, targets.required?.[pkg]);
    nextPackages[pkg] = entry;
  }
  let packages = nextPackages;
  if (source === 'outside' && existing !== null) {
    // Kept entries follow today's required list; their stored level is computed again.
    const kept = Object.fromEntries(Object.entries(existing?.packages ?? {}).map(([name, e]) => [name, { ...e, level: levelOf(e, targets.required?.[name]) }]));
    const errs = validateEvidence({ ...existing, packages: kept }, targets);
    if (errs.length || existing.cell !== cell || existing.source !== 'outside') throw new Error(`invalid existing outside evidence: ${errs[0] || 'mismatch'}`);
    packages = { ...kept, ...nextPackages };
  }
  const doc = { schema: 'aeterna.kit-evidence/1', cell, source, packages };
  const docErrs = validateEvidence(doc, targets);
  if (docErrs.length) throw new Error(`generated invalid evidence: ${docErrs[0]}`);
  return doc;
}

function parseArgs(argv) {
  const opts = { dir: 'kits/starter/evidence', commit: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (['--cell', '--source', '--report', '--commit', '--dir'].includes(arg)) { if (argv[i + 1] === undefined) throw new Error(`${arg} needs a value`); opts[arg.slice(2)] = argv[++i]; }
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!opts.cell || !opts.source || !opts.report) throw new Error('usage: write.mjs --cell <cell> --source kit-smoke|outside --report <latest.json> [--commit <40 hex>] [--dir <dir>]');
  return opts;
}

function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); }
  catch (err) { process.stderr.write(`${err.message}\n`); process.exitCode = 2; return; }
  const outPath = join(opts.dir, `${opts.cell}.${opts.source}.json`);
  try {
    const targets = JSON.parse(readFileSync(join(opts.dir, 'targets.json'), 'utf8'));
    const report = JSON.parse(readFileSync(opts.report, 'utf8'));
    const existing = opts.source === 'outside' && existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')) : null;
    try { writeFileSync(outPath, `${JSON.stringify(writeEvidence({ ...opts, report, targets, existing }), null, 2)}\n`); }
    catch (err) { process.stderr.write(`${err.message}\n`); process.exitCode = 1; }
  } catch (err) { process.stderr.write(`cannot read input: ${err.message}\n`); process.exitCode = 2; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

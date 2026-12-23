import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CELL_META, CELLS, pickCell, validateEvidence, validateTargets } from './rules.mjs';
import { buildSiteTable } from './site.mjs';

export const START_MARKER = '<!-- kit-evidence:start -->';
export const END_MARKER = '<!-- kit-evidence:end -->';
const safe = (s) => String(s ?? '').replace(/\|/g, '/');

/** Read active kit package names from kits/starter/resources.cfg in order, plus gate and pulse. */
export function readKitPackages(resourcesCfgPath) {
  const src = readFileSync(resourcesCfgPath, 'utf8');
  const seen = new Set();
  for (const m of src.matchAll(/^ensure\s+(aeterna_[a-z0-9_]+)\b/gm)) seen.add(m[1]);
  seen.add('aeterna_gate').add('aeterna_pulse');
  return [...seen];
}

/** Read resource name and version from every packages/<dir>/fxmanifest.lua. */
export function readPackageVersions(packagesDir) {
  const versions = {};
  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const mf = join(packagesDir, entry.name, 'fxmanifest.lua');
    if (!existsSync(mf)) continue;
    const src = readFileSync(mf, 'utf8');
    const name = src.match(/^\s*name\s+['"]([^'"]+)['"]/m)?.[1];
    const version = src.match(/^\s*version\s+['"]([^'"]+)['"]/m)?.[1];
    if (name && version) versions[name] = version;
  }
  return versions;
}

/** Kit packages that declare a ui_page without nui_callback_strict_mode 'true'. */
export function pagesWithoutStrictMode(packagesDir, packages) {
  return readdirSync(packagesDir).flatMap((dir) => {
    const mf = join(packagesDir, dir, 'fxmanifest.lua');
    if (!existsSync(mf)) return [];
    const src = readFileSync(mf, 'utf8');
    const name = src.match(/^\s*name\s+['"]([^'"]+)['"]/m)?.[1];
    const bad = packages.includes(name) && /^\s*ui_page\b/m.test(src) && !/^\s*nui_callback_strict_mode\s+['"]true['"]/m.test(src);
    return bad ? [name] : [];
  });
}

/** Format one cell result in Thai and English. */
export function formatCell(picked) {
  if (picked.failed) return 'ยังไม่ทดสอบ (ล้มเหลว) · Not tested (failed)';
  if (picked.level === 'none') return picked.waits ? `รออัปสตรีม (${safe(picked.waits)}) · Waits: ${safe(picked.waits)}` : 'ยังไม่ทดสอบ · Not tested';
  const thLvl = picked.level === 'player' ? 'ทดสอบกับผู้เล่นจริง' : 'ทดสอบจากคอนโซล';
  const enLvl = picked.level === 'player' ? 'Tested with a real player' : 'Tested from the console';
  const fw = picked.framework?.version ? `${picked.framework.name} ${picked.framework.version}` : (picked.framework?.name ?? '-');
  const meta = safe(`${picked.date}, ${fw}, ${picked.fxserver ? `b${picked.fxserver}` : '-'}`);
  const count = picked.notRun?.length;
  const skipped = count ? ` · ข้าม ${count} · ${count} not run` : '';
  if (!picked.requiredNotPassed.length) return `${thLvl} · ${enLvl} (${meta})${skipped}`;
  const req = safe(picked.requiredNotPassed.map((n) => n.replace(/^aeterna_[a-z0-9_]+\./, '').replace(/_/g, ' ')).join(', '));
  return `${thLvl} (ยังไม่ทดสอบ ${req}) · ${enLvl}; ${req} not tested (${meta})${skipped}`;
}

/** Build the bilingual Markdown evidence table across the four cells. */
export function buildTable({ packages, versions, targets, evidenceByCell }) {
  const headers = CELLS.map((c) => `${CELL_META[c].label} (\`${c}\`)`);
  const lines = [`| Resource | ${headers.join(' | ')} |`, `| --- | ${CELLS.map(() => '---').join(' | ')} |`];
  for (const pkg of packages) {
    const cells = CELLS.map((cell) => formatCell(pickCell({ cell, package: pkg, versions, targets, evidence: evidenceByCell[cell] ?? [] })));
    lines.push(`| \`${pkg}\` ${safe(versions[pkg] ?? '?')} | ${cells.join(' | ')} |`);
  }
  return lines.join('\n');
}

/** Replace the content between START_MARKER and END_MARKER in a Markdown document. */
export function replaceMarkerSection(readmeText, tableMd) {
  const [start, end] = [readmeText.indexOf(START_MARKER), readmeText.indexOf(END_MARKER)];
  if (start === -1 || end === -1 || end < start) throw new Error(`missing ${START_MARKER} ... ${END_MARKER} markers`);
  const indent = /[ \t]*$/.exec(readmeText.slice(0, end))[0];
  return `${readmeText.slice(0, start + START_MARKER.length)}\n${tableMd}\n${readmeText.slice(end - indent.length)}`;
}

function loadInputs(opts) {
  const errors = [];
  const targetsPath = join(opts.evidenceDir, 'targets.json');
  let targets = null;
  if (!existsSync(targetsPath)) errors.push(`missing targets.json: ${targetsPath}`);
  else try { targets = JSON.parse(readFileSync(targetsPath, 'utf8')); errors.push(...validateTargets(targets)); }
  catch (err) { errors.push(`invalid targets.json: ${err.message}`); }
  const evidenceByCell = {};
  for (const cell of CELLS) {
    evidenceByCell[cell] = [];
    for (const source of ['kit-smoke', 'outside']) {
      const file = join(opts.evidenceDir, `${cell}.${source}.json`);
      if (!existsSync(file)) continue;
      try {
        const doc = JSON.parse(readFileSync(file, 'utf8'));
        const errs = validateEvidence(doc, targets);
        if (doc.cell !== cell || doc.source !== source) errs.push('cell/source must match filename');
        errors.push(...errs.map((e) => `${file}: ${e}`));
        evidenceByCell[cell].push(doc);
      } catch (err) { errors.push(`${file}: invalid JSON (${err.message})`); }
    }
  }
  return { targets, evidenceByCell, errors };
}

function parseArgs(argv) {
  const opts = { mode: null, evidenceDir: 'kits/starter/evidence', readme: null, siteTh: null, siteEn: null, resourcesCfg: 'kits/starter/resources.cfg', packagesDir: 'packages' };
  const map = { '--evidence-dir': 'evidenceDir', '--readme': 'readme', '--site-th': 'siteTh', '--site-en': 'siteEn', '--resources-cfg': 'resourcesCfg', '--packages-dir': 'packagesDir' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--write' || arg === '--check') opts.mode = arg.slice(2);
    else if (arg in map) { if (argv[i + 1] === undefined) throw new Error(`${arg} needs a value`); opts[map[arg]] = argv[++i]; }
    else throw new Error(`unknown argument: ${arg}`);
  }
  // The repo's site pages are defaults only together with the repo's README, so a run on another README leaves them alone.
  if (!opts.readme) { opts.readme = 'kits/starter/README.md'; opts.siteTh ??= 'site/starter-kit/index.html'; opts.siteEn ??= 'site/en/starter-kit/index.html'; }
  if (!opts.mode) throw new Error('usage: tables.mjs --write|--check [--evidence-dir <dir>] [--readme <path>] [--site-th <path>] [--site-en <path>] [--resources-cfg <path>] [--packages-dir <dir>]');
  return opts;
}

function main() {
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); }
  catch (err) { process.stderr.write(`${err.message}\n`); process.exitCode = 2; return; }
  const { targets, evidenceByCell, errors } = loadInputs(opts);
  if (errors.length) { errors.forEach((e) => process.stderr.write(`${e}\n`)); process.exitCode = 1; return; }
  const packages = readKitPackages(opts.resourcesCfg);
  const data = { packages, versions: readPackageVersions(opts.packagesDir), targets, evidenceByCell };
  const outputs = [[opts.readme, buildTable(data)]];
  for (const [path, lang] of [[opts.siteTh, 'th'], [opts.siteEn, 'en']]) if (path) outputs.push([path, buildSiteTable({ ...data, lang })]);
  const stale = [];
  for (const [path, table] of outputs) {
    try {
      const current = readFileSync(path, 'utf8');
      const next = replaceMarkerSection(current, table);
      if (next !== current) stale.push([path, next]);
    } catch (err) { process.stderr.write(`${path}: ${err.message}\n`); process.exitCode = 1; return; }
  }
  const loose = opts.mode === 'check' ? pagesWithoutStrictMode(opts.packagesDir, packages) : [];
  for (const name of loose) process.stderr.write(`${name} has a ui_page but no nui_callback_strict_mode 'true'\n`);
  if (loose.length) process.exitCode = 1;
  for (const [path, next] of stale) {
    if (opts.mode === 'write') writeFileSync(path, next);
    else { process.stderr.write(`${path} evidence table differs; run tables.mjs --write\n`); process.exitCode = 1; }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

/** Pure validation, level computation, and table cell selection for Starter Kit evidence files. */
export const CELL_META = {
  'qbox-gta5enhanced': { framework: 'qbx_core', gamename: 'gta5enhanced', label: 'Qbox · Enhanced' },
  'esx-gta5enhanced': { framework: 'es_extended', gamename: 'gta5enhanced', label: 'ESX · Enhanced' },
  'qbox-gta5': { framework: 'qbx_core', gamename: 'gta5', label: 'Qbox · Legacy' },
  'esx-gta5': { framework: 'es_extended', gamename: 'gta5', label: 'ESX · Legacy' },
};
export const CELLS = Object.keys(CELL_META);

const LEVEL_RANK = { none: 0, console: 1, player: 2 };
const NOT_RUN = new Set(['SKIP', 'MOCK', 'GAP']);
const PKG_KEYS = ['version', 'core', 'date', 'commit', 'fxserver', 'framework', 'level', 'pass', 'playerPass', 'fail', 'missing', 'requiredPassed', 'notRun'];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const nonEmpty = (v) => typeof v === 'string' && v.trim() !== '';
const nonNegInt = (v) => Number.isInteger(v) && v >= 0;
const checkKeys = (obj, allowed, at, errs) => Object.keys(obj).forEach((k) => { if (!allowed.has(k)) errs.push(`${at}: unknown key "${k}"`); });

/** Check whether a framework version is in the "Full" column of ADR 0009 decision 2. */
export function isFullFramework(name, version) {
  const m = typeof version === 'string' && /^v?(\d+)\.(\d+)(?:\.\d+)?(?:[-+].*)?$/.exec(version.trim());
  if (!m) return false;
  const [major, minor] = [Number(m[1]), Number(m[2])];
  return name === 'es_extended' ? major > 1 || (major === 1 && minor >= 16) : name === 'qbx_core' ? major > 1 || (major === 1 && minor >= 24) : false;
}

/** Compute the evidence level for one package entry: none, console, or player. */
export function levelOf(pkg, required = []) {
  if (!isObj(pkg) || !nonNegInt(pkg.pass) || pkg.pass <= 0) return 'none';
  if ((Number(pkg.fail) || 0) > 0 || (Number(pkg.missing) || 0) > 0) return 'none';
  return (Number(pkg.playerPass) || 0) > 0 && notPassed(pkg, required).length === 0 ? 'player' : 'console';
}

const notPassed = (pkg, required) => required.filter((name) => !pkg.requiredPassed?.includes(name));

/** Validate a kits/starter/evidence/targets.json object; returns an array of error strings. */
export function validateTargets(obj) {
  const errs = [];
  if (!isObj(obj)) return ['targets must be an object'];
  checkKeys(obj, new Set(['schema', 'cells', 'required']), 'targets', errs);
  if (obj.schema !== 'aeterna.kit-targets/1') errs.push('targets.schema must be aeterna.kit-targets/1');
  if (!isObj(obj.cells)) errs.push('targets.cells must be an object');
  else for (const [cell, cfg] of Object.entries(obj.cells)) {
    const meta = CELL_META[cell];
    if (!meta) { errs.push(`targets.cells: unknown cell "${cell}"`); continue; }
    if (!isObj(cfg)) { errs.push(`targets.cells.${cell}: must be an object`); continue; }
    if ('waits' in cfg) {
      checkKeys(cfg, new Set(['waits']), `targets.cells.${cell}`, errs);
      if (!nonEmpty(cfg.waits)) errs.push(`targets.cells.${cell}.waits must be non-empty`);
    } else {
      checkKeys(cfg, new Set(['framework', 'fxserver']), `targets.cells.${cell}`, errs);
      if (!isObj(cfg.framework)) errs.push(`targets.cells.${cell}.framework must be an object`);
      else { checkKeys(cfg.framework, new Set(['name', 'version']), `targets.cells.${cell}.framework`, errs); if (cfg.framework.name !== meta.framework || !nonEmpty(cfg.framework.version)) errs.push(`targets.cells.${cell}.framework invalid`); }
      if (typeof cfg.fxserver !== 'string' || !/^\d+$/.test(cfg.fxserver)) errs.push(`targets.cells.${cell}.fxserver must be digits`);
    }
  }
  if (!isObj(obj.required)) errs.push('targets.required must be an object');
  else for (const [pkg, list] of Object.entries(obj.required)) {
    if (!/^aeterna_[a-z0-9_]+$/.test(pkg) || !Array.isArray(list) || !list.every(nonEmpty)) errs.push(`targets.required.${pkg} invalid`);
  }
  return errs;
}

/** Validate an evidence file object against aeterna.kit-evidence/1; returns an array of error strings. */
export function validateEvidence(obj, targets) {
  const errs = [];
  if (!isObj(obj)) return ['evidence must be an object'];
  checkKeys(obj, new Set(['schema', 'cell', 'source', 'packages']), 'evidence', errs);
  if (obj.schema !== 'aeterna.kit-evidence/1') errs.push('evidence.schema must be aeterna.kit-evidence/1');
  const meta = CELL_META[obj.cell];
  if (!meta) errs.push(`evidence.cell invalid`);
  if (obj.source !== 'kit-smoke' && obj.source !== 'outside') errs.push('evidence.source invalid');
  if (!isObj(obj.packages)) return [...errs, 'evidence.packages must be an object'];
  for (const [pkgName, pkg] of Object.entries(obj.packages)) {
    const at = `evidence.packages.${pkgName}`;
    if (!/^aeterna_[a-z0-9_]+$/.test(pkgName)) errs.push(`${at}: invalid package name`);
    if (!isObj(pkg)) { errs.push(`${at}: must be an object`); continue; }
    checkKeys(pkg, new Set(PKG_KEYS), at, errs);
    for (const k of PKG_KEYS) if (!(k in pkg)) errs.push(`${at}: missing "${k}"`);
    for (const k of ['version', 'core']) if (!nonEmpty(pkg[k])) errs.push(`${at}.${k} invalid`);
    if (typeof pkg.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(pkg.date)) errs.push(`${at}.date invalid`);
    if (!(pkg.commit === null || (obj.source === 'kit-smoke' && typeof pkg.commit === 'string' && /^[0-9a-f]{40}$/i.test(pkg.commit)))) errs.push(`${at}.commit invalid`);
    if (!((obj.source === 'outside' && pkg.fxserver === null) || (typeof pkg.fxserver === 'string' && /^\d+$/.test(pkg.fxserver)))) errs.push(`${at}.fxserver invalid`);
    if (!isObj(pkg.framework)) errs.push(`${at}.framework invalid`);
    else { checkKeys(pkg.framework, new Set(['name', 'version']), `${at}.framework`, errs); if ((meta && pkg.framework.name !== meta.framework) || (pkg.framework.version !== null && !nonEmpty(pkg.framework.version))) errs.push(`${at}.framework invalid`); }
    for (const k of ['pass', 'playerPass', 'fail', 'missing']) if (!nonNegInt(pkg[k])) errs.push(`${at}.${k} invalid`);
    if (nonNegInt(pkg.playerPass) && nonNegInt(pkg.pass) && pkg.playerPass > pkg.pass) errs.push(`${at}.playerPass exceeds pass`);
    const passed = Array.isArray(pkg.requiredPassed) && pkg.requiredPassed.every(nonEmpty) ? pkg.requiredPassed : null;
    if (!passed) errs.push(`${at}.requiredPassed invalid`);
    else for (const name of passed) if (Array.isArray(pkg.notRun) && pkg.notRun.some((row) => row?.name === name)) errs.push(`${at}: "${name}" is in both requiredPassed and notRun`);
    if (!Array.isArray(pkg.notRun)) errs.push(`${at}.notRun invalid`);
    else pkg.notRun.forEach((row, i) => {
      if (!isObj(row)) { errs.push(`${at}.notRun[${i}] invalid`); return; }
      checkKeys(row, new Set(['name', 'state']), `${at}.notRun[${i}]`, errs);
      if (!nonEmpty(row.name) || !NOT_RUN.has(row.state)) errs.push(`${at}.notRun[${i}] invalid`);
    });
    if (!Object.hasOwn(LEVEL_RANK, pkg.level) || pkg.level !== levelOf(pkg, targets?.required?.[pkgName])) errs.push(`${at}.level does not match computed level`);
  }
  return errs;
}

/** Implement "Building the table" steps 1-4 for one package and cell. */
export function pickCell({ cell, package: pkgName, versions, targets, evidence }) {
  const docs = Array.isArray(evidence) ? evidence.filter(Boolean)
    : isObj(evidence) ? (typeof evidence.schema === 'string' ? [evidence] : Object.values(evidence).filter(Boolean)) : [];
  const targetCell = targets?.cells?.[cell];
  const [pkgVer, coreVer, meta] = [versions?.[pkgName], versions?.aeterna_core, CELL_META[cell]];
  const left = [];
  const required = targets?.required?.[pkgName] ?? [];
  for (const doc of docs) {
    const entry = doc?.cell === cell ? doc.packages?.[pkgName] : null;
    if (!entry || !meta || entry.framework?.name !== meta.framework) continue;
    if (!pkgVer || !coreVer || entry.version !== pkgVer || entry.core !== coreVer) continue;
    if (doc.source === 'kit-smoke') {
      if (!targetCell || targetCell.waits || entry.framework?.version !== targetCell.framework?.version || entry.fxserver !== targetCell.fxserver) continue;
    } else if (doc.source !== 'outside' || !isFullFramework(entry.framework?.name, entry.framework?.version)) continue;
    left.push({ source: doc.source, ...entry, level: levelOf(entry, required), requiredNotPassed: notPassed(entry, required) });
  }
  if (!left.length) return { level: 'none', failed: false, waits: targetCell?.waits ?? null, source: null, date: null, framework: null, fxserver: null, requiredNotPassed: [], notRun: [] };
  const failing = left.find((e) => e.fail > 0 || e.missing > 0);
  if (failing) return { level: 'none', failed: true, waits: null, source: failing.source, date: failing.date, framework: failing.framework, fxserver: failing.fxserver, requiredNotPassed: failing.requiredNotPassed, notRun: failing.notRun ?? [] };
  left.sort((a, b) => (LEVEL_RANK[b.level] - LEVEL_RANK[a.level]) || (a.requiredNotPassed.length - b.requiredNotPassed.length) || String(b.date).localeCompare(String(a.date)));
  const best = left[0];
  return { level: best.level, failed: false, waits: null, source: best.source, date: best.date, framework: best.framework, fxserver: best.fxserver, requiredNotPassed: best.requiredNotPassed, notRun: best.notRun ?? [] };
}

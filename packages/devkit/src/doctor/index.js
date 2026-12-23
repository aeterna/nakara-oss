// `fivem-devkit doctor` checks a server install: server.cfg plus the resources it ensures.
// It never prints a convar value. Findings are { id, severity, message, file, line? }.
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { isDir, readText, walk } from '../fs.js';
import { parseManifest } from '../manifest.js';
import { runEnhancedDoctor } from './enhanced.js';

const SECRET_KEYS = ['sv_licensekey', 'mysql_connection_string'];
function finding(name, severity, message, file, line) {
  return { id: `doctor/${name}`, severity, message, file, ...(line ? { line } : {}) };
}
export function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) { if (c === quote) quote = null; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '#' || (c === '/' && line[i + 1] === '/')) return line.slice(0, i);
  }
  return line;
}
function unquote(v) {
  const s = v.trim();
  return (s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")) ? s.slice(1, -1) : s;
}
// Secret values are never stored: only the key name and line.
export function parseServerCfg(text) {
  const commands = [];
  const convars = new Map();
  const secrets = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const bare = stripComment(raw).trim();
    if (!bare) return;
    const load = /^(ensure|start)\s+(\S+)/i.exec(bare);
    if (load) { commands.push({ action: load[1].toLowerCase(), name: unquote(load[2]), line }); return; }
    const kv = /^(?:(?:set|sets|setr)\s+)?([A-Za-z_]\w*)\s*(.*)$/.exec(bare);
    if (!kv) return;
    const name = kv[1];
    const lower = name.toLowerCase();
    if (lower === 'rcon_password' || SECRET_KEYS.includes(lower)) { secrets.push({ name, lower, line }); return; }
    convars.set(lower, { name, value: unquote(kv[2]), line });
  });
  return { commands, convars, secrets };
}
function lastPart(name) {
  const parts = name.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts[parts.length - 1] ?? name;
}
function scanResources(serverDir) {
  const root = path.join(serverDir, 'resources');
  const dirs = new Set();
  const dirPaths = new Map();
  const manifests = new Map();
  for (const file of walk(root)) {
    const base = path.basename(file);
    const dir = path.dirname(file);
    for (let d = dir; d.startsWith(root) && d !== root; d = path.dirname(d)) {
      const name = path.basename(d);
      dirs.add(name);
      if (!dirPaths.has(name)) dirPaths.set(name, d);
    }
    if ((base === 'fxmanifest.lua' || base === '__resource.lua') && !manifests.has(path.basename(dir))) {
      const raw = readText(file);
      manifests.set(path.basename(dir), { file, dir, raw, manifest: parseManifest(raw) });
      dirPaths.set(path.basename(dir), dir);
    }
  }
  return { dirs, dirPaths, manifests };
}
const MAX_EXEC_DEPTH = 10;

// ensure/start of server.cfg and of every file it execs, never reading outside the server folder.
function enhancedCommands(serverDir, cfgPath) {
  const root = realpathSync(serverDir);
  const commands = [];
  const unchecked = [];
  const seen = new Set();
  function read(file, depth) {
    seen.add(realpathSync(file));
    readText(file).split(/\r?\n/).forEach((raw, i) => {
      const hit = /^(ensure|start|exec)\s+(?:"([^"]*)"|'([^']*)'|(\S+))/i.exec(stripComment(raw).trim());
      if (!hit) return;
      const name = hit[2] ?? hit[3] ?? hit[4];
      const at = { name, file, line: i + 1 };
      if (hit[1].toLowerCase() !== 'exec') { commands.push(at); return; }
      let real = null;
      try { real = realpathSync(path.resolve(serverDir, name)); } catch { /* missing */ }
      if (seen.has(real)) return;
      const inside = real !== null && real.startsWith(root + path.sep) && !isDir(real);
      if (!inside || depth >= MAX_EXEC_DEPTH) unchecked.push(at);
      else read(path.resolve(serverDir, name), depth + 1);
    });
  }
  read(cfgPath, 0);
  return { commands, unchecked };
}

// `ensure [category]` starts every resource below that folder, as FXServer does.
function expandCategory(cmd, { manifests, dirPaths }) {
  const name = lastPart(cmd.name);
  if (!/^\[.*\]$/.test(name)) return [{ ...cmd, name }];
  const root = dirPaths.get(name);
  if (!root) return [];
  return [...manifests]
    .filter(([, m]) => m.dir.startsWith(root + path.sep))
    .map(([resource]) => ({ ...cmd, name: resource }));
}

function parseDoctorArgs(args) {
  let target = null;
  const positionals = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--target') {
      if (i + 1 >= args.length) throw new Error('missing value for --target (expected: enhanced)');
      target = args[++i];
    } else if (a.startsWith('--target=')) {
      target = a.slice('--target='.length);
    } else {
      positionals.push(a);
    }
  }
  if (target !== null && target !== 'enhanced') {
    throw new Error(`unknown target '${target}' (expected: enhanced)`);
  }
  return { target, folder: positionals[0] ?? '.' };
}
function serverBuild(serverDir) {
  for (const folder of ['citizen', 'alpine']) {
    const dir = path.join(serverDir, folder);
    if (!isDir(dir)) continue;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (!e.isFile() || !/version|release|build/i.test(e.name)) continue;
      const text = readText(path.join(dir, e.name)).trim();
      const named = /\bb(\d{1,4})\b/i.exec(text);
      if (named) return Number(named[1]);
      if (/^\d{1,3}$/.test(text)) return Number(text);
    }
  }
  return null;
}
export async function runDoctor({ cwd = process.cwd(), args = [] } = {}) {
  const { target, folder } = parseDoctorArgs(args);
  const dir = path.resolve(cwd, folder);
  const cfgPath = path.join(dir, 'server.cfg');
  if (!isDir(dir) || !existsSync(cfgPath)) {
    return {
      findings: [finding('server-cfg-missing', 'error', 'server.cfg is missing: pass the folder that holds it or run from the server root', cfgPath)],
      exitCode: 1,
    };
  }
  const parsed = parseServerCfg(readText(cfgPath));
  const { dirs, dirPaths, manifests } = scanResources(dir);
  if (target === 'enhanced') {
    const { commands, unchecked } = enhancedCommands(dir, cfgPath);
    const expanded = commands.flatMap((cmd) => expandCategory(cmd, { manifests, dirPaths }));
    const order = new Map(expanded.map((cmd) => [cmd.name, cmd]));
    return runEnhancedDoctor({ cfgPath, order, manifests, dirPaths, unchecked });
  }
  const order = new Map();
  for (const cmd of parsed.commands) {
    const name = lastPart(cmd.name);
    if (!order.has(name)) order.set(name, { ...cmd, name });
  }
  const findings = [];
  const onesync = parsed.convars.get('onesync');
  if (!onesync || onesync.value.toLowerCase() !== 'on') {
    findings.push(finding('onesync-off', 'warn', 'onesync is not on; add `onesync on` to server.cfg', cfgPath, onesync?.line));
  }
  const hook = parsed.convars.get('sv_scripthookallowed');
  if (!hook || hook.value !== '0') {
    findings.push(finding('scripthook-allowed', 'warn', 'sv_scriptHookAllowed is not 0; set `sv_scriptHookAllowed 0` to refuse ScriptHookV clients', cfgPath, hook?.line));
  }
  for (const cmd of parsed.commands) {
    const name = lastPart(cmd.name);
    if (!dirs.has(name)) {
      findings.push(finding('missing-resource', 'error', `${cmd.action} '${cmd.name}': no folder named '${name}' under resources/`, cfgPath, cmd.line));
    }
  }
  const seen = new Set();
  for (const [name, entry] of order) {
    for (const dep of manifests.get(name)?.manifest.dependencies ?? []) {
      const depName = lastPart(dep);
      const depEntry = order.get(depName);
      if (!depEntry || depEntry.line <= entry.line) continue;
      const key = `${name}->${depName}`;
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push(finding('dependency-order', 'error', `'${name}' is ensured before its dependency '${depName}'; move '${depName}' above it`, cfgPath, entry.line));
    }
  }
  const loaders = [...order.keys()].filter((n) => manifests.get(n)?.manifest.loadscreen);
  if (loaders.length > 1) {
    for (const name of loaders) {
      findings.push(finding('multiple-loadscreens', 'warn', `${loaders.length} resources declare loadscreen (${loaders.join(', ')}); only one can run`, manifests.get(name).file));
    }
  }
  if (order.has('qbx_core') && order.has('es_extended')) {
    const later = order.get('es_extended').line > order.get('qbx_core').line ? 'es_extended' : 'qbx_core';
    findings.push(finding('conflicting-frameworks', 'error', 'qbx_core and es_extended are both ensured; pick one framework', cfgPath, order.get(later).line));
  }
  if (order.has('es_extended') || manifests.has('es_extended')) {
    const build = serverBuild(dir);
    if (build === null) {
      findings.push(finding('build-unknown', 'info', 'server build unknown: cannot tell whether ESX Legacy 1.16 runs on Lua 5.5', cfgPath));
    } else if (build >= 180) {
      findings.push(finding('esx-lua55', 'warn', 'ESX Legacy 1.16 fails on Lua 5.5 (FXServer b180+); run ESX on b177', cfgPath));
    }
  }
  const core = order.get('aeterna_core');
  if (core) {
    for (const [name, entry] of order) {
      if (name === 'aeterna_core' || !name.startsWith('aeterna_') || entry.line > core.line) continue;
      findings.push(finding('aeterna-core-order', 'error', `'${name}' is ensured before aeterna_core; ensure aeterna_core first`, cfgPath, entry.line));
    }
  }
  for (const secret of parsed.secrets) {
    if (secret.lower === 'rcon_password') {
      findings.push(finding('rcon-password', 'warn', 'rcon_password is set in server.cfg; move it to an exec\'d file', cfgPath, secret.line));
    } else {
      findings.push(finding('plaintext-secret', 'error', `${secret.name} is set in plain text in server.cfg; move it to an exec'd file`, cfgPath, secret.line));
    }
  }
  return { findings, exitCode: findings.some((f) => f.severity === 'error') ? 1 : 0 };
}

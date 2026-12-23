// `fivem-devkit scan <folder>` — the "nothing vouches" scan. There is no allowlist; every finding
// carries a severity and file:line, and a summary never calls the folder clean.
import path from 'node:path';
import { walk } from '../fs.js';
import { findResources } from '../manifest.js';
import { buildEntry, buildModel, classifier } from '../safety/model.js';
import { checkModel } from './checks.js';
const IGNORE = ['.git', 'node_modules'];
const BINARY = new Set(['.dll', '.exe', '.so', '.dylib', '.zip', '.rar', '.7z', '.jar', '.luac', '.bin', '.node', '.wasm', '.gz', '.tar', '.tgz', '.ycd', '.ytd', '.yft', '.ydr', '.ydd', '.ybn', '.ymap', '.ytyp', '.rpf']);
const context = (text, line) => (text.split('\n')[line - 1] ?? '').trim().slice(0, 120);
export async function scanFolder({ cwd = process.cwd(), folder = '.' } = {}) {
  const root = path.resolve(cwd, folder);
  const resources = findResources(cwd, [folder], IGNORE);
  const dirs = resources.map((r) => r.dir).sort((a, b) => b.length - a.length);
  const byDir = new Map(resources.map((r) => [r.dir, classifier(r)]));
  const unowned = classifier({ manifest: { client: [], server: [], shared: [] } });
  const findings = [];
  let notScanned = 0;
  const emit = (file, entry, line, id, severity, message) => findings.push({
    id, severity, message, file,
    ...(line ? { line } : {}),
    ...(entry?.text && line ? { context: context(entry.text, line) } : {}),
  });
  for (const file of walk(root, { ignore: IGNORE }).sort()) {
    const ext = path.extname(file).toLowerCase();
    if (ext === '.fxap') {
      notScanned++;
      emit(file, null, null, 'not-scanned', 'info', 'not scanned (escrowed)');
      continue;
    }
    const owner = dirs.find((d) => file === d || file.startsWith(d + path.sep)) ?? root;
    let entry;
    try {
      entry = buildEntry(file, owner);
    } catch (err) {
      emit(file, null, null, 'parse-error', 'warn', `cannot read file: ${err.message}`);
      continue;
    }
    if (entry.bytecode || entry.binary || BINARY.has(ext)) {
      notScanned++;
      emit(file, entry, null, 'not-scanned', 'info', `not scanned: ${entry.bytecode ? 'precompiled Lua bytecode' : 'binary content'}`);
      continue;
    }
    const model = buildModel(entry, byDir.get(owner) ?? unowned);
    if (!model) continue;
    for (const e of model.errors ?? []) emit(file, entry, e.line, 'parse-error', 'warn', `${model.lang === 'lua' ? 'Lua lexer' : 'JS parser'}: ${e.message}`);
    for (const f of checkModel(model)) emit(file, entry, f.line, f.id, f.severity, f.message);
  }
  findings.sort((a, b) => (a.file ?? '').localeCompare(b.file ?? '') || (a.line ?? 0) - (b.line ?? 0) || a.id.localeCompare(b.id));
  return { findings, exitCode: findings.some((f) => f.severity === 'error') ? 1 : 0, notScanned };
}

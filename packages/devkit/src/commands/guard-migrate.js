import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { walk } from '../fs.js';
import { parseManifest } from '../manifest.js';
import { SAFETY_IGNORE } from '../safety/index.js';
import { lex } from '../safety/lualex.js';
import { buildEntry, buildModel, classifier } from '../safety/model.js';
import { eventHandlers, literal, netRegistrations } from '../safety/rules/util.js';

function parseGuardArgs(args) {
  let patchFile = null;
  const positionals = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--patch') {
      if (i + 1 >= args.length) return { error: 'missing value for --patch' };
      patchFile = args[++i];
    } else if (a.startsWith('--patch=')) {
      patchFile = a.slice('--patch='.length);
    } else {
      positionals.push(a);
    }
  }
  return { folder: positionals[0] ?? null, patchFile };
}

function isInsideDir(targetPath, dirPath) {
  const realDir = realpathSync(dirPath);
  const parent = path.dirname(targetPath);
  const realTarget = existsSync(targetPath)
    ? realpathSync(targetPath)
    : existsSync(parent)
      ? path.join(realpathSync(parent), path.basename(targetPath))
      : path.resolve(targetPath);
  const rel = path.relative(realDir, realTarget);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function splitLines(text) {
  if (text === '') return { lines: [], noNewline: false };
  const noNewline = !text.endsWith('\n');
  const lines = (noNewline ? text : text.slice(0, -1)).split('\n');
  return { lines, noNewline };
}

function diffOps(oldLines, newLines) {
  let p = 0;
  while (p < oldLines.length && p < newLines.length && oldLines[p] === newLines[p]) p++;
  let s = 0;
  while (p + s < oldLines.length && p + s < newLines.length && oldLines[oldLines.length - 1 - s] === newLines[newLines.length - 1 - s]) s++;

  const a = oldLines.slice(p, oldLines.length - s);
  const b = newLines.slice(p, newLines.length - s);
  const ops = [];
  for (let k = 0; k < p; k++) ops.push({ type: 'eq', line: oldLines[k] });

  if (a.length * b.length <= 4_000_000) {
    const dp = Array.from({ length: a.length + 1 }, () => new Int32Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i--) {
      for (let j = b.length - 1; j >= 0; j--) {
        dp[i][j] = a[i] === b[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) { ops.push({ type: 'eq', line: a[i] }); i++; j++; }
      else if (i < a.length && (j === b.length || dp[i + 1][j] >= dp[i][j + 1])) { ops.push({ type: 'del', line: a[i] }); i++; }
      else { ops.push({ type: 'add', line: b[j] }); j++; }
    }
  } else {
    for (const line of a) ops.push({ type: 'del', line });
    for (const line of b) ops.push({ type: 'add', line });
  }

  for (let k = oldLines.length - s; k < oldLines.length; k++) ops.push({ type: 'eq', line: oldLines[k] });
  return ops;
}

function unifiedDiff(rel, oldText, newText) {
  if (oldText === newText) return '';
  const oldInfo = splitLines(oldText);
  const newInfo = splitLines(newText);
  const ops = diffOps(oldInfo.lines, newInfo.lines);

  let ol = 0;
  let nl = 0;
  const indexed = ops.map((op) => {
    if (op.type === 'eq') return { ...op, oldLine: ++ol, newLine: ++nl };
    if (op.type === 'del') return { ...op, oldLine: ++ol, newLine: nl };
    return { ...op, oldLine: ol, newLine: ++nl };
  });

  const changes = [];
  for (let i = 0; i < indexed.length; i++) if (indexed[i].type !== 'eq') changes.push(i);
  if (!changes.length) return '';

  const groups = [];
  let start = changes[0];
  let end = changes[0];
  for (let k = 1; k < changes.length; k++) {
    if (changes[k] - end <= 6) end = changes[k];
    else { groups.push([start, end]); start = end = changes[k]; }
  }
  groups.push([start, end]);

  const out = [`diff --git a/${rel} b/${rel}`, `--- a/${rel}`, `+++ b/${rel}`];
  for (const [gStart, gEnd] of groups) {
    const cStart = Math.max(0, gStart - 3);
    const cEnd = Math.min(indexed.length - 1, gEnd + 3);
    const slice = indexed.slice(cStart, cEnd + 1);
    const oldCount = slice.filter((o) => o.type !== 'add').length;
    const newCount = slice.filter((o) => o.type !== 'del').length;
    const firstOld = slice.find((o) => o.type !== 'add');
    const firstNew = slice.find((o) => o.type !== 'del');
    const oldStart = firstOld ? firstOld.oldLine : (cStart > 0 ? indexed[cStart - 1].oldLine : 0);
    const newStart = firstNew ? firstNew.newLine : (cStart > 0 ? indexed[cStart - 1].newLine : 0);
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`);
    for (const o of slice) {
      const prefix = o.type === 'eq' ? ' ' : o.type === 'del' ? '-' : '+';
      out.push(`${prefix}${o.line}`);
      if (o.type !== 'add' && oldInfo.noNewline && o.oldLine === oldInfo.lines.length) out.push('\\ No newline at end of file');
      if (o.type !== 'del' && newInfo.noNewline && o.newLine === newInfo.lines.length) out.push('\\ No newline at end of file');
    }
  }
  return `${out.join('\n')}\n`;
}

function addManifestScripts(manifestText, linesToAdd) {
  if (!linesToAdd.length) return manifestText;
  const { tokens } = lex(manifestText);
  const firstServer = tokens.find((t) => t.type === 'name' && (t.value === 'server_script' || t.value === 'server_scripts'));
  if (!firstServer) {
    const sep = manifestText.length && !manifestText.endsWith('\n') ? '\n' : '';
    return `${manifestText}${sep}${linesToAdd.join('\n')}\n`;
  }
  const lineStart = manifestText.lastIndexOf('\n', firstServer.start - 1) + 1;
  const indent = /^[ \t]*/.exec(manifestText.slice(lineStart, firstServer.start))?.[0] ?? '';
  const block = linesToAdd.map((l) => `${indent}${l}`).join('\n');
  return `${manifestText.slice(0, lineStart)}${block}\n${manifestText.slice(lineStart)}`;
}

function bodyUsesOuterSrc(toks, bodyStart, bodyEnd) {
  const scopes = [new Set()];
  const brStack = [];
  let pendingFor = null;

  const isDeclared = (name) => {
    for (let s = scopes.length - 1; s >= 0; s--) {
      if (scopes[s].has(name)) return true;
    }
    return false;
  };
  const isOp = (t, v) => t && t.type === 'op' && t.value === v;
  const isKw = (t, v) => t && t.type === 'keyword' && t.value === v;

  for (let i = bodyStart; i < bodyEnd; i++) {
    const t = toks[i];
    if (t.type === 'op') {
      if (t.value === '(' || t.value === '[' || t.value === '{') brStack.push(t.value);
      else if (t.value === ')' || t.value === ']' || t.value === '}') brStack.pop();
      continue;
    }
    if (t.type === 'keyword') {
      if (t.value === 'local') {
        if (isKw(toks[i + 1], 'function') && toks[i + 2]?.type === 'name') {
          scopes[scopes.length - 1].add(toks[i + 2].value);
          i += 1;
          continue;
        }
        let j = i + 1;
        while (j < bodyEnd && toks[j]?.type === 'name') {
          scopes[scopes.length - 1].add(toks[j].value);
          j++;
          if (isOp(toks[j], '<') && toks[j + 1]?.type === 'name' && isOp(toks[j + 2], '>')) j += 3;
          if (isOp(toks[j], ',')) j++;
          else break;
        }
        i = j - 1;
        continue;
      }
      if (t.value === 'for') {
        pendingFor = [];
        let j = i + 1;
        while (j < bodyEnd && toks[j]?.type === 'name') {
          pendingFor.push(toks[j].value);
          j++;
          if (isOp(toks[j], ',')) j++;
          else break;
        }
        i = j - 1;
        continue;
      }
      if (t.value === 'do') {
        const s = new Set(pendingFor ?? []);
        pendingFor = null;
        scopes.push(s);
        continue;
      }
      if (t.value === 'function') {
        let j = i + 1;
        if (toks[j]?.type === 'name') {
          if (!isKw(toks[i - 1], 'local') && toks[j].value === 'src' && !isDeclared('src') && (isOp(toks[j + 1], '.') || isOp(toks[j + 1], ':'))) {
            return true;
          }
          j++;
          while ((isOp(toks[j], '.') || isOp(toks[j], ':')) && toks[j + 1]?.type === 'name') j += 2;
        }
        const fnScope = new Set();
        if (isOp(toks[j], '(')) {
          let depth = 1;
          j++;
          while (j < bodyEnd && depth > 0) {
            if (isOp(toks[j], '(')) depth++;
            else if (isOp(toks[j], ')')) depth--;
            else if (toks[j].type === 'name') fnScope.add(toks[j].value);
            j++;
          }
          i = j - 1;
        }
        scopes.push(fnScope);
        continue;
      }
      if (t.value === 'if' || t.value === 'repeat') {
        scopes.push(new Set());
        continue;
      }
      if (t.value === 'elseif' || t.value === 'else') {
        if (scopes.length > 1) scopes.pop();
        scopes.push(new Set());
        continue;
      }
      if (t.value === 'end' || t.value === 'until') {
        if (scopes.length > 1) scopes.pop();
        continue;
      }
      continue;
    }
    if (t.type !== 'name' || t.value !== 'src') continue;
    const prev = toks[i - 1];
    const next = toks[i + 1];
    if (prev && prev.type === 'op' && (prev.value === '.' || prev.value === ':' || prev.value === '?.')) continue;
    if (brStack[brStack.length - 1] === '{' && isOp(next, '=') && prev && prev.type === 'op' && (prev.value === '{' || prev.value === ',' || prev.value === ';')) continue;
    if (isOp(prev, '::') || isKw(prev, 'goto')) continue;
    if (!isDeclared('src')) return true;
  }
  return false;
}

function plainStringLiteral(ref, toks) {
  const arg0 = ref?.call?.args[0];
  if (!arg0 || arg0.range[1] - arg0.range[0] !== 1) return null;
  const tok = toks[arg0.range[0]];
  if (!tok || tok.type !== 'string' || tok.long) return null;
  return tok;
}

function migrateLuaFile(model) {
  const toks = model.tokens;
  const regs = netRegistrations(model);
  const handlers = eventHandlers(model);
  const edits = [];
  const schemas = [];
  const reported = [];

  for (const reg of regs) {
    if (reg.api === 'AeternaGuard.event') {
      reported.push({ file: model.rel, line: reg.line, reason: 'already registered through AeternaGuard.event' });
      continue;
    }
    if (reg.api !== 'RegisterNetEvent' && reg.api !== 'RegisterServerEvent') {
      reported.push({ file: model.rel, line: reg.line, reason: `unsupported registration API (${reg.api})` });
      continue;
    }
    const ref = model.refs.find(
      (r) =>
        r.call &&
        r.line === reg.line &&
        r.path === reg.api &&
        r.call.args[0]?.parts === reg.name &&
        (!reg.handler || r.call.args[1]?.range[0] === reg.handler.range[0]),
    );
    const nameTok = plainStringLiteral(ref, toks);
    const eventName = nameTok && literal(reg.name) !== null ? nameTok.value : null;
    if (eventName === null) {
      reported.push({ file: model.rel, line: reg.line, reason: 'event name built at runtime' });
      continue;
    }
    if (!reg.handler) {
      const hasAdd = handlers.some((h) => h.api === 'AddEventHandler' && literal(h.name) === eventName);
      reported.push({
        file: model.rel,
        line: reg.line,
        reason: hasAdd ? 'RegisterNetEvent(name) followed by a separate AddEventHandler' : 'no inline handler',
      });
      continue;
    }
    if (reg.handler.kind === 'name') {
      reported.push({ file: model.rel, line: reg.line, reason: `handler passed by name (${reg.handler.name})` });
      continue;
    }
    if (reg.handler.kind !== 'function' || !reg.handler.fn) {
      reported.push({ file: model.rel, line: reg.line, reason: 'handler is not an inline function' });
      continue;
    }

    const fnStart = reg.handler.fn.range[0];
    const openParen = fnStart + 1;
    let closeParen = -1;
    for (let k = openParen + 1; k < toks.length; k++) {
      if (toks[k].type === 'op' && toks[k].value === ')') { closeParen = k; break; }
    }
    if (!ref || toks[openParen]?.type !== 'op' || toks[openParen]?.value !== '(' || closeParen < 0) {
      reported.push({ file: model.rel, line: reg.line, reason: 'could not parse inline handler parameters' });
      continue;
    }

    const paramToks = toks.slice(openParen + 1, closeParen);
    const isVararg = paramToks.some((t) => t.type === 'op' && t.value === '...');
    if (isVararg || paramToks.length > 1) {
      reported.push({ file: model.rel, line: reg.line, reason: '2+ parameters or ...' });
      continue;
    }

    if (bodyUsesOuterSrc(toks, closeParen + 1, reg.handler.fn.range[1] - 1)) {
      reported.push({ file: model.rel, line: reg.line, reason: 'handler body uses src' });
      continue;
    }

    const rawName = nameTok.raw;
    if (paramToks.length === 0) {
      edits.push({
        start: toks[ref.idx].start,
        end: toks[closeParen].end,
        text: `AeternaGuard.event(${rawName}, false, {}, function(src)`,
      });
    } else if (paramToks[0].type === 'name') {
      const schemaVar = `TODO_SCHEMA_${schemas.length + 1}`;
      schemas.push({ name: schemaVar, eventName });
      edits.push({
        start: toks[ref.idx].start,
        end: toks[closeParen].end,
        text: `AeternaGuard.event(${rawName}, ${schemaVar}, {}, function(src, ${paramToks[0].value})`,
      });
    } else {
      reported.push({ file: model.rel, line: reg.line, reason: 'unsupported parameter syntax' });
    }
  }

  if (!edits.length) return { newText: null, reported };

  let out = model.text;
  for (const e of edits.sort((a, b) => b.start - a.start)) {
    out = `${out.slice(0, e.start)}${e.text}${out.slice(e.end)}`;
  }
  if (schemas.length) {
    const header = schemas
      .map((s) => `local ${s.name} = nil -- guard-migrate: describe the payload of '${s.eventName}' (aeterna_core § Validation)`)
      .join('\n');
    if (out.startsWith('#!')) {
      const nl = out.indexOf('\n');
      out = nl >= 0
        ? `${out.slice(0, nl + 1)}${header}\n${out.slice(nl + 1)}`
        : `${out}\n${header}\n`;
    } else {
      out = `${header}\n${out}`;
    }
  }
  return { newText: out, reported };
}

export async function run({ cwd = process.cwd(), args = [] } = {}) {
  const parsed = parseGuardArgs(args);
  if (parsed.error) return { exitCode: 2, diff: '', reported: [], message: parsed.error, findings: [] };
  if (!parsed.folder) return { exitCode: 2, diff: '', reported: [], message: 'usage: fivem-devkit guard-migrate <folder> [--patch <file>]', findings: [] };

  const resDir = path.resolve(cwd, parsed.folder);
  const manifestPath = path.join(resDir, 'fxmanifest.lua');
  if (!existsSync(manifestPath)) {
    return { exitCode: 2, diff: '', reported: [], message: `no fxmanifest.lua found in ${resDir}`, findings: [] };
  }

  let patchPath = null;
  if (parsed.patchFile !== null) {
    patchPath = path.resolve(cwd, parsed.patchFile);
    if (isInsideDir(patchPath, resDir)) {
      return { exitCode: 2, diff: '', reported: [], message: `--patch path must be outside the resource folder: ${parsed.patchFile}`, findings: [] };
    }
  }

  const manifestText = readFileSync(manifestPath, 'utf8');
  const manifest = parseManifest(manifestText);
  const classify = classifier({ manifest });
  const files = walk(resDir, { ignore: SAFETY_IGNORE }).sort();

  const changed = [];
  const reported = [];
  for (const file of files) {
    if (path.extname(file).toLowerCase() !== '.lua') continue;
    const entry = buildEntry(file, resDir);
    if (entry.binary || entry.bytecode || entry.minified) continue;
    const side = classify(entry.rel, 'lua');
    if (side !== 'server' && side !== 'shared') continue;
    const model = buildModel(entry, classify);
    if (!model) continue;
    if (model.errors?.length) {
      reported.push({ file: entry.rel, line: model.errors[0].line, reason: `Lua lexer error: ${model.errors[0].message}` });
      continue;
    }
    if (side === 'shared') {
      for (const reg of netRegistrations(model)) {
        reported.push({ file: model.rel, line: reg.line, reason: 'shared script: move the handler to a server file' });
      }
      continue;
    }
    const res = migrateLuaFile(model);
    reported.push(...res.reported);
    if (res.newText !== null) changed.push({ rel: entry.rel, oldText: entry.text, newText: res.newText });
  }

  if (changed.length) {
    const linesToAdd = [];
    if (!manifest.server.includes('@aeterna_core/import.lua') && !manifest.shared.includes('@aeterna_core/import.lua')) {
      linesToAdd.push("server_script '@aeterna_core/import.lua'");
    }
    if (!manifest.server.includes('@aeterna_guard/lib/server.lua')) {
      linesToAdd.push("server_script '@aeterna_guard/lib/server.lua'");
    }
    if (linesToAdd.length) {
      const newManifest = addManifestScripts(manifestText, linesToAdd);
      if (newManifest !== manifestText) changed.push({ rel: 'fxmanifest.lua', oldText: manifestText, newText: newManifest });
    }
  }

  changed.sort((a, b) => a.rel.localeCompare(b.rel));
  reported.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  const diff = changed.map((c) => unifiedDiff(c.rel, c.oldText, c.newText)).join('');

  if (patchPath) {
    mkdirSync(path.dirname(patchPath), { recursive: true });
    writeFileSync(patchPath, diff, 'utf8');
  }

  return {
    exitCode: 0,
    diff,
    reported,
    message: changed.length ? '' : 'nothing to migrate',
    findings: [],
  };
}

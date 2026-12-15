// manifest-globals — a global supplied by a library include (`lib` from ox_lib, `qbx` from qbx_core)
// is nil unless the resource's fxmanifest loads that include for the lane the file runs in.
//
// Why: luacheck whitelists these names globally, so `lib.notify(...)` is green even when
// fxmanifest.lua never loads '@ox_lib/init.lua'. At runtime the global is nil and the call throws
// wherever it runs — at file level or inside a function. Functions are not safe here (unlike
// loadtime-globals): the global is never created, so deferring the call only moves the crash.
//
// Lanes matter: shared_scripts run in both lanes, client_scripts only client, server_scripts only
// server. An include loaded only into server_scripts does not make `lib` exist on the client.
// Files the manifest does not load are skipped, and the resource that owns the include is exempt
// (ox_lib itself uses `lib` without importing its own init).
import { loadOrder } from './lib/manifest-lanes.js';
import { noFiles, resourceFiles } from './lib/util.js';

const DEFAULT_PROVIDERS = {
  lib: { includes: ['@ox_lib/init.lua'], lanes: ['client', 'server'] },
  qbx: { includes: ['@qbx_core/modules/lib.lua'], lanes: ['client', 'server'] },
};

// Blank Lua comments and string literals, keeping newlines and columns so line numbers stay true.
// Walks characters because `--` inside a string is not a comment, and quotes inside a comment are
// not strings.
function blankStringsAndComments(src) {
  const out = src.split('');
  let i = 0;
  let state = 'code';
  let longEq = 0;
  while (i < src.length) {
    const c = src[i];
    if (state === 'code') {
      const longComment = /^--\[(=*)\[/.exec(src.slice(i));
      if (longComment) {
        longEq = longComment[1].length;
        for (let k = i; k < i + longComment[0].length; k++) if (out[k] !== '\n') out[k] = ' ';
        i += longComment[0].length;
        state = 'long';
        continue;
      }
      if (c === '-' && src[i + 1] === '-') {
        out[i] = ' ';
        out[i + 1] = ' ';
        i += 2;
        state = 'line';
        continue;
      }
      const longString = c === '[' ? /^\[(=*)\[/.exec(src.slice(i)) : null;
      if (longString) {
        longEq = longString[1].length;
        for (let k = i; k < i + longString[0].length; k++) if (out[k] !== '\n') out[k] = ' ';
        i += longString[0].length;
        state = 'long';
        continue;
      }
      if (c === "'" || c === '"') {
        out[i] = ' ';
        state = c === "'" ? 'single' : 'double';
        i++;
        continue;
      }
      i++;
      continue;
    }
    if (state === 'line') {
      if (c === '\n') {
        state = 'code';
        i++;
        continue;
      }
      out[i] = ' ';
      i++;
      continue;
    }
    if (state === 'long') {
      const close = c === ']' ? /^\](=*)\]/.exec(src.slice(i)) : null;
      if (close && close[1].length === longEq) {
        for (let k = i; k < i + close[0].length; k++) if (out[k] !== '\n') out[k] = ' ';
        i += close[0].length;
        state = 'code';
        continue;
      }
      if (c !== '\n') out[i] = ' ';
      i++;
      continue;
    }
    // Short string: a backslash escapes the next character; an unescaped newline ends it.
    if (c === '\\') {
      out[i] = ' ';
      if (i + 1 < src.length) {
        if (out[i + 1] !== '\n') out[i + 1] = ' ';
        i += 2;
      } else i++;
      continue;
    }
    if ((state === 'single' && c === "'") || (state === 'double' && c === '"')) {
      out[i] = ' ';
      i++;
      state = 'code';
      continue;
    }
    if (c === '\n') {
      state = 'code';
      i++;
      continue;
    }
    out[i] = ' ';
    i++;
  }
  return out.join('');
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// First line that uses `name` as a namespace (`name.x`, `name:x`, `name[`, `name(`), unless the
// file already declared `local name` on an earlier line. Field accesses (`foo.lib.x`, `self.lib`)
// are excluded by the leading character class.
function firstUseLine(src, name) {
  const lines = blankStringsAndComments(src).split('\n');
  const useRe = new RegExp(`(^|[^.\\w:])${escapeRe(name)}\\s*[.:[(]`);
  const locals = new Set();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const decl = line.match(/^\s*local\s+(?:function\s+)?([A-Za-z_][\w\s,]*)/);
    if (decl) {
      for (const part of decl[1].split(',')) {
        const m = part.trim().match(/^([A-Za-z_]\w*)/);
        if (m) locals.add(m[1]);
      }
    }
    if (!locals.has(name) && useRe.test(line)) return i + 1;
  }
  return null;
}

// Resource name an `@include` comes from: '@ox_lib/init.lua' -> 'ox_lib'.
function providerResourceName(include) {
  if (!include.startsWith('@')) return null;
  const end = include.indexOf('/', 1);
  return include.slice(1, end === -1 ? include.length : end);
}

export default {
  id: 'manifest-globals',
  description: 'library globals (lib, qbx, ...) are only used in lanes whose fxmanifest loads the include',
  defaults: { providers: DEFAULT_PROVIDERS },
  run(ctx, options) {
    const all = resourceFiles(ctx, ['.lua']);
    if (!all.length) return noFiles(ctx, 'Lua files');

    // checkOptions merges shallowly, so a project's `providers` replaces the default map. Merge the
    // defaults back in here so adding one provider does not silently stop checking `lib` / `qbx`.
    const providers = { ...DEFAULT_PROVIDERS, ...(options?.providers ?? {}) };
    const byRes = new Map();
    for (const f of all) {
      if (!byRes.has(f.resource)) byRes.set(f.resource, []);
      byRes.get(f.resource).push(f.file);
    }

    const findings = [];
    for (const [res, files] of byRes) {
      const lanes = loadOrder(ctx, res);
      const inLane = { client: new Set(lanes.client), server: new Set(lanes.server) };
      const includes = {
        client: new Set([...res.manifest.shared, ...res.manifest.client]),
        server: new Set([...res.manifest.shared, ...res.manifest.server]),
      };

      for (const [name, provider] of Object.entries(providers)) {
        const provided = provider?.includes ?? [];
        const existsIn = provider?.lanes ?? ['client', 'server'];
        if (provided.some((inc) => providerResourceName(inc) === res.name)) continue;

        for (const file of files) {
          const fileLanes = ['client', 'server'].filter((k) => inLane[k].has(file));
          if (!fileLanes.length) continue;
          const line = firstUseLine(ctx.readText(file), name);
          if (line === null) continue;
          const badLane = fileLanes.find((k) =>
            !existsIn.includes(k) || !provided.some((inc) => includes[k].has(inc)));
          if (!badLane) continue;
          const list = provided.map((inc) => `'${inc}'`).join(' or ');
          findings.push({
            file,
            line,
            message: `'${name}' is nil in ${badLane} code of ${res.name}: fxmanifest.lua does not load ${list} ` +
              '(add it to shared_scripts).',
          });
        }
      }
    }
    return findings;
  },
};

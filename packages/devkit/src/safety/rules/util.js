// Shared helpers for safety rules. A rule sees a file model (see ../model.js):
//   f.lang 'lua' | 'js' · f.side 'server' | 'client' | 'shared' | 'unlisted' | 'nui' | 'manifest'
//   f.isServer / f.isClient / f.isNui
//   f.refs: [{ path, line, call: { args: Arg[] } | null, aliasSource, viaPcall, dynamic, bareRoot, ... }]
//   Arg: { line, parts: (string|null)[], kind, name, fn: { calls: [{path,line}] } | null }
import { RES_MARKER } from '../luascan.js';

export { RES_MARKER };

// human-readable form of folded string parts
export function partsText(parts) {
  if (!parts) return '…';
  return parts
    .map((p) => (p === null ? '…' : p))
    .join('')
    .replaceAll(RES_MARKER, '<this resource>')
    .replaceAll('\u0004', '<number>')
    .replace(/\u0003([^\u0003]*)\u0003/g, '${$1}');
}

// does a string carry a runtime marker (resource name / convar value)?
export const hasMarker = (s) => /[\u0002-\u0004]/.test(s);

// the single literal value of parts, or null when anything is computed at runtime
export function literal(parts) {
  return parts && parts.length === 1 && typeof parts[0] === 'string' && !hasMarker(parts[0]) ? parts[0] : null;
}

export const isCallTo = (ref, names) => ref.call && ref.path !== null && names.has(ref.path);

export function calls(f, names) {
  return f.refs.filter((r) => isCallTo(r, names));
}

// references to an API that are not calls: the value escapes (passed around, stored in a table), so
// nothing downstream can be verified. Aliases (`local P = PerformHttpRequest`) are resolved at their
// call sites instead, and `typeof x` / `x instanceof X` are not uses.
export function valueRefs(f, names) {
  return f.refs.filter((r) => !r.call && r.path !== null && names.has(r.path) && !r.aliasSource && !r.typeofOperand && !r.instanceofRhs && !r.assigned);
}

// does a call path satisfy a configured function name? exact, a member of it, or a method named it
export function fnMatches(path, fn) {
  return path === fn || path.startsWith(fn + '.') || path.endsWith('.' + fn);
}

// ExecuteCommand helpers: split a folded command string into command segments (`;` / newline) and
// return each segment's first word; a word containing a runtime part is reported as null.
const DYN = '\u0001';
export function commandWords(parts) {
  const s = parts.map((p) => (p === null ? DYN : p)).join('').replace(/\u0002[^\u0002]*\u0002|\u0003[^\u0003]*\u0003/g, DYN);
  return s
    .split(/[;\n]/)
    .map((seg) => seg.replace(/^\s+/, ''))
    .filter((seg) => seg.length)
    .map((seg) => {
      const w = /^\S+/.exec(seg)[0];
      // numbers in arguments are fine; a number as (part of) the command name is not a name
      return { word: /[\u0001\u0004]/.test(w) ? null : w, text: seg.replaceAll(DYN, '…'), dynamicArgs: seg.includes(DYN) };
    });
}

// every word (for the always-denied permission words, which have no innocent use anywhere in a command)
export function allWords(parts) {
  return parts.filter((p) => typeof p === 'string').join(' ').split(/[\s;]+/).filter(Boolean);
}

// net event registrations in a file → [{ api, name: parts, line, handler: Arg | null }]
export const NET_REGISTER = new Set(['RegisterNetEvent', 'RegisterServerEvent', 'onNet', 'lib.callback.register', 'AeternaGuard.event']);
export const EVENT_HANDLER = new Set(['AddEventHandler', 'on']);

// command registrations in a file → [{ api, arg: Arg, line }]
export const COMMAND_REGISTER = new Set(['RegisterCommand', 'lib.addCommand', 'AeternaGuard.command']);

// The guard library (aeterna_guard's lib/server.lua) registers the caller's event and command with a
// name it receives as an argument, so the literal check cannot see it. That one file is exempt from
// the "built at runtime" reports; no other file or resource is.
const GUARD_LIBRARY = 'lib/server.lua';
const guardLibraryModels = new WeakSet();

export function isGuardLibrary(f, rctx) {
  return f.rel === GUARD_LIBRARY && rctx?.oss?.data?.resource === 'aeterna_guard';
}

export function netRegistrations(f) {
  if (f.isNui) return [];
  const guardLibrary = guardLibraryModels.has(f);
  const out = [];
  for (const r of f.refs) {
    if (!r.call || !NET_REGISTER.has(r.path)) continue;
    const [name] = r.call.args;
    if (!name) continue;
    // AeternaGuard.event(name, schema, opts, handler) — the handler is the fourth argument.
    const handler = r.path === 'AeternaGuard.event' ? (r.call.args[3] ?? null) : (r.call.args[1] ?? null);
    if (guardLibrary && literal(name.parts) === null) continue;
    out.push({ api: r.path, name: name.parts, line: r.line, handler });
  }
  return out;
}

export function commandRegistrations(f, rctx) {
  if (f.isNui) return [];
  // Remember the guard library model: netRegistrations runs without rctx, but the registered-command
  // rule sees the resource context first and marks the file (rules/index.js order).
  if (isGuardLibrary(f, rctx)) guardLibraryModels.add(f);
  const out = [];
  for (const r of f.refs) {
    if (!r.call || !COMMAND_REGISTER.has(r.path) || !r.call.args[0]) continue;
    out.push({ api: r.path, arg: r.call.args[0], line: r.line });
  }
  return out;
}

export function eventHandlers(f) {
  if (f.isNui) return [];
  const out = [];
  for (const r of f.refs) {
    if (!r.call || !EVENT_HANDLER.has(r.path)) continue;
    if (r.path === 'on' && f.lang !== 'js') continue;
    const [name, handler] = r.call.args;
    if (!name) continue;
    out.push({ api: r.path, name: name.parts, line: r.line, handler: handler ?? null });
  }
  return out;
}

// Folder-scan rules over the safety file model; severity tuned for a no-allowlist folder scan.
import { allWords, commandWords, partsText } from '../safety/rules/util.js';
const LOADERS = new Set(['load', 'loadstring', 'dofile', 'loadfile', 'package.loadlib']);
const FETCH = new Set(['PerformHttpRequest', 'PerformHttpRequestInternal', 'PerformHttpRequestInternalEx']);
const OWN = new Set(['LoadResourceFile', 'LoadResourceFileEx', 'GetResourceFile']);
const INVOKE = new Set(['Citizen.InvokeNative', 'Citizen.invokeNative', 'Citizen.InvokeNative2', '_in', 'Citizen.InvokeFunctionReference']);
const CHAR = new Set(['string.char', 'utf8.char', 'String.fromCharCode', 'String.fromCodePoint']);
const ACE = new Set(['add_ace', 'add_principal', 'exec', 'set']);
const BASE64 = /^[A-Za-z0-9+/_-]{200,}={0,2}$/;
const MAX_LINE = 1000;
// Parameters of each function passed to an HTTP call, with the function's token range.
function callbacks(f) {
  const out = [];
  const toks = f.tokens ?? [];
  for (const r of f.refs) {
    if (!r.call || !FETCH.has(r.path)) continue;
    for (const arg of r.call.args) {
      const range = arg.fn?.range;
      if (!range) continue;
      const params = new Set();
      let j = range[0] + 1;
      while (j < range[1] && !(toks[j].type === 'op' && toks[j].value === '(')) j++;
      for (j = j + 1; j < range[1] && !(toks[j].type === 'op' && toks[j].value === ')'); j++) {
        if (toks[j].type === 'name') params.add(toks[j].value);
      }
      out.push({ start: range[0], end: range[1], params });
    }
  }
  return out;
}
const namesIn = (f, range) => new Set(f.tokens.slice(range[0], range[1]).filter((t) => t.type === 'name').map((t) => t.value));
function loadsFetched(f, ref) {
  const arg = ref.call?.args?.[0];
  if (!arg || !f.tokens) return false;
  const names = namesIn(f, arg.range);
  for (const cb of callbacks(f)) {
    if (ref.idx < cb.start || ref.idx > cb.end) continue;
    for (const n of names) if (cb.params.has(n)) return true;
  }
  return f.refs.some((r) => r.call && FETCH.has(r.path) && r.idx >= arg.range[0] && r.idx < arg.range[1]);
}
function loadsOwnFile(f, ref) {
  const arg = ref.call?.args?.[0];
  if (!arg || !f.tokens) return false;
  for (const r of f.refs) {
    if (!r.call || !OWN.has(r.path) || r.idx > ref.idx) continue;
    if (r.idx >= arg.range[0] && r.idx < arg.range[1]) return true;
    if (arg.kind !== 'name') continue;
    const line = f.tokens[r.idx].line;
    for (let j = 0; j < r.idx; j++) {
      const t = f.tokens[j];
      if (t.line < line - 3 || t.line > line) continue;
      if (t.type === 'name' && t.value === arg.name && f.tokens[j + 1]?.type === 'op' && f.tokens[j + 1].value === '=') return true;
    }
  }
  return false;
}
function httpHost(parts) {
  const s = parts.map((p) => (p === null ? '\u0001' : p)).join('');
  const host = /^(?:[a-z][a-z0-9+.-]*:)?\/\/([^/?#]*)/i.exec(s)?.[1] ?? '';
  return { dynamic: !host || /[\u0001-\u0003]/.test(host), host };
}
// → [{ line, id, severity, message }]
export function checkModel(f) {
  const out = [];
  const emit = (line, id, severity, message) => out.push({ line, id, severity, message });
  for (const ref of f.refs) {
    if (f.lang === 'lua') {
      if (LOADERS.has(ref.path)) {
        if (ref.call && loadsFetched(f, ref)) emit(ref.line, 'dynamic-load', 'error', `${ref.path}() of text fetched at runtime (HTTP response) — remote code was never reviewed`);
        else if (ref.call && loadsOwnFile(f, ref)) emit(ref.line, 'dynamic-load', 'warn', `${ref.path}() of this resource's own file content — verify the file it loads by hand`);
        else emit(ref.line, 'dynamic-load', 'warn', `${ref.path}() ${ref.call ? 'called' : 'referenced'} — dynamic code; verify the source by hand`);
      }
      if (ref.path === 'os.execute' || ref.path === 'io.popen') emit(ref.line, 'host-exec', 'error', `${ref.path}() runs a command on the machine hosting the server`);
      if (ref.path === 'debug' || ref.path?.startsWith('debug.')) emit(ref.line, 'env-tamper', 'error', `${ref.path} — debug library rewrites other code at runtime`);
      if (ref.path === 'getfenv' || ref.path === 'setfenv') emit(ref.line, 'env-tamper', 'error', `${ref.path}() changes the environment code runs in`);
      if (INVOKE.has(ref.path) && f.isServer) emit(ref.line, 'invoke-native', 'error', `${ref.path} on the server — a native called by hash bypasses name-based checks`);
      if (ref.path === 'ExecuteCommand' && ref.call) {
        const arg = ref.call.args[0];
        if (arg) {
          const words = commandWords(arg.parts);
          const hit = words.find((w) => w.word !== null && ACE.has(w.word.toLowerCase()));
          const always = allWords(arg.parts).find((w) => w === 'add_ace' || w === 'add_principal');
          if (hit || always) emit(ref.line, 'ace-command', 'error', `ExecuteCommand('${partsText(arg.parts)}') runs '${(hit?.word ?? always).toLowerCase()}' as the server console`);
        }
      }
      continue;
    }
    if (ref.path === 'eval' && !ref.typeofOperand) emit(ref.line, 'code-eval', 'error', `eval ${ref.call ? 'called' : 'referenced'} — compiles a string into code`);
    if ((ref.path === 'Function' || ref.path === 'Function.prototype.constructor') && !ref.typeofOperand && !ref.instanceofRhs) emit(ref.line, 'code-eval', 'error', `${ref.path} — compiles a string into code`);
    if (ref.path === 'module:child_process' || ref.path?.startsWith('module:child_process.')) emit(ref.line, 'host-access', 'error', 'child_process — runs processes on the host');
    if (ref.path === 'module:fs' || ref.path?.startsWith('module:fs.') || ref.path === 'module:fs/promises' || ref.path?.startsWith('module:fs/promises.')) emit(ref.line, 'host-access', 'error', 'fs — direct filesystem access on the host');
  }
  for (const ref of f.refs) {
    const numeric = ref.call ? ref.call.args.filter((a) => a.kind === 'number').length : 0;
    if (ref.call && CHAR.has(ref.path) && numeric >= 8) emit(ref.line, 'obfuscation', 'warn', `${ref.path}() with ${numeric} numeric arguments — builds a hidden string`);
    if (ref.call && FETCH.has(ref.path)) {
      const arg = ref.call.args[0];
      if (!arg) continue;
      const { dynamic, host } = httpHost(arg.parts);
      if (dynamic) emit(ref.line, 'http', 'warn', `${ref.path} URL host is built at runtime — verify where the data goes`);
      else emit(ref.line, 'http', 'info', `${ref.path} to host '${host}'`);
    }
  }
  for (const s of f.strings ?? []) {
    if (s.escRun >= 8) emit(s.line, 'obfuscation', 'warn', `string with ${s.escRun} consecutive byte escapes (\\xNN / \\ddd) — spell the text out`);
    if (BASE64.test(s.value.trim())) emit(s.line, 'obfuscation', 'warn', `${s.value.trim().length}-char base64-looking literal — do not hide a payload inline`);
  }
  for (const line of f.longLines ?? []) emit(line, 'obfuscation', 'warn', `line longer than ${MAX_LINE} characters — code hidden off-screen or minified`);
  return out;
}

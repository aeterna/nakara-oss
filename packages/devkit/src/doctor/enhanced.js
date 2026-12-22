// `fivem-devkit doctor --target enhanced` checks what stops a FiveM Legacy server from
// moving to FiveM Enhanced: .fxap escrow, Lua 5.5 loop-variable assignment, stream/ without
// stream_enhanced/, Mumble natives / pma-voice, global `source` after Wait/Await, and NUI strict mode.
import path from 'node:path';
import luaparse from 'luaparse';
import { isDir, lineOf, readText, walk } from '../fs.js';
import { stripManifestComments } from '../manifest.js';
import { classifier } from '../safety/model.js';

const ESCROW_MSG = 'Asset Escrow is not implemented on FiveM Enhanced yet.';
const MUMBLE_MSG = 'Mumble is deprecated on Enhanced; it still works with sv_mumble true.';
const SOURCE_WAIT_MSG =
  'global `source` read after Wait/Await; the server ID may belong to another player by then (capture `local src = source` before waiting)';

const finding = (name, severity, message, file, line) => ({ id: `doctor/${name}`, severity, message, file, ...(line ? { line } : {}) });

function strValue(node) {
  if (!node || node.type !== 'StringLiteral') return null;
  if (typeof node.value === 'string') return node.value;
  if (typeof node.raw === 'string' && node.raw.length >= 2) {
    const q = node.raw[0];
    if ((q === "'" || q === '"') && node.raw.endsWith(q)) return node.raw.slice(1, -1);
  }
  return null;
}

function memberPath(node) {
  const parts = [];
  let cur = node;
  while (cur?.type === 'MemberExpression') {
    if (cur.identifier?.type !== 'Identifier') return null;
    parts.push(cur.identifier.name);
    cur = cur.base;
  }
  if (cur?.type !== 'Identifier') return null;
  parts.push(cur.name);
  return parts.reverse();
}

function isWaitCall(node) {
  const parts = memberPath(node.base);
  if (!parts) return false;
  if (parts.length === 1 && parts[0] === 'Wait') return true;
  if (parts.length === 2 && parts[0] === 'Citizen' && (parts[1] === 'Wait' || parts[1] === 'Await')) return true;
  return parts.length >= 2 && parts[0] === 'MySQL' && parts[parts.length - 1] === 'await';
}

// CfxLua syntax luaparse cannot read. Comments and strings match first and are returned as they
// are; no replacement adds or removes a newline, so finding lines stay true.
const CFX_SYNTAX = /--\[(=*)\[[\s\S]*?\]\1\]|--[^\n]*|\[(=*)\[[\s\S]*?\]\2\]|"(?:\\(?:z\s*|\r\n|[\s\S])|[^"\\\n])*"|'(?:\\(?:z\s*|\r\n|[\s\S])|[^'\\\n])*'|`([^`"\\\n]*)`|(\|\||&&|\.\.|[-+*/])=|\?(?=[.[])/g;

// `x += y` becomes `x = y`: only the fact that x is assigned matters here.
const toPlainLua = (src) => src.replace(CFX_SYNTAX, (match, _comment, _string, hash, compound) => {
  if (hash !== undefined) return `"${hash}"`;
  if (compound) return '=';
  return match === '?' ? '' : match;
});

export function checkLuaAst(file, src, isServer) {
  let ast;
  try {
    ast = luaparse.parse(toPlainLua(src.replace(/^\uFEFF/, '')), { luaVersion: '5.3', locations: true });
  } catch (err) {
    const line = typeof err.line === 'number' ? err.line : undefined;
    return { unparsed: true, findings: [finding('enhanced-unparsed', 'info', `could not parse Lua file (${err.message}); Enhanced readiness cannot be verified`, file, line)] };
  }

  const scopes = [new Map()];
  const fnStack = [{ waited: false }];
  const findings = [];
  const pushScope = (init = []) => scopes.push(new Map(init));
  const popScope = () => scopes.pop();
  const declare = (name, kind) => scopes[scopes.length - 1].set(name, kind);
  const lookup = (name) => {
    for (let i = scopes.length - 1; i >= 0; i--) if (scopes[i].has(name)) return scopes[i].get(name);
    return null;
  };
  const fnState = () => fnStack[fnStack.length - 1];
  const visitList = (list) => { if (Array.isArray(list)) for (const item of list) visit(item); };
  const checkLoopAssign = (name, line) => {
    if (lookup(name) === 'loop') findings.push(finding('enhanced-loop-assign', 'error', `assigns to loop variable '${name}' inside its for loop (Lua 5.5 refuses this)`, file, line));
  };

  function visit(node) {
    if (!node || typeof node !== 'object') return;
    switch (node.type) {
      case 'Chunk': visitList(node.body); break;
      case 'DoStatement': pushScope(); visitList(node.body); popScope(); break;
      case 'WhileStatement': visit(node.condition); pushScope(); visitList(node.body); popScope(); break;
      case 'RepeatStatement': pushScope(); visitList(node.body); visit(node.condition); popScope(); break;
      case 'IfStatement': {
        const entryWaited = fnState().waited;
        let anyWaited = false;
        for (const clause of node.clauses) {
          fnState().waited = entryWaited;
          if (clause.condition) visit(clause.condition);
          if (fnState().waited) anyWaited = true;
          pushScope(); visitList(clause.body); popScope();
          if (fnState().waited) anyWaited = true;
        }
        fnState().waited = entryWaited || anyWaited;
        break;
      }
      case 'ForNumericStatement':
        visit(node.start); visit(node.end); if (node.step) visit(node.step);
        pushScope([[node.variable.name, 'loop']]); visitList(node.body); popScope();
        break;
      case 'ForGenericStatement':
        visitList(node.iterators);
        // Lua 5.5 locks only the first variable of a generic for.
        pushScope(node.variables.map((v, i) => [v.name, i === 0 ? 'loop' : 'local'])); visitList(node.body); popScope();
        break;
      case 'LocalStatement':
        visitList(node.init);
        for (const v of node.variables) if (v.type === 'Identifier') declare(v.name, 'local');
        break;
      case 'AssignmentStatement':
        for (const v of node.variables) {
          if (v.type === 'Identifier') checkLoopAssign(v.name, v.loc?.start.line);
          else visit(v);
        }
        visitList(node.init);
        break;
      case 'FunctionDeclaration': {
        if (node.isLocal && node.identifier?.type === 'Identifier') declare(node.identifier.name, 'local');
        else if (!node.isLocal && node.identifier?.type === 'Identifier') checkLoopAssign(node.identifier.name, node.identifier.loc?.start.line);
        else if (node.identifier) visit(node.identifier);
        const params = [];
        if (node.identifier?.type === 'MemberExpression' && node.identifier.indexer === ':') params.push(['self', 'local']);
        for (const p of node.parameters) if (p.type === 'Identifier') params.push([p.name, 'local']);
        pushScope(params); fnStack.push({ waited: false }); visitList(node.body); fnStack.pop(); popScope();
        break;
      }
      case 'CallStatement': visit(node.expression); break;
      case 'ReturnStatement': visitList(node.arguments); break;
      case 'CallExpression': visit(node.base); visitList(node.arguments); if (isWaitCall(node)) fnState().waited = true; break;
      case 'TableCallExpression': visit(node.base); visit(node.arguments); break;
      case 'StringCallExpression': visit(node.base); visit(node.argument); break;
      case 'MemberExpression': visit(node.base); break;
      case 'IndexExpression':
        if (node.base.type === 'Identifier' && node.base.name === 'exports' && strValue(node.index) === 'pma-voice' && lookup('exports') === null) {
          findings.push(finding('enhanced-mumble', 'warn', MUMBLE_MSG, file, node.loc?.start.line));
        }
        visit(node.base); visit(node.index);
        break;
      case 'TableConstructorExpression': visitList(node.fields); break;
      case 'TableKey': visit(node.key); visit(node.value); break;
      case 'TableKeyString': case 'TableValue': visit(node.value); break;
      case 'UnaryExpression': visit(node.argument); break;
      case 'BinaryExpression': case 'LogicalExpression': visit(node.left); visit(node.right); break;
      case 'Identifier':
        if ((node.name.startsWith('Mumble') || node.name.startsWith('NetworkSetTalkerProximity')) && lookup(node.name) === null) {
          findings.push(finding('enhanced-mumble', 'warn', MUMBLE_MSG, file, node.loc?.start.line));
        } else if (isServer && node.name === 'source' && fnState().waited && lookup('source') === null) {
          findings.push(finding('enhanced-source-after-wait', 'warn', SOURCE_WAIT_MSG, file, node.loc?.start.line));
        }
        break;
      default: break;
    }
  }

  visit(ast);
  return { unparsed: false, findings };
}

export function runEnhancedDoctor({ cfgPath, order, manifests, dirPaths, unchecked }) {
  const findings = unchecked.map(({ name, file, line }) =>
    finding('enhanced-exec-unchecked', 'info', `exec '${name}' was not checked (missing, outside the server folder or nested too deep)`, file, line));
  let checked = 0;
  let withFindings = 0;
  let unparsedCount = 0;

  for (const [name, cmd] of order) {
    const entry = manifests.get(name);
    const resDir = entry?.dir ?? dirPaths.get(name);
    if (name !== 'pma-voice' && !resDir) continue;
    checked++;
    const resFindings = [];
    if (name === 'pma-voice') resFindings.push(finding('enhanced-mumble', 'warn', MUMBLE_MSG, cmd.file, cmd.line));

    if (resDir) {
      const files = walk(resDir).sort();
      for (const file of files) {
        if (path.basename(file) === '.fxap' || file.toLowerCase().endsWith('.fxap')) {
          resFindings.push(finding('enhanced-escrow', 'warn', ESCROW_MSG, file));
        }
      }
      const streamDir = path.join(resDir, 'stream');
      if (isDir(streamDir) && walk(streamDir).length > 0 && !isDir(path.join(resDir, 'stream_enhanced'))) {
        resFindings.push(finding('enhanced-stream', 'info', 'stream/ has files without a stream_enhanced/ folder', streamDir));
      }
      if (entry?.manifest.ui_page) {
        const stripped = stripManifestComments(entry.raw);
        if (!/\bnui_callback_strict_mode\b/.test(stripped)) {
          const hit = /\bui_page\b/.exec(stripped);
          resFindings.push(finding('enhanced-nui-strict', 'info', "ui_page is set without nui_callback_strict_mode; add nui_callback_strict_mode 'true' for Enhanced compatibility", entry.file, hit ? lineOf(stripped, hit.index) : undefined));
        }
      }
      const classify = classifier({ manifest: entry?.manifest ?? { client: [], server: [], shared: [] } });
      for (const file of files) {
        if (!file.endsWith('.lua')) continue;
        const rel = path.relative(resDir, file).split(path.sep).join('/');
        if (rel === 'fxmanifest.lua' || rel === '__resource.lua') continue;
        const side = classify(rel, 'lua');
        const res = checkLuaAst(file, readText(file), side === 'server' || side === 'shared' || side === 'unlisted');
        if (res.unparsed) unparsedCount++;
        resFindings.push(...res.findings);
      }
    }

    if (resFindings.length) {
      withFindings++;
      findings.push(...resFindings);
    }
  }

  const suffix = unparsedCount ? ` (${unparsedCount} unparsed file${unparsedCount === 1 ? '' : 's'})` : '';
  findings.push(finding('enhanced-summary', 'info', `checked ${checked} resource(s); ${withFindings} with findings${suffix}`, cfgPath));
  return { findings, exitCode: findings.some((f) => f.severity === 'error') ? 1 : 0 };
}

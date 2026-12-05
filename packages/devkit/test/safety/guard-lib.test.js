import assert from 'node:assert/strict';
import test from 'node:test';
import undeclaredNetEvent from '../../src/safety/rules/undeclared-net-event.js';
import { lua, of, oss, scan } from './helpers.js';

const count = async (p, id) => of(await p, id).length;
const GUARD = (caps = {}) => ({ ...oss(caps), resource: 'aeterna_guard' });
const DECLARED_EVENT = oss({ netEvents: { server: ['demo:x'], client: [] } });

// ---- AeternaGuard.event ------------------------------------------------------------------------
test('AeternaGuard.event is checked as a net event registration', async () => {
  const code = "AeternaGuard.event('demo:x', false, {}, function(src, clean) end)";
  assert.equal(await count(lua(code), 'undeclared-net-event'), 1);
  assert.equal(await count(lua(code, { ossJson: DECLARED_EVENT }), 'undeclared-net-event'), 0);
});

test('AeternaGuard.event is treated as rate limited by the library', async () => {
  // The library registration must count as a net event (it marks the name) without warning itself,
  // while a separate AddEventHandler for the same name is still checked and warns.
  const code = [
    "AeternaGuard.event('demo:x', false, {}, function(src, clean) GiveItem(src) end)",
    "AddEventHandler('demo:x', function(src) GiveItem(src) end)",
  ].join('\n');
  const w = of(await lua(code, { ossJson: DECLARED_EVENT }), 'net-event-rate-limit');
  assert.equal(w.length, 1);
  assert.match(w[0].message, /^AddEventHandler\('demo:x'\)/);
});

test('AeternaGuard.event with a non-literal name is built at runtime', async () => {
  const f = of(await lua('AeternaGuard.event(someVar, false, {}, function() end)'), 'undeclared-net-event');
  assert.equal(f.length, 1);
  assert.match(f[0].message, /built at runtime/);
});

// ---- AeternaGuard.command ----------------------------------------------------------------------
test('AeternaGuard.command is checked as a registered command', async () => {
  const code = "AeternaGuard.command('demo_cmd', 'admin', function(src, args) end)";
  assert.equal(await count(lua(code), 'undeclared-registered-command'), 1);
  assert.equal(await count(lua(code, { ossJson: oss({ registeredCommands: ['demo_cmd'] }) }), 'undeclared-registered-command'), 0);
});

test('AeternaGuard.command with a non-literal name is built at runtime', async () => {
  const f = of(await lua("AeternaGuard.command(someVar, 'admin', function() end)"), 'undeclared-registered-command');
  assert.equal(f.length, 1);
  assert.match(f[0].message, /built at runtime/);
});

// ---- guard library exemption -------------------------------------------------------------------
const LIBRARY = `local function guarded(src)
  AeternaCore.rateLimit(src)
end

local function register(name)
  RegisterNetEvent(name, guarded)
  RegisterCommand(name, function() end)
end
`;

test('guard library: runtime names are exempt only in aeterna_guard lib/server.lua', async () => {
  const runtime = (findings, id) => of(findings, id).filter((x) => /built at runtime/.test(x.message)).length;
  const guard = await scan({ 'lib/server.lua': LIBRARY }, { ossJson: GUARD() });
  assert.equal(runtime(guard, 'undeclared-net-event'), 0);
  assert.equal(runtime(guard, 'undeclared-registered-command'), 0);
  // the same code in any other resource is still reported
  const other = await scan({ 'lib/server.lua': LIBRARY }, { ossJson: oss() });
  assert.equal(runtime(other, 'undeclared-net-event'), 1);
  assert.equal(runtime(other, 'undeclared-registered-command'), 1);
});

test('guard library: undeclared-net-event alone exempts runtime-built net names', () => {
  // Run only this rule, with no registered-command rule marking the file first: the exemption must be
  // intrinsic to the rule, not an artefact of rule order.
  const f = {
    rel: 'lib/server.lua',
    side: 'server',
    isServer: true,
    isClient: false,
    isNui: false,
    refs: [{
      path: 'RegisterNetEvent',
      line: 6,
      call: { args: [{ parts: [null], line: 6, kind: 'dynamic' }, { parts: ['guarded'], line: 6, kind: 'name', name: 'guarded', fn: null }] },
    }],
  };
  const rctx = (resource) => ({
    oss: { data: { resource } },
    caps: { netEvents: { server: [], client: [] } },
    used: { netServer: new Set(), netClient: new Set() },
  });
  const runtime = (ctx) => {
    const found = [];
    undeclaredNetEvent.check(f, ctx, (line, message) => found.push({ line, message }));
    return found.filter((x) => /built at runtime/.test(x.message)).length;
  };
  assert.equal(runtime(rctx('aeterna_guard')), 0);
  assert.equal(runtime(rctx('nakara_test')), 1);
});

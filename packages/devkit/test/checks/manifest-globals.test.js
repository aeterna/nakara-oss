import assert from 'node:assert/strict';
import { test } from 'node:test';
import check from '../../src/checks/manifest-globals.js';
import { run } from './fixture.js';

const R = 'resources/[local]/aeterna_parliament';
const MANIFEST = "fx_version 'cerulean'\nclient_script 'client/loader.lua'\n";

test('client file-level lib use without @ox_lib/init.lua is flagged', async () => {
  const out = await run(check, {
    [`${R}/fxmanifest.lua`]: MANIFEST,
    [`${R}/client/loader.lua`]: "lib.notify('hello')\n",
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].rel, `${R}/client/loader.lua`);
  assert.equal(out[0].line, 1);
  assert.match(out[0].message, /'lib'/);
  assert.match(out[0].message, /@ox_lib\/init\.lua/);
  assert.match(out[0].message, /client/);
});

test('lib use inside a function is still flagged', async () => {
  const out = await run(check, {
    [`${R}/fxmanifest.lua`]: MANIFEST,
    [`${R}/client/loader.lua`]: "local function ping()\n  lib.notify('hi')\nend\n",
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].line, 2);
});

test('server qbx use without @qbx_core/modules/lib.lua is flagged', async () => {
  const M = 'resources/[local]/aeterna_medical';
  const out = await run(check, {
    [`${M}/fxmanifest.lua`]: "fx_version 'cerulean'\nserver_script 'server/main.lua'\n",
    [`${M}/server/main.lua`]: "local function spawn()\n  qbx.spawnVehicle({ model = 'adder' })\nend\n",
  });
  assert.equal(out.length, 1);
  assert.equal(out[0].rel, `${M}/server/main.lua`);
  assert.match(out[0].message, /'qbx'/);
  assert.match(out[0].message, /@qbx_core\/modules\/lib\.lua/);
});

test('shared include covers both lanes; a server-only include does not cover client', async () => {
  const files = { [`${R}/client/loader.lua`]: "lib.notify('hi')\n" };
  const shared = await run(check, {
    ...files,
    [`${R}/fxmanifest.lua`]: "fx_version 'cerulean'\nshared_scripts { '@ox_lib/init.lua' }\nclient_script 'client/loader.lua'\n",
  });
  assert.deepEqual(shared, []);

  const serverOnly = await run(check, {
    ...files,
    [`${R}/fxmanifest.lua`]: "fx_version 'cerulean'\nserver_scripts { '@ox_lib/init.lua' }\nclient_script 'client/loader.lua'\n",
  });
  assert.equal(serverOnly.length, 1);
  assert.match(serverOnly[0].message, /client/);
});

test('local declaration, field access, comments and strings are not uses', async () => {
  const out = await run(check, {
    [`${R}/fxmanifest.lua`]: "fx_version 'cerulean'\nclient_scripts { 'client/*.lua' }\n",
    [`${R}/client/local.lua`]: "local lib = {}\nlib.notify('hi')\n",
    [`${R}/client/fields.lua`]: "local self = {}\nself.lib.x = 1\nfoo.lib.x = 2\n",
    [`${R}/client/text.lua`]: "-- lib.notify('hi')\nlocal s = 'lib.notify'\n",
  });
  assert.deepEqual(out, []);
});

test('the provider resource itself is not flagged', async () => {
  const out = await run(check, {
    'resources/[local]/ox_lib/fxmanifest.lua': "fx_version 'cerulean'\nclient_script 'init.lua'\n",
    'resources/[local]/ox_lib/init.lua': "lib.notify('hi')\n",
  });
  assert.deepEqual(out, []);
});

test('config providers merge over the defaults instead of replacing them', async () => {
  const cfg = {
    checks: {
      'manifest-globals': {
        providers: {
          Aeterna: { includes: ['@aeterna_lib/shared/init.lua'], lanes: ['client', 'server'] },
        },
      },
    },
  };
  const files = { [`${R}/client/main.lua`]: "lib.notify('hi')\nAeterna.notify('hi')\n" };

  const missing = await run(check, {
    ...files,
    [`${R}/fxmanifest.lua`]: "fx_version 'cerulean'\nclient_script 'client/main.lua'\n",
  }, cfg);
  assert.equal(missing.length, 2);
  assert.ok(missing.some((f) => /'lib'/.test(f.message)));
  assert.ok(missing.some((f) => /'Aeterna'/.test(f.message)));

  const present = await run(check, {
    ...files,
    [`${R}/fxmanifest.lua`]: "fx_version 'cerulean'\nshared_scripts { '@ox_lib/init.lua', '@aeterna_lib/shared/init.lua' }\nclient_script 'client/main.lua'\n",
  }, cfg);
  assert.deepEqual(present, []);
});

test('files the manifest does not load are skipped', async () => {
  const out = await run(check, {
    [`${R}/fxmanifest.lua`]: "fx_version 'cerulean'\nclient_script 'client/main.lua'\n",
    [`${R}/client/main.lua`]: 'local x = 1\n',
    [`${R}/client/unused.lua`]: "lib.notify('hi')\n",
  });
  assert.deepEqual(out, []);
});

test('zero Lua files is an error', async () => {
  const out = await run(check, {});
  assert.match(out[0].message, /scanned 0/);
});

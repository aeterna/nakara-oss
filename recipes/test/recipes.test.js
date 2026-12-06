// Lint for the txAdmin recipes. Run with: node --test recipes/test
// Parses the YAML subset used by recipe.yaml without adding a dependency.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const RECIPES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FRAMEWORKS = ['qbox', 'esx'];
const KIT_03 = ['aeterna_core', 'aeterna_uikit', 'aeterna_notify', 'aeterna_layout', 'aeterna_hudkit', 'aeterna_phonekit', 'aeterna_invkit', 'aeterna_radial', 'aeterna_phonecall', 'aeterna_camera', 'aeterna_loading', 'aeterna_testkit'];
const KIT_NEW = ['aeterna_firsthour', 'aeterna_thai', 'aeterna_guard', 'aeterna_gate', 'aeterna_pulse'];
const CFX_DEFAULTS = new Set(['mapmanager', 'spawnmanager', 'sessionmanager', 'chat', 'webpack', 'monitor', 'rconlog', 'baseevents', 'hardcap']);
const CFX_FROM_SERVER_DATA = ['mapmanager', 'chat', 'spawnmanager', 'baseevents'];
const CFX_SHA = 'c6afa3909c763e3327ed76825e78453286c99f05';
const ESX_CORE = ['es_extended', 'esx_multicharacter', 'esx_menu_default', 'esx_menu_dialog', 'esx_menu_list'];
// Source tags of these resources ship no built web/dist output, so the recipe must take the release zip.
const RELEASE_FILES = {
  qbox: ['qbx_core', 'qbx_vehicles', 'ox_lib', 'oxmysql', 'ox_inventory'],
  esx: ['ox_lib', 'oxmysql'],
};
const RELEASE_DEST = {
  qbx_core: './resources/[qbox]',
  qbx_vehicles: './resources/[qbox]',
  ox_lib: './resources/[ox]',
  oxmysql: './resources/[ox]',
  ox_inventory: './resources/[ox]',
};
const REQUIRED = ['download_github', 'download_file', 'unzip', 'move_path', 'query_database', 'load_vars', 'connect_database', 'waste_time'];
const SECRET = /(rcon_password|sv_licensekey|mysql_connection_string|steam_webapikey|token|secret|password|apikey|api_key|webhook)/i;

function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quote) {
      if (char === '\\') i += 1;
      else if (char === quote) quote = null;
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '#') return line.slice(0, i);
  }
  return line;
}

// Minimal YAML subset: a top-level `tasks:` list of one-line JSON flow mappings.
function parseTasks(text) {
  const tasks = [];
  let inTasks = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = stripComment(raw);
    if (!line.trim()) continue;
    const indent = line.match(/^ */)[0].length;
    const body = line.slice(indent).trim();
    if (indent === 0) {
      inTasks = body === 'tasks:';
      continue;
    }
    if (!inTasks || indent !== 2 || !body.startsWith('- {')) continue;
    const task = JSON.parse(body.slice(2).trim());
    if (!task.action) throw new Error('task without action');
    tasks.push(task);
  }
  return tasks;
}

const readRecipe = (fw) => readFileSync(path.join(RECIPES, fw, 'recipe.yaml'), 'utf8');
const readCfg = (fw) => readFileSync(path.join(RECIPES, fw, 'server.cfg'), 'utf8');
const active = (text) => text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
const ensures = (text) => text.split(/\r?\n/).map((line) => line.match(/^\s*ensure\s+([A-Za-z0-9_]+)\s*$/)).filter(Boolean).map((match) => match[1]);

function downloadPin(task) {
  if (task.action === 'download_github') return task.ref;
  const match = task.url.match(/\/releases\/download\/([^/]+)\//);
  return match ? decodeURIComponent(match[1]) : null;
}

// cfx-server-data has no release tags; a full commit sha is the pin.
function isPinned(task, pin) {
  if (!pin || /^(main|master|latest)$/i.test(pin)) return false;
  if (/\d+\.\d+/.test(pin)) return true;
  return task.action === 'download_github' && /cfx-server-data/i.test(task.src) && /^[0-9a-f]{40}$/i.test(pin);
}

function providedResources(task) {
  if (task.action === 'download_file') {
    const asset = path.basename(new URL(task.url).pathname);
    return [asset.replace(/\.zip$/i, '').replace(/-\d+\.\d+.*$/, '')];
  }
  if (task.action === 'download_github') {
    const repo = task.src.split('/').filter(Boolean).pop();
    if (repo === 'esx_core') return ESX_CORE;
    if (repo === 'cfx-server-data') return CFX_FROM_SERVER_DATA;
    return [repo];
  }
  return [];
}

for (const fw of FRAMEWORKS) {
  test(`${fw}: downloads are pinned and the txAdmin task set is complete`, () => {
    const tasks = parseTasks(readRecipe(fw));
    const downloads = tasks.filter((task) => task.action === 'download_github' || task.action === 'download_file');
    assert.ok(downloads.length > 0, 'recipe has no downloads');
    for (const task of downloads) {
      const pin = downloadPin(task);
      assert.ok(isPinned(task, pin), `${task.action} is not pinned: ${pin}`);
    }
    const actions = new Set(tasks.map((task) => task.action));
    for (const action of REQUIRED) assert.ok(actions.has(action), `missing task: ${action}`);
    assert.match(tasks.find((task) => task.action === 'query_database').file, /\.sql$/, 'query_database does not read a .sql file');
  });

  test(`${fw}: framework libraries come from release assets, not source tags`, () => {
    const tasks = parseTasks(readRecipe(fw));
    const files = tasks.filter((task) => task.action === 'download_file');
    for (const name of RELEASE_FILES[fw]) {
      const download = files.find((task) => new RegExp(`/releases/download/[^/]+/${name}\\.zip$`, 'i').test(task.url));
      assert.ok(download, `${name} must be a download_file of a releases/download URL`);
      const source = tasks.find((task) => task.action === 'download_github' && task.src.split('/').pop().toLowerCase() === name);
      assert.equal(source, undefined, `${name} must not use download_github: its source tag has no built files`);
      const unpack = tasks.find((task) => task.action === 'unzip' && task.src === download.path);
      assert.ok(unpack, `${name} is downloaded but not unzipped`);
      assert.equal(unpack.dest, RELEASE_DEST[name], `${name} unzips into the wrong folder`);
    }
  });

  test(`${fw}: cfx-server-data is pinned to a commit and provides the default resources`, () => {
    const tasks = parseTasks(readRecipe(fw));
    const cfx = tasks.find((task) => task.action === 'download_github' && /citizenfx\/cfx-server-data$/.test(task.src));
    assert.ok(cfx, 'cfx-server-data download is missing');
    assert.match(cfx.ref, /^[0-9a-f]{40}$/i, 'cfx-server-data must be pinned to a commit sha');
    assert.equal(cfx.ref, CFX_SHA, 'cfx-server-data is pinned to the wrong commit');
    assert.equal(cfx.dest, './recipe-cache/cfx');
    const move = tasks.find((task) => task.action === 'move_path' && task.src === './recipe-cache/cfx/resources');
    assert.ok(move, 'cfx-server-data resources are not moved');
    assert.equal(move.dest, './resources/[cfx-default]');
  });

  test(`${fw}: CFX defaults start before oxmysql`, () => {
    const ensured = ensures(readCfg(fw));
    const index = (name) => ensured.indexOf(name);
    assert.ok(index('oxmysql') >= 0, 'oxmysql is not ensured');
    const defaults = fw === 'qbox' ? CFX_FROM_SERVER_DATA : ['chat', 'spawnmanager', 'baseevents'];
    for (const name of defaults) {
      assert.ok(index(name) >= 0, `${name} is not ensured`);
      assert.ok(index(name) < index('oxmysql'), `${name} must be ensured before oxmysql`);
    }
    if (fw === 'esx') assert.ok(index('mapmanager') < 0, 'ESX must not ensure mapmanager: resource_guard stops it');
  });

  test(`${fw}: kit tags are pinned and every ensure has a download or is a cfx default`, () => {
    const tasks = parseTasks(readRecipe(fw));
    const urls = tasks.filter((task) => task.action === 'download_file').map((task) => task.url);
    for (const name of KIT_03) assert.ok(urls.some((url) => url.includes(`${name}@0.3.0-pilot.1/${name}-0.3.0-pilot.1.zip`)), `${name} not pinned at 0.3.0-pilot.1`);
    for (const name of KIT_NEW) assert.ok(urls.some((url) => url.includes(`${name}@0.1.0-pilot.1/${name}-0.1.0-pilot.1.zip`)), `${name} not pinned at 0.1.0-pilot.1`);
    assert.ok(urls.some((url) => url.includes('nakara_cargen_fix@1.0.0/nakara_cargen_fix-1.0.0.zip')), 'nakara_cargen_fix is not pinned');
    const provided = new Set(tasks.flatMap(providedResources));
    for (const name of ensures(readCfg(fw))) assert.ok(provided.has(name) || CFX_DEFAULTS.has(name), `${name} has no download and is not a cfx default`);
  });

  test(`${fw}: server.cfg is safe and starts Guard in observe mode`, () => {
    const cfg = readCfg(fw);
    for (const pattern of [
      /^set onesync on$/m,
      /^set sv_scriptHookAllowed 0$/m,
      /^set aeterna_guard_mode "observe"$/m,
      /^ensure aeterna_guard$/m,
      /^setr aeterna_locale "en"$/m,
      /^# set sv_entityLockdown relaxed$/m,
    ]) {
      assert.match(cfg, pattern);
    }
    assert.doesNotMatch(cfg, /^setr\s+aeterna_guard_mode\b/m, 'aeterna_guard_mode is server-only: use set, not setr');
    for (const line of active(cfg)) {
      if (!SECRET.test(line)) continue;
      const parts = line.split(/\s+/);
      const value = parts.slice(['set', 'setr', 'sets', 'seta'].includes(parts[0]) ? 2 : 1).join(' ');
      assert.ok(/^("?\{\{[^}]+\}\}"?|"")$/.test(value), `secret-like key has a literal value: ${line}`);
    }
  });

  test(`${fw}: the kit version is a comment and the template needs no substitution`, () => {
    const recipe = readRecipe(fw);
    assert.doesNotMatch(recipe, /TODO/i);
    assert.doesNotMatch(recipe, /aeternaKitVersion:/);
    assert.doesNotMatch(recipe, /__AETERNA_KIT_VERSION__/);
    assert.doesNotMatch(recipe, /"action":\s*"replace_string"/);
    assert.match(recipe, /0\.3\.0-pilot\.1/);
    assert.doesNotMatch(readCfg(fw), /__AETERNA_KIT_VERSION__/);
  });

  test(`${fw}: gate and pulse stay commented until Tickets is paired`, () => {
    const cfg = readCfg(fw);
    const ensured = ensures(cfg);
    assert.ok(!ensured.includes('aeterna_gate'), 'a commented aeterna_gate ensure must be ignored');
    assert.ok(!ensured.includes('aeterna_pulse'), 'a commented aeterna_pulse ensure must be ignored');
    assert.doesNotMatch(cfg, /^ensure aeterna_gate$/m);
    assert.doesNotMatch(cfg, /^ensure aeterna_pulse$/m);
    assert.match(cfg, /^# ensure aeterna_gate$/m);
    assert.match(cfg, /^# ensure aeterna_pulse$/m);
    assert.match(cfg, /Pair nakara_tickets first and set aeterna_gate_enabled true/);
    assert.match(cfg, /Pair nakara_tickets first and set aeterna_pulse_enabled true/);
  });

  test(`${fw}: aeterna_testkit is ensured after every other aeterna_* package`, () => {
    const kit = ensures(readCfg(fw)).filter((name) => name.startsWith('aeterna_'));
    assert.ok(kit.includes('aeterna_testkit'), 'aeterna_testkit is not ensured');
    assert.equal(kit.indexOf('aeterna_testkit'), kit.length - 1, 'aeterna_testkit must be the last aeterna_* ensure');
  });

  test(`${fw}: server.cfg carries the kit's add_ace and add_principal lines`, () => {
    const cfgLines = readCfg(fw).split(/\r?\n/).map((line) => line.trim());
    const kitLines = readFileSync(path.join(RECIPES, '..', 'kits/starter/resources.cfg'), 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^(#\s*)?add_(ace|principal)\s/.test(line));
    assert.ok(kitLines.length > 0, 'kits/starter/resources.cfg has no add_ace or add_principal lines');
    for (const line of kitLines) assert.ok(cfgLines.includes(line), `missing kit ACE line: ${line}`);
  });
}

test('qbox: qbx_vehicles is installed after qbx_core with its SQL', () => {
  const tasks = parseTasks(readRecipe('qbox'));
  const ensured = ensures(readCfg('qbox'));
  assert.equal(ensured[ensured.indexOf('qbx_core') + 1], 'qbx_vehicles', 'qbx_vehicles must be ensured right after qbx_core');
  const sql = tasks.filter((task) => task.action === 'query_database').map((task) => task.file);
  assert.ok(sql.includes('./resources/[qbox]/qbx_core/qbx_core.sql'), 'qbx_core SQL is not imported');
  assert.ok(sql.includes('./resources/[qbox]/qbx_vehicles/vehicles.sql'), 'qbx_vehicles SQL is not imported');
});

test('qbox: server.cfg sets the Qbox bridge and the ox_lib console permissions', () => {
  const lines = readCfg('qbox').split(/\r?\n/).map((line) => line.trim());
  for (const line of [
    'setr qbx:enableBridge "true"',
    'set qbx:acknowledge true',
    'add_ace resource.qbx_core command allow',
    'add_ace resource.ox_lib command.add_ace allow',
    'add_ace resource.ox_lib command.remove_ace allow',
    'add_ace resource.ox_lib command.add_principal allow',
    'add_ace resource.ox_lib command.remove_principal allow',
  ]) {
    assert.ok(lines.includes(line), `missing line: ${line}`);
  }
});

test('esx: server.cfg grants es_extended its console permissions and ensures [core]', () => {
  const lines = readCfg('esx').split(/\r?\n/).map((line) => line.trim());
  for (const line of [
    'add_ace resource.es_extended command.add_ace allow',
    'add_ace resource.es_extended command.add_principal allow',
    'add_ace resource.es_extended command.remove_principal allow',
    'add_ace resource.es_extended command.stop allow',
  ]) {
    assert.ok(lines.includes(line), `missing line: ${line}`);
  }
  const core = lines.indexOf('ensure [core]');
  const esExt = lines.indexOf('ensure es_extended');
  assert.ok(core >= 0, 'ensure [core] is missing');
  assert.ok(esExt >= 0 && core > esExt, 'ensure [core] must come after ensure es_extended');
});

test('esx: states the FXServer b177 requirement for ESX 1.16.4', () => {
  assert.match(readRecipe('esx'), /b177/);
  assert.match(readRecipe('esx'), /1\.16\.4/);
  assert.match(readCfg('esx'), /b177/);
});

test('README: both recipes require b177 and record the measured P3 smoke', () => {
  const readme = readFileSync(path.join(RECIPES, 'README.md'), 'utf8');
  assert.match(readme, /b177/);
  assert.match(readme, /attempt to assign to const variable 'weapon'/);
  assert.match(readme, /attempt to assign to const variable 'account'/);
  assert.doesNotMatch(readme, /not yet proven/i);
  assert.doesNotMatch(readme, /not proven against/i);
  assert.match(readme, /Measured/);
  assert.match(readme, /P3 smoke 2026-12-06/);
  assert.match(readme, /\[fatal\] 0/);
});

test('README documents both recipes and the lint command', () => {
  const readme = readFileSync(path.join(RECIPES, 'README.md'), 'utf8');
  assert.match(readme, /Qbox/);
  assert.match(readme, /ESX/);
  assert.match(readme, /node --test recipes\/test/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseRecipe, releaseZipNames, toPlan } from '../plan.mjs';

const RELEASE = 'https://github.com/aeterna/nakara-oss/releases/download/';
const recipe = (fw) =>
  readFileSync(fileURLToPath(new URL(`../../../recipes/${fw}/recipe.yaml`, import.meta.url)), 'utf8');

test('parseRecipe reads both real recipes: every task has an action, qbox connects the database', () => {
  for (const fw of ['qbox', 'esx']) {
    const tasks = parseRecipe(recipe(fw));
    assert.ok(tasks.length > 20, `${fw} recipe should have many tasks`);
    for (const task of tasks) assert.equal(typeof task.action, 'string');
    const planned = toPlan(tasks, { fw });
    assert.deepEqual(planned.tasks, tasks);
  }
  assert.ok(parseRecipe(recipe('qbox')).some((task) => task.action === 'connect_database'));
});

test('parseRecipe ignores the header and comment lines', () => {
  const text = [
    '# txAdmin recipe: a test recipe.',
    'name: Test recipe',
    "description: 'not a task'",
    'tags: [qbox]',
    'tasks:',
    '  # - { "action": "unzip", "src": "./a.zip", "dest": "./x" }',
    '  - { "action": "waste_time", "seconds": 1 }',
  ].join('\n');
  assert.deepEqual(parseRecipe(text), [{ action: 'waste_time', seconds: 1 }]);
});

test('parseRecipe throws with the line number on a broken JSON line', () => {
  const text = 'name: broken\ntasks:\n  - { "action": "unzip", "src": ./a.zip, "dest": "./x" }\n';
  assert.throws(() => parseRecipe(text), /recipe line 3/);
});

test('toPlan maps fw to its port, image and empty task list', () => {
  const qbox = toPlan([], { fw: 'qbox' });
  assert.deepEqual([qbox.fw, qbox.port, qbox.image, qbox.tasks],
    ['qbox', 30170, 'game-server-fxserver-enhanced:b180', []]);
  const esx = toPlan([], { fw: 'esx' });
  assert.deepEqual([esx.fw, esx.port, esx.image, esx.tasks],
    ['esx', 30180, 'game-server-fxserver-enhanced:b177', []]);
});

test('toPlan rejects an unknown fw and an unknown action', () => {
  assert.throws(() => toPlan([], { fw: 'vrp' }), /unknown framework: vrp/);
  assert.throws(() => toPlan([{ action: 'download_docker' }], { fw: 'qbox' }),
    /unknown action: download_docker/);
});

test('toPlan rejects paths without ./ and paths containing ..', () => {
  assert.throws(() => toPlan([{ action: 'unzip', src: 'recipe-cache/a.zip', dest: './r' }], { fw: 'qbox' }),
    /src/);
  assert.throws(() => toPlan([{ action: 'unzip', src: './../a.zip', dest: './r' }], { fw: 'qbox' }),
    /src/);
  assert.throws(() => toPlan([{ action: 'move_path', src: './a', dest: 'resources/x' }], { fw: 'qbox' }),
    /dest/);
  assert.throws(() => toPlan([{ action: 'write_file', file: './a/../b.sql', data: 'x' }], { fw: 'qbox' }),
    /file/);
  assert.throws(() => toPlan([{
    action: 'download_file',
    url: 'https://github.com/x/y/releases/download/v1/y.zip',
    path: 'recipe-cache/y.zip',
  }], { fw: 'qbox' }), /path/);
});

test('kitZips swaps the matching kit download for local_file and leaves other downloads alone', () => {
  const tasks = [
    { action: 'download_file', url: `${RELEASE}aeterna_core@0.3.0-pilot.1/aeterna_core-0.3.0-pilot.1.zip`,
      path: './recipe-cache/aeterna_core.zip' },
    { action: 'download_file', url: 'https://github.com/overextended/ox_lib/releases/download/v3.40.3/ox_lib.zip',
      path: './recipe-cache/ox_lib.zip' },
  ];
  const plan = toPlan(tasks, { fw: 'qbox', kitZips: { 'aeterna_core-0.3.0-pilot.1.zip': '/kit/core.zip' } });
  assert.deepEqual(plan.tasks[0],
    { action: 'local_file', name: 'aeterna_core-0.3.0-pilot.1.zip', path: './recipe-cache/aeterna_core.zip' });
  assert.deepEqual(plan.tasks[1], tasks[1]);
  assert.equal(toPlan(tasks, { fw: 'qbox' }).tasks[0].action, 'download_file');
});

test('releaseZipNames lists the nakara-oss release zips of the qbox recipe in order', () => {
  const names = releaseZipNames(parseRecipe(recipe('qbox')));
  assert.equal(names[0], 'aeterna_core-0.3.0-pilot.1.zip');
  assert.ok(names.includes('aeterna_testkit-0.3.0-pilot.1.zip'));
  assert.ok(names.includes('nakara_cargen_fix-1.0.0.zip'));
  assert.equal(names.includes('ox_lib.zip'), false);
  assert.deepEqual(releaseZipNames([]), []);
});

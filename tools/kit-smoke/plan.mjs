import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RELEASE_URL = 'https://github.com/aeterna/nakara-oss/releases/download/';
const DEFAULT_TARGETS_PATH = fileURLToPath(new URL('../../kits/starter/evidence/targets.json', import.meta.url));
const FRAMEWORKS = {
  qbox: { port: 30170, image: 'game-server-fxserver-enhanced:b180' },
  esx: { port: 30180, image: 'game-server-fxserver-enhanced:b177' },
};
export const CELLS = {
  'qbox-gta5enhanced': { fw: 'qbox', edition: 'gta5enhanced', port: 30170 },
  'esx-gta5enhanced': { fw: 'esx', edition: 'gta5enhanced', port: 30180 },
  'qbox-gta5': { fw: 'qbox', edition: 'gta5', port: 30190 },
  'esx-gta5': { fw: 'esx', edition: 'gta5', port: 30200 },
};
const ACTIONS = [
  'download_file', 'download_github', 'move_path', 'unzip', 'write_file',
  'connect_database', 'query_database', 'waste_time', 'load_vars', 'remove_path',
];

const lastSegment = (url) => url.split('/').pop();

/** Path fields must be relative to server-data and may never climb out of it. */
function checkPath(value, field) {
  if (value === undefined) return;
  if (typeof value !== 'string' || !value.startsWith('./') || value.includes('..')) {
    throw new Error(`${field} must be a server-data path that starts with ./ and never contains ..`);
  }
}

/** Parse the one-line JSON tasks of a txAdmin recipe in order; a line that fails to parse throws with its line number. */
export function parseRecipe(text) {
  const tasks = [];
  const lines = String(text).split(/\r?\n/);
  let inTasks = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^tasks:\s*$/.test(line)) inTasks = true;
    if (!inTasks) continue;
    const match = /^\s*-\s*(\{.*\})\s*$/.exec(line);
    if (!match) continue;
    try {
      tasks.push(JSON.parse(match[1]));
    } catch (error) {
      throw new Error(`recipe line ${i + 1} is not valid task JSON: ${error.message}`);
    }
  }
  return tasks;
}

/** Read and validate kits/starter/evidence/targets.json. */
export function readTargets(path = DEFAULT_TARGETS_PATH, readFile = (file) => readFileSync(file, 'utf8')) {
  const data = JSON.parse(readFile(path));
  if (!data || data.schema !== 'aeterna.kit-targets/1' || !data.cells || typeof data.cells !== 'object') {
    throw new Error('targets.json must have schema aeterna.kit-targets/1 and a cells object');
  }
  return data;
}

function cellImage(edition, build) {
  const clean = String(build).trim();
  if (!clean) throw new Error('targets.json cell fxserver build must not be empty');
  return edition === 'gta5enhanced'
    ? `game-server-fxserver-enhanced:b${clean.replace(/^b/, '')}`
    : `game-server-fxserver-legacy:${clean}`;
}

function planTasks(tasks, kitZips) {
  const plan = [];
  for (const task of tasks) {
    if (!task || typeof task !== 'object') throw new Error('recipe task must be an object');
    if (!ACTIONS.includes(task.action)) throw new Error(`unknown action: ${task.action}`);
    let out = task;
    if (task.action === 'download_file' && String(task.url || '').startsWith(RELEASE_URL)) {
      const name = lastSegment(task.url);
      if (Object.hasOwn(kitZips, name)) out = { action: 'local_file', name, path: task.path };
    }
    checkPath(out.path, 'path');
    checkPath(out.dest, 'dest');
    checkPath(out.file, 'file');
    if (out.src !== undefined && !/^https?:\/\//.test(out.src)) checkPath(out.src, 'src');
    plan.push(out);
  }
  return plan;
}

/** Build the smoke plan for a framework or cell: only known recipe actions, safe paths, and local kit zips. */
export function toPlan(tasks, { fw, cell, targets, targetsPath, kitZips = {} } = {}) {
  if (fw !== undefined && cell !== undefined) throw new Error('--cell and --fw cannot be used together');
  if (cell !== undefined) {
    const meta = CELLS[cell];
    if (!meta) throw new Error(`unknown cell: ${cell}`);
    const targetData = targets ?? readTargets(targetsPath);
    const entry = targetData.cells?.[cell];
    if (!entry || typeof entry !== 'object') throw new Error(`missing cell in targets.json: ${cell}`);
    if (entry.waits !== undefined) {
      return { cell, fw: meta.fw, port: meta.port, waits: String(entry.waits), tasks: [] };
    }
    if (entry.fxserver === undefined) throw new Error(`missing fxserver build for ${cell} in targets.json`);
    return { cell, fw: meta.fw, port: meta.port, image: cellImage(meta.edition, entry.fxserver), tasks: planTasks(tasks, kitZips) };
  }
  const meta = FRAMEWORKS[fw];
  if (!meta) throw new Error(`unknown framework: ${fw} (qbox or esx)`);
  return { fw, port: meta.port, image: meta.image, tasks: planTasks(tasks, kitZips) };
}

/** File names of the nakara-oss release zips a parsed recipe downloads, in recipe order (for the runner's --kit-dir check). */
export function releaseZipNames(tasks) {
  const names = [];
  for (const task of Array.isArray(tasks) ? tasks : []) {
    if (task && task.action === 'download_file' && String(task.url || '').startsWith(RELEASE_URL)) {
      names.push(lastSegment(task.url));
    }
  }
  return names;
}

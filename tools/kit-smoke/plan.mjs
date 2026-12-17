const RELEASE_URL = 'https://github.com/aeterna/nakara-oss/releases/download/';
const FRAMEWORKS = {
  qbox: { port: 30170, image: 'game-server-fxserver-enhanced:b180' },
  esx: { port: 30180, image: 'game-server-fxserver-enhanced:b177' },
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

/** Build the smoke plan for qbox or esx: only known recipe actions, safe relative paths, and kit release downloads swapped for local files. */
export function toPlan(tasks, { fw, kitZips = {} } = {}) {
  const meta = FRAMEWORKS[fw];
  if (!meta) throw new Error(`unknown framework: ${fw} (qbox or esx)`);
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
  return { fw, port: meta.port, image: meta.image, tasks: plan };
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

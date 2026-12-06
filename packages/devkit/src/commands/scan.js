import { scanFolder } from '../scan/index.js';

// `fivem-devkit scan <folder>` keeps the run contract { findings, exitCode, notScanned } and
// reports escrowed and unreadable files as "not scanned" instead of guessing they are clean.
export async function run({ cwd = process.cwd(), args = [] } = {}) {
  return scanFolder({ cwd, folder: args[0] ?? '.' });
}

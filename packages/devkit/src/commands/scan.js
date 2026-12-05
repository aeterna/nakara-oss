import path from 'node:path';
import { walk } from '../fs.js';

// `fivem-devkit scan` walks a resource folder. The checks land in Kit 0.3 lane I; until then the
// command still refuses to call a folder clean: escrowed .fxap files are reported as not scanned.
const FXAP = ['.fxap'];

export async function run({ cwd = process.cwd(), args = [] } = {}) {
  const folder = path.resolve(cwd, args[0] ?? '.');
  const notScanned = walk(folder, { exts: FXAP }).length;
  return {
    findings: [
      {
        id: 'not-implemented',
        severity: 'info',
        message: 'scan: checks arrive in Kit 0.3 lane I',
      },
    ],
    exitCode: 0,
    notScanned,
  };
}

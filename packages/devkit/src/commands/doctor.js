// `fivem-devkit doctor` checks a FiveM server install. The checks live in ../doctor/.
import { runDoctor } from '../doctor/index.js';

export async function run({ cwd, args } = {}) {
  return runDoctor({ cwd, args });
}

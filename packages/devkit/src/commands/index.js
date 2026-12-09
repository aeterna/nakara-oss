import { run as doctor } from './doctor.js';
import { run as guardMigrate } from './guard-migrate.js';
import { run as scan } from './scan.js';

export { doctor, guardMigrate, scan };
export const commands = { doctor, 'guard-migrate': guardMigrate, scan };
export default commands;

import { run as doctor } from './doctor.js';
import { run as scan } from './scan.js';

export { doctor, scan };
export const commands = { doctor, scan };
export default commands;

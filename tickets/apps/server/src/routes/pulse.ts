import type { FastifyInstance } from 'fastify';
import pulseEvents from './pulse-events.js';
import pulseGuard from './pulse-guard.js';
import pulseStaff from './pulse-staff.js';

export default async function (app: FastifyInstance) {
  await app.register(pulseEvents);
  await app.register(pulseGuard);
  await app.register(pulseStaff);
}

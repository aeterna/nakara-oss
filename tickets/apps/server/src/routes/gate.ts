import type { FastifyInstance } from 'fastify';
import gateEvents from './gate-events.js';
import gateStaff from './gate-staff.js';
import gateUser from './gate-user.js';

export default async function (app: FastifyInstance) {
  await app.register(gateEvents);
  await app.register(gateUser);
  await app.register(gateStaff);
}

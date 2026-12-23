import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import {
  gameServers,
  storeRongroiEvents,
  validateRongroiEvents,
  type RongroiEventInput,
} from '@nakara-tickets/db';
import { registerBridgeEventKind } from './bridge-events.js';

function invalidEventError(field: string): Error {
  const err = new Error(`invalid rongroi event: ${field}`) as Error & {
    statusCode?: number;
    code?: string;
    field?: string;
  };
  err.statusCode = 400;
  err.code = 'invalid';
  err.field = field;
  return err;
}

export default async function (app: FastifyInstance) {
  registerBridgeEventKind('rongroi', async (gameServerId, events) => {
    const validation = validateRongroiEvents(events);
    if (!validation.ok) {
      throw invalidEventError(validation.field);
    }

    const db = app.db;
    if (!db) {
      throw new Error('database is not available');
    }

    const [server] = await db
      .select({ guild_id: gameServers.guild_id })
      .from(gameServers)
      .where(eq(gameServers.id, gameServerId))
      .limit(1);

    if (!server) {
      throw new Error(`game server ${gameServerId} not found`);
    }

    await storeRongroiEvents(
      db,
      server.guild_id,
      gameServerId,
      events as RongroiEventInput[],
    );
  });
}

import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { GateError, createGateLinkCode, gameServers } from '@nakara-tickets/db';
import { registerBridgeEventKind } from './bridge-events.js';

const GATE_EVENT_KEYS = ['type', 'code', 'player', 'name', 'at'] as const;
const CODE_RE = /^[2-9A-HJ-NP-Z]{6,12}$/;
const PLAYER_RE = /^[0-9a-f]{64}$/;

interface GateLinkCodeEvent {
  type: 'link_code';
  code: string;
  player: string;
  name: string;
  at: number;
}

export type GateEventValidation =
  | { ok: true }
  | { ok: false; field: string };

export function validateGateEvents(events: unknown): GateEventValidation {
  if (!Array.isArray(events)) {
    return { ok: false, field: 'events' };
  }

  for (const raw of events) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, field: 'event' };
    }

    const event = raw as Record<string, unknown>;

    if (event.type !== 'link_code') {
      return { ok: false, field: 'type' };
    }
    if (typeof event.code !== 'string' || !CODE_RE.test(event.code)) {
      return { ok: false, field: 'code' };
    }
    if (typeof event.player !== 'string' || !PLAYER_RE.test(event.player)) {
      return { ok: false, field: 'player' };
    }
    if (
      typeof event.name !== 'string' ||
      event.name.length < 1 ||
      event.name.length > 32
    ) {
      return { ok: false, field: 'name' };
    }
    if (typeof event.at !== 'number' || !Number.isInteger(event.at)) {
      return { ok: false, field: 'at' };
    }

    for (const key of Object.keys(event)) {
      if (!(GATE_EVENT_KEYS as readonly string[]).includes(key)) {
        return { ok: false, field: key };
      }
    }
  }

  return { ok: true };
}

function invalidEventError(field: string): Error {
  const err = new Error(`invalid gate event: ${field}`) as Error & {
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
  registerBridgeEventKind('gate', async (gameServerId, events) => {
    const validation = validateGateEvents(events);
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

    for (const event of events as GateLinkCodeEvent[]) {
      try {
        await createGateLinkCode(db, {
          guildId: server.guild_id,
          serverId: gameServerId,
          code: event.code,
          playerHash: event.player,
          name: event.name,
        });
      } catch (err) {
        if (err instanceof GateError && err.code === 'code_taken') {
          continue;
        }
        throw err;
      }
    }
  });
}

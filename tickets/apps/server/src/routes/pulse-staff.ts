import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import {
  auditLog,
  erasePulsePlayer,
  gameServers,
  getPulseSettings,
  inGuild,
  pulseRetention,
  putPulseSettings,
  type PulseSettingsPatch,
  type PulseSettingsRow,
  type TicketsDb,
} from '@nakara-tickets/db';

const PLAYER_HASH_RE = /^[0-9a-f]{64}$/;

const settingsSchema = z.object({
  enabled: z.boolean().optional(),
  retentionDays: z.number().int().min(7).max(365).optional(),
  retention_days: z.number().int().min(7).max(365).optional(),
  tzOffsetMinutes: z.number().int().min(-720).max(840).optional(),
  tz_offset_minutes: z.number().int().min(-720).max(840).optional(),
  minCohort: z.number().int().min(2).max(50).optional(),
  min_cohort: z.number().int().min(2).max(50).optional(),
});

function toIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toApiSettings(settings: PulseSettingsRow) {
  const updatedAt = toIso(settings.updated_at);

  return {
    guildId: settings.guild_id,
    guild_id: settings.guild_id,
    enabled: settings.enabled,
    retentionDays: settings.retention_days,
    retention_days: settings.retention_days,
    tzOffsetMinutes: settings.tz_offset_minutes,
    tz_offset_minutes: settings.tz_offset_minutes,
    minCohort: settings.min_cohort,
    min_cohort: settings.min_cohort,
    updatedAt,
    updated_at: updatedAt,
  };
}

export default async function (app: FastifyInstance) {
  const rateBuckets = new Map<string, number[]>();
  const RATE_WINDOW_MS = 60_000;
  const RATE_MAX = 300;

  const rateLimit = async (req: FastifyRequest, reply: FastifyReply) => {
    if (reply.sent) return;

    const userId = req.user?.id ?? 'anonymous';
    const now = Date.now();
    const hits = (rateBuckets.get(userId) ?? []).filter((at) => now - at < RATE_WINDOW_MS);

    if (hits.length >= RATE_MAX) {
      rateBuckets.set(userId, hits);
      reply.code(429).send({ code: 'rate_limited', message: 'Too many requests' });
      return;
    }

    hits.push(now);
    rateBuckets.set(userId, hits);
  };

  const eraseBuckets = new Map<string, number[]>();
  const ERASE_WINDOW_MS = 60 * 60 * 1000;
  const ERASE_MAX = 30;

  const eraseRateLimit = async (req: FastifyRequest, reply: FastifyReply) => {
    if (reply.sent) return;

    const userId = req.user?.id ?? 'anonymous';
    const now = Date.now();
    const hits = (eraseBuckets.get(userId) ?? []).filter(
      (at) => now - at < ERASE_WINDOW_MS
    );

    if (hits.length >= ERASE_MAX) {
      eraseBuckets.set(userId, hits);
      reply.code(429).send({ code: 'rate_limited', message: 'Too many requests' });
      return;
    }

    hits.push(now);
    eraseBuckets.set(userId, hits);
  };

  const requireStaff = async (req: FastifyRequest, reply: FastifyReply) => {
    if (typeof app.requireStaff !== 'function') {
      reply.code(500).send({ code: 'misconfigured', message: 'Staff auth misconfigured' });
      return;
    }
    await app.requireStaff(req, reply);
  };

  const staffHooks = [requireStaff, rateLimit];
  const eraseHooks = [requireStaff, rateLimit, eraseRateLimit];

  const guildIdFor = (req: FastifyRequest): string =>
    (req.params as { guildId?: string })?.guildId ?? req.guildId;

  // GET /api/v1/guilds/:guildId/pulse/retention
  app.get(
    '/api/v1/guilds/:guildId/pulse/retention',
    { preHandler: staffHooks },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb;
      const guildId = guildIdFor(req);
      const query = (req.query ?? {}) as Record<string, string | undefined>;

      const serverId = z.string().uuid().safeParse(query.serverId);
      if (!serverId.success) {
        return reply.code(404).send({ code: 'not_found', message: 'server not found' });
      }

      let days = 30;
      if (query.days !== undefined) {
        const parsedDays = z.coerce.number().int().min(7).max(90).safeParse(query.days);
        if (!parsedDays.success) {
          return reply
            .code(400)
            .send({ code: 'invalid', message: 'days must be an integer between 7 and 90' });
        }
        days = parsedDays.data;
      }

      const [server] = await db
        .select({ id: gameServers.id })
        .from(gameServers)
        .where(and(eq(gameServers.id, serverId.data), inGuild(gameServers, guildId)))
        .limit(1);

      if (!server) {
        return reply.code(404).send({ code: 'not_found', message: 'server not found' });
      }

      const result = await pulseRetention(db, guildId, serverId.data, days);
      return reply.send(result);
    }
  );

  // GET /api/v1/guilds/:guildId/pulse/settings
  app.get(
    '/api/v1/guilds/:guildId/pulse/settings',
    { preHandler: staffHooks },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb;
      const guildId = guildIdFor(req);
      const settings = await getPulseSettings(db, guildId);

      if (!settings) {
        return reply.type('application/json').send('null');
      }

      return reply.send(toApiSettings(settings));
    }
  );

  // PUT /api/v1/guilds/:guildId/pulse/settings
  app.put(
    '/api/v1/guilds/:guildId/pulse/settings',
    { preHandler: staffHooks },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb;
      const guildId = guildIdFor(req);

      const parsed = settingsSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'invalid',
          message: parsed.error.issues.map((i) => i.message).join('; '),
        });
      }

      const data = parsed.data;
      const patch: PulseSettingsPatch = {};

      if (data.enabled !== undefined) patch.enabled = data.enabled;

      const retentionDays =
        data.retentionDays !== undefined ? data.retentionDays : data.retention_days;
      if (retentionDays !== undefined) patch.retention_days = retentionDays;

      const tzOffsetMinutes =
        data.tzOffsetMinutes !== undefined ? data.tzOffsetMinutes : data.tz_offset_minutes;
      if (tzOffsetMinutes !== undefined) patch.tz_offset_minutes = tzOffsetMinutes;

      const minCohort = data.minCohort !== undefined ? data.minCohort : data.min_cohort;
      if (minCohort !== undefined) patch.min_cohort = minCohort;

      const updated = await putPulseSettings(db, guildId, patch);
      return reply.send(toApiSettings(updated));
    }
  );

  // DELETE /api/v1/guilds/:guildId/pulse/players/:playerHash
  app.delete(
    '/api/v1/guilds/:guildId/pulse/players/:playerHash',
    { preHandler: eraseHooks },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb;
      const guildId = guildIdFor(req);
      const { playerHash } = req.params as { playerHash: string };

      if (!PLAYER_HASH_RE.test(playerHash)) {
        return reply
          .code(400)
          .send({ code: 'invalid', message: 'playerHash must be 64 lowercase hex characters' });
      }

      const result = await erasePulsePlayer(db, guildId, playerHash);

      await db.insert(auditLog).values({
        guild_id: guildId,
        actor_id: req.user.id,
        kind: 'pulse.erase',
        target: null,
        detail: { events: result.events, players: result.players },
      });

      return reply.send({ events: result.events, players: result.players });
    }
  );
}

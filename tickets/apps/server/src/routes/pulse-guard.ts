import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { and, eq, gte, lt } from 'drizzle-orm';
import { sealBytes } from '@nakara-tickets/core';
import { gameServers, getPulseSettings, guardAlerts, inGuild, pulseEvents, writeAudit, type TicketsDb } from '@nakara-tickets/db';

const DAY_MS = 24 * 60 * 60 * 1000;
const GUARD_CHECKS = ['event', 'explosion', 'entity', 'entity_model', 'money', 'command', 'watchdog', 'exempt'] as const;
const WEBHOOK_RE = /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/[0-9]{17,20}\/[A-Za-z0-9_-]{30,100}$/;

const alertsSchema = z.object({
  enabled: z.boolean().optional(),
  checks: z.array(z.enum(GUARD_CHECKS)).optional(),
  intervalMinutes: z.number().int().min(15).max(1440).optional(),
  webhookUrl: z.string().optional(),
}).strict();

const dayKey = (ms: number, offsetMin: number) => new Date(ms + offsetMin * 60_000).toISOString().slice(0, 10);
const dayStartMs = (key: string, offsetMin: number) => Date.parse(`${key}T00:00:00.000Z`) - offsetMin * 60_000;

function sameChecks(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setB = new Set(b);
  return a.every((c) => setB.has(c));
}

function toApiAlerts(row: typeof guardAlerts.$inferSelect | null) {
  const lastSent = row?.last_sent_at ? new Date(row.last_sent_at) : null;
  return {
    enabled: row?.enabled ?? false,
    checks: row?.checks ?? [],
    intervalMinutes: row?.interval_minutes ?? 15,
    webhookSet: Boolean(row?.webhook_enc),
    lastSentAt: lastSent && !Number.isNaN(lastSent.getTime()) ? lastSent.toISOString() : null,
  };
}

export default async function (app: FastifyInstance) {
  const rateBuckets = new Map<string, number[]>();
  const rateLimit = async (req: FastifyRequest, reply: FastifyReply) => {
    if (reply.sent) return;
    const userId = req.user?.id ?? 'anonymous';
    const now = Date.now();
    const hits = (rateBuckets.get(userId) ?? []).filter((at) => now - at < 60_000);
    if (hits.length >= 300) {
      rateBuckets.set(userId, hits);
      reply.code(429).send({ code: 'rate_limited', message: 'Too many requests' });
      return;
    }
    hits.push(now);
    rateBuckets.set(userId, hits);
  };

  const requireStaff = async (req: FastifyRequest, reply: FastifyReply) => {
    if (typeof app.requireStaff !== 'function') {
      reply.code(500).send({ code: 'misconfigured', message: 'Staff auth misconfigured' });
      return;
    }
    await app.requireStaff(req, reply);
  };

  const staffHooks = [requireStaff, rateLimit];
  const guildIdFor = (req: FastifyRequest) => (req.params as { guildId?: string })?.guildId ?? req.guildId;

  app.get('/api/v1/guilds/:guildId/pulse/guard', { preHandler: staffHooks }, async (req, reply) => {
    const db = req.server.db as TicketsDb;
    const guildId = guildIdFor(req);
    const query = (req.query ?? {}) as Record<string, string | undefined>;
    const serverId = z.string().uuid().safeParse(query.serverId);
    if (!serverId.success) return reply.code(404).send({ code: 'not_found', message: 'server not found' });

    let days = 14;
    if (query.days !== undefined) {
      const parsedDays = z.coerce.number().int().min(1).max(90).safeParse(query.days);
      if (!parsedDays.success) return reply.code(400).send({ code: 'invalid', message: 'days must be 1-90' });
      days = parsedDays.data;
    }

    const [server] = await db.select({ id: gameServers.id }).from(gameServers)
      .where(and(eq(gameServers.id, serverId.data), inGuild(gameServers, guildId))).limit(1);
    if (!server) return reply.code(404).send({ code: 'not_found', message: 'server not found' });

    const settings = await getPulseSettings(db, guildId);
    const tz = settings?.tz_offset_minutes ?? 420;
    if (!settings?.enabled) return reply.send({ tz, checks: [], rows: [] });

    const nowMs = Date.now();
    const windowStart = new Date(dayStartMs(dayKey(nowMs - (days - 1) * DAY_MS, tz), tz));
    const windowEnd = new Date(dayStartMs(dayKey(nowMs, tz), tz) + DAY_MS);
    const events = await db.select({ at: pulseEvents.at, data: pulseEvents.data }).from(pulseEvents)
      .where(and(inGuild(pulseEvents, guildId), eq(pulseEvents.server_id, serverId.data), eq(pulseEvents.type, 'guard_count'), gte(pulseEvents.at, windowStart), lt(pulseEvents.at, windowEnd)));

    const byCheck = new Map<string, number>();
    const byDayCheck = new Map<string, { day: string; check: string; n: number }>();
    for (const ev of events) {
      const d = ev.data as { check?: unknown; n?: unknown } | null;
      if (!d || typeof d.check !== 'string' || typeof d.n !== 'number' || !Number.isFinite(d.n)) continue;
      const day = dayKey(ev.at.getTime(), tz);
      byCheck.set(d.check, (byCheck.get(d.check) ?? 0) + d.n);
      const key = `${day}\0${d.check}`;
      const existing = byDayCheck.get(key);
      if (existing) existing.n += d.n;
      else byDayCheck.set(key, { day, check: d.check, n: d.n });
    }

    const checks = Array.from(byCheck.entries()).map(([check, total]) => ({ check, total }))
      .sort((a, b) => b.total - a.total || a.check.localeCompare(b.check));
    const rows = Array.from(byDayCheck.values())
      .sort((a, b) => b.day.localeCompare(a.day) || a.check.localeCompare(b.check));
    return reply.send({ tz, checks, rows });
  });

  app.get('/api/v1/guilds/:guildId/pulse/guard/alerts', { preHandler: staffHooks }, async (req, reply) => {
    const db = req.server.db as TicketsDb;
    const [row] = await db.select().from(guardAlerts).where(inGuild(guardAlerts, guildIdFor(req))).limit(1);
    return reply.send(toApiAlerts(row ?? null));
  });

  app.put('/api/v1/guilds/:guildId/pulse/guard/alerts', { preHandler: staffHooks }, async (req, reply) => {
    const db = req.server.db as TicketsDb;
    const guildId = guildIdFor(req);
    const parsed = alertsSchema.safeParse(req.body ?? {});
    if (!parsed.success) return reply.code(400).send({ code: 'invalid', message: 'Invalid guard alerts payload' });

    const data = parsed.data;
    if (data.webhookUrl !== undefined && data.webhookUrl !== '' && !WEBHOOK_RE.test(data.webhookUrl)) {
      return reply.code(400).send({ code: 'invalid', message: 'Invalid Discord webhook URL' });
    }

    const [existing] = await db.select().from(guardAlerts).where(inGuild(guardAlerts, guildId)).limit(1);
    const prevEnabled = existing?.enabled ?? false;
    const prevChecks = existing?.checks ?? [];
    const prevInterval = existing?.interval_minutes ?? 15;
    const prevWebhookEnc = existing?.webhook_enc ?? null;
    const prevLastSentAt = existing?.last_sent_at ?? null;

    const nextEnabled = data.enabled ?? prevEnabled;
    let nextWebhookEnc = prevWebhookEnc;
    let webhookChanged = false;
    if (data.webhookUrl === '') {
      nextWebhookEnc = null;
      webhookChanged = prevWebhookEnc !== null;
    } else if (data.webhookUrl !== undefined) {
      const config = req.server.config ?? app.config;
      if (!config?.TICKETS_DATA_KEY) {
        return reply.code(500).send({ code: 'misconfigured', message: 'Server misconfigured' });
      }
      nextWebhookEnc = sealBytes(config.TICKETS_DATA_KEY, Buffer.from(data.webhookUrl, 'utf8')).toString('base64');
      webhookChanged = true;
    }
    if (nextEnabled && !nextWebhookEnc) {
      return reply.code(400).send({ code: 'invalid', message: 'webhookUrl is required when enabled is true' });
    }

    const nextChecks = data.checks !== undefined ? [...new Set(data.checks)] : prevChecks;
    const nextInterval = data.intervalMinutes ?? prevInterval;
    const nextLastSentAt = (!prevEnabled && nextEnabled) || webhookChanged ? null : prevLastSentAt;

    const changedFields: string[] = [];
    if (nextEnabled !== prevEnabled) changedFields.push('enabled');
    if (!sameChecks(nextChecks, prevChecks)) changedFields.push('checks');
    if (nextInterval !== prevInterval) changedFields.push('intervalMinutes');
    if (webhookChanged) changedFields.push('webhookUrl');

    const now = new Date();
    const [updated] = await db.insert(guardAlerts)
      .values({ guild_id: guildId, enabled: nextEnabled, webhook_enc: nextWebhookEnc, checks: nextChecks, interval_minutes: nextInterval, last_sent_at: nextLastSentAt, updated_at: now })
      .onConflictDoUpdate({ target: guardAlerts.guild_id, set: { enabled: nextEnabled, webhook_enc: nextWebhookEnc, checks: nextChecks, interval_minutes: nextInterval, last_sent_at: nextLastSentAt, updated_at: now } })
      .returning();

    await writeAudit(db, { guildId, actorId: req.user.id, kind: 'guard.alerts.update', target: null, detail: { fields: changedFields } });
    return reply.send(toApiAlerts(updated));
  });
}

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import {
  categories,
  getSlaSettings,
  inGuild,
  putSlaSettings,
  slaReport,
  writeAudit,
  type SlaSettingsPatch,
  type SlaSettingsRow,
  type TicketsDb,
} from '@nakara-tickets/db';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_REPORT_DAYS = 30;
const MAX_REPORT_DAYS = 92;

const RFC3339_RE =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:[Zz]|[+-](\d{2}):(\d{2}))$/;

const settingsSchema = z.object({
  firstResponseMinutes: z.number().int().min(1).max(10_080).nullable().optional(),
  first_response_minutes: z.number().int().min(1).max(10_080).nullable().optional(),
  resolveHours: z.number().int().min(1).max(2_160).nullable().optional(),
  resolve_hours: z.number().int().min(1).max(2_160).nullable().optional(),
});

function toIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toApiSettings(settings: SlaSettingsRow) {
  const updatedAt = toIso(settings.updated_at);

  return {
    firstResponseMinutes: settings.first_response_minutes,
    first_response_minutes: settings.first_response_minutes,
    resolveHours: settings.resolve_hours,
    resolve_hours: settings.resolve_hours,
    updatedAt,
    updated_at: updatedAt,
  };
}

function parseRfc3339(value: unknown): Date | null {
  if (typeof value !== 'string') return null;

  const match = RFC3339_RE.exec(value);
  if (!match) return null;

  const [, yearStr, monthStr, dayStr, hourStr, minuteStr, secondStr] = match;
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const hour = Number(hourStr);
  const minute = Number(minuteStr);
  const second = Number(secondStr);

  const calendar = new Date(Date.UTC(year, month - 1, day));
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month - 1 ||
    calendar.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59 ||
    second > 60
  ) {
    return null;
  }

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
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

  const requireStaff = async (req: FastifyRequest, reply: FastifyReply) => {
    if (typeof app.requireStaff !== 'function') {
      reply.code(500).send({ code: 'misconfigured', message: 'Staff auth misconfigured' });
      return;
    }
    await app.requireStaff(req, reply);
  };

  const staffHooks = [requireStaff, rateLimit];

  const guildIdFor = (req: FastifyRequest): string =>
    (req.params as { guildId?: string })?.guildId ?? req.guildId;

  // GET /api/v1/guilds/:guildId/sla/settings
  app.get(
    '/api/v1/guilds/:guildId/sla/settings',
    { preHandler: staffHooks },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb;
      const guildId = guildIdFor(req);
      const settings = await getSlaSettings(db, guildId);

      if (!settings) {
        return reply.type('application/json').send('null');
      }

      return reply.send(toApiSettings(settings));
    }
  );

  // PUT /api/v1/guilds/:guildId/sla/settings
  app.put(
    '/api/v1/guilds/:guildId/sla/settings',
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
      const patch: SlaSettingsPatch = {};

      const firstResponseMinutes =
        data.firstResponseMinutes !== undefined
          ? data.firstResponseMinutes
          : data.first_response_minutes;
      if (firstResponseMinutes !== undefined) {
        patch.firstResponseMinutes = firstResponseMinutes;
      }

      const resolveHours =
        data.resolveHours !== undefined ? data.resolveHours : data.resolve_hours;
      if (resolveHours !== undefined) {
        patch.resolveHours = resolveHours;
      }

      const updated = await putSlaSettings(db, guildId, patch);

      await writeAudit(db, {
        guildId,
        actorId: req.user.id,
        kind: 'sla.update',
        target: null,
        detail: { fields: Object.keys(data) },
      });

      return reply.send(toApiSettings(updated));
    }
  );

  // GET /api/v1/guilds/:guildId/sla/report
  app.get(
    '/api/v1/guilds/:guildId/sla/report',
    { preHandler: staffHooks },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb;
      const guildId = guildIdFor(req);
      const query = (req.query ?? {}) as Record<string, string | undefined>;
      const now = new Date();

      let from: Date;
      let to: Date;

      if (query.from === undefined && query.to === undefined) {
        to = now;
        from = new Date(to.getTime() - DEFAULT_REPORT_DAYS * DAY_MS);
      } else {
        if (query.from === undefined) {
          from = new Date(now.getTime() - DEFAULT_REPORT_DAYS * DAY_MS);
        } else {
          const parsedFrom = parseRfc3339(query.from);
          if (!parsedFrom) {
            return reply.code(400).send({
              code: 'invalid',
              message: 'from must be an RFC 3339 timestamp',
            });
          }
          from = parsedFrom;
        }

        if (query.to === undefined) {
          to = now;
        } else {
          const parsedTo = parseRfc3339(query.to);
          if (!parsedTo) {
            return reply.code(400).send({
              code: 'invalid',
              message: 'to must be an RFC 3339 timestamp',
            });
          }
          to = parsedTo;
        }
      }

      if (from.getTime() >= to.getTime()) {
        return reply.code(400).send({
          code: 'invalid',
          message: 'from must be before to',
        });
      }

      if (to.getTime() - from.getTime() > MAX_REPORT_DAYS * DAY_MS) {
        return reply.code(400).send({
          code: 'invalid',
          message: `report range must not exceed ${MAX_REPORT_DAYS} days`,
        });
      }

      let categoryId: string | undefined;
      if (query.categoryId !== undefined) {
        const parsedCategory = z.string().uuid().safeParse(query.categoryId);
        if (!parsedCategory.success) {
          return reply.code(404).send({ code: 'not_found', message: 'category not found' });
        }

        const [category] = await db
          .select({ id: categories.id })
          .from(categories)
          .where(and(eq(categories.id, parsedCategory.data), inGuild(categories, guildId)))
          .limit(1);

        if (!category) {
          return reply.code(404).send({ code: 'not_found', message: 'category not found' });
        }

        categoryId = category.id;
      }

      const report = await slaReport(db, guildId, { from, to, now, categoryId });

      return reply.send({
        ...report,
        from: from.toISOString(),
        to: to.toISOString(),
      });
    }
  );
}

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getSettings, rongroiCases, updateSettings, TicketError, writeAudit, type TicketsDb } from '@nakara-tickets/db';

const snowflakeRegex = /^[0-9]{17,20}$/;

const guildSettingsSchema = z.object({
  locale: z.enum(['th', 'en']),
  retentionDays: z.number().int().min(1).max(3650).default(90),
  logChannelId: z.string().regex(snowflakeRegex).nullable(),
  ratingDm: z.boolean().default(false),
  privacyPolicyUrl: z.string().url().nullable().optional(),
  rongroiChannelId: z.string().regex(snowflakeRegex).nullable().optional(),
  rongroiViewerRoleIds: z.array(z.string().regex(snowflakeRegex)).max(25).optional(),
});

export default async function (app: FastifyInstance) {
  const requireStaff = async (req: FastifyRequest, reply: FastifyReply) => {
    if (typeof app.requireStaff !== 'function') {
      reply.code(500).send({ code: 'misconfigured', message: 'Staff auth misconfigured' });
      return;
    }
    await app.requireStaff(req, reply);
  };

  app.get(
    '/api/v1/guilds/:guildId/settings',
    { preHandler: [requireStaff] },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb;
      try {
        const s = await getSettings(db, req.guildId);
        return reply.send(s);
      } catch (err: any) {
        if (
          (err instanceof TicketError || err?.name === 'TicketError') &&
          err.code === 'not_found'
        ) {
          return reply.code(404).send({ code: 'not_found', message: 'Settings not found' });
        }
        throw err;
      }
    }
  );

  app.put(
    '/api/v1/guilds/:guildId/settings',
    { preHandler: [requireStaff] },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb;
      const parsed = guildSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'invalid',
          message: parsed.error.issues.map((i) => i.message).join('; '),
        });
      }

      try {
        const before = await getSettings(db, req.guildId);
        const updated = await updateSettings(db, req.guildId, parsed.data);

        const changedFields: string[] = [];
        if (parsed.data.locale !== before.locale) changedFields.push('locale');
        if (parsed.data.retentionDays !== before.retention_days) {
          changedFields.push('retentionDays');
        }
        if ((parsed.data.logChannelId ?? null) !== (before.log_channel_id ?? null)) {
          changedFields.push('logChannelId');
        }
        if (parsed.data.ratingDm !== before.rating_dm) changedFields.push('ratingDm');
        if (
          Object.prototype.hasOwnProperty.call(parsed.data, 'privacyPolicyUrl') &&
          (parsed.data.privacyPolicyUrl ?? null) !== (before.privacy_policy_url ?? null)
        ) {
          changedFields.push('privacyPolicyUrl');
        }
        if (
          Object.prototype.hasOwnProperty.call(parsed.data, 'rongroiChannelId') &&
          (parsed.data.rongroiChannelId ?? null) !== (before.rongroi_channel_id ?? null)
        ) {
          changedFields.push('rongroiChannelId');
          await db
            .update(rongroiCases)
            .set({
              notice_state: 'pending',
              notice_failures: 0,
              notice_next_attempt_at: null,
            })
            .where(
              and(
                eq(rongroiCases.guild_id, req.guildId),
                eq(rongroiCases.notice_state, 'failed'),
              ),
            );
        }
        if (
          parsed.data.rongroiViewerRoleIds !== undefined &&
          JSON.stringify(parsed.data.rongroiViewerRoleIds) !== JSON.stringify(before.rongroi_viewer_role_ids ?? [])
        ) {
          changedFields.push('rongroiViewerRoleIds');
        }

        await writeAudit(db, {
          guildId: req.guildId,
          actorId: req.user.id,
          kind: 'settings.update',
          target: req.guildId,
          detail: { fields: changedFields },
        });

        return reply.send(updated);
      } catch (err: any) {
        if (
          (err instanceof TicketError || err?.name === 'TicketError') &&
          err.code === 'not_found'
        ) {
          return reply.code(404).send({ code: 'not_found', message: 'Settings not found' });
        }
        throw err;
      }
    }
  );
}

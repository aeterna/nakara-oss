import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import {
  listCategories,
  getCategory,
  createCategory,
  updateCategory,
  deleteCategory,
  TicketError,
  gameServers,
  inGuild,
  writeAudit,
  type TicketsDb,
} from '@nakara-tickets/db';

const snowflakeRegex = /^[0-9]{17,20}$/;

const formFieldSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]{1,32}$/),
  label: z.string().min(1).max(45),
  style: z.enum(['short', 'paragraph']),
  required: z.boolean(),
  placeholder: z.string().max(100).optional(),
  maxLength: z.number().int().min(1).max(4000).optional(),
});

const categoryInputSchema = z.object({
  name: z.string().min(1).max(64),
  emoji: z.string().max(64).nullable().optional(),
  staffRoleIds: z.array(z.string().regex(snowflakeRegex)).max(25),
  mode: z.enum(['thread', 'channel']).default('thread'),
  parentChannelId: z.string().regex(snowflakeRegex),
  nameTemplate: z.string().max(64).default('ticket-{number}'),
  welcomeMessage: z.string().max(2000).nullable().optional(),
  form: z.array(formFieldSchema).max(5).nullable().optional(),
  autoCloseHours: z.number().int().min(1).max(720).nullable().optional(),
  maxOpenPerUser: z.number().int().min(1).max(10).default(1),
  gameServerId: z.string().uuid().nullable().optional(),
});

export function formatCategory(cat: any) {
  return {
    id: cat.id,
    name: cat.name,
    emoji: cat.emoji ?? null,
    staffRoleIds: cat.staff_role_ids ?? cat.staffRoleIds ?? [],
    mode: cat.mode,
    parentChannelId: cat.parent_channel_id ?? cat.parentChannelId,
    nameTemplate: cat.name_template ?? cat.nameTemplate ?? 'ticket-{number}',
    welcomeMessage: cat.welcome_message ?? cat.welcomeMessage ?? null,
    form: cat.form ?? null,
    autoCloseHours: cat.auto_close_hours ?? cat.autoCloseHours ?? null,
    maxOpenPerUser: cat.max_open_per_user ?? cat.maxOpenPerUser ?? 1,
    gameServerId: cat.game_server_id ?? cat.gameServerId ?? null,
    createdAt: cat.created_at instanceof Date
      ? cat.created_at.toISOString()
      : new Date(cat.created_at).toISOString(),
  };
}

export default async function (app: FastifyInstance) {
  const requireStaff = async (req: FastifyRequest, reply: FastifyReply) => {
    if (typeof app.requireStaff !== 'function') {
      reply.code(500).send({ code: 'misconfigured', message: 'Staff auth misconfigured' });
      return;
    }
    await app.requireStaff(req, reply);
  };

  app.get(
    '/api/v1/guilds/:guildId/categories',
    { preHandler: [requireStaff] },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb;
      const cats = await listCategories(db, req.guildId);
      return reply.send(cats.map(formatCategory));
    }
  );

  app.post(
    '/api/v1/guilds/:guildId/categories',
    { preHandler: [requireStaff] },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb;
      const parsed = categoryInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'invalid',
          message: parsed.error.issues.map((i) => i.message).join('; '),
        });
      }

      if (parsed.data.gameServerId) {
        const [srv] = await db
          .select({ id: gameServers.id })
          .from(gameServers)
          .where(
            and(
              eq(gameServers.id, parsed.data.gameServerId),
              inGuild(gameServers, req.guildId),
              eq(gameServers.revoked, false)
            )
          )
          .limit(1);
        if (!srv) {
          return reply.code(400).send({ code: 'invalid', message: 'unknown game server' });
        }
      }

      const created = await createCategory(db, req.guildId, parsed.data);
      await writeAudit(db, {
        guildId: req.guildId,
        actorId: req.user.id,
        kind: 'category.create',
        target: created.id,
        detail: { fields: Object.keys(parsed.data) },
      });
      return reply.code(201).send(formatCategory(created));
    }
  );

  app.put(
    '/api/v1/guilds/:guildId/categories/:categoryId',
    { preHandler: [requireStaff] },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb;
      const { categoryId } = req.params as { categoryId: string };
      const parsed = categoryInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'invalid',
          message: parsed.error.issues.map((i) => i.message).join('; '),
        });
      }

      if (parsed.data.gameServerId) {
        const [srv] = await db
          .select({ id: gameServers.id })
          .from(gameServers)
          .where(
            and(
              eq(gameServers.id, parsed.data.gameServerId),
              inGuild(gameServers, req.guildId),
              eq(gameServers.revoked, false)
            )
          )
          .limit(1);
        if (!srv) {
          return reply.code(400).send({ code: 'invalid', message: 'unknown game server' });
        }
      }

      try {
        const before = await getCategory(db, req.guildId, categoryId);
        const updated = await updateCategory(db, req.guildId, categoryId, parsed.data);

        const changedFields: string[] = [];
        if (before.name !== updated.name) changedFields.push('name');
        if ((before.emoji ?? null) !== (updated.emoji ?? null)) changedFields.push('emoji');
        if (
          JSON.stringify(before.staff_role_ids ?? []) !==
          JSON.stringify(updated.staff_role_ids ?? [])
        ) {
          changedFields.push('staffRoleIds');
        }
        if (before.mode !== updated.mode) changedFields.push('mode');
        if (before.parent_channel_id !== updated.parent_channel_id) {
          changedFields.push('parentChannelId');
        }
        if (before.name_template !== updated.name_template) changedFields.push('nameTemplate');
        if ((before.welcome_message ?? null) !== (updated.welcome_message ?? null)) {
          changedFields.push('welcomeMessage');
        }
        if (JSON.stringify(before.form ?? null) !== JSON.stringify(updated.form ?? null)) {
          changedFields.push('form');
        }
        if ((before.auto_close_hours ?? null) !== (updated.auto_close_hours ?? null)) {
          changedFields.push('autoCloseHours');
        }
        if (before.max_open_per_user !== updated.max_open_per_user) {
          changedFields.push('maxOpenPerUser');
        }
        if ((before.game_server_id ?? null) !== (updated.game_server_id ?? null)) {
          changedFields.push('gameServerId');
        }

        await writeAudit(db, {
          guildId: req.guildId,
          actorId: req.user.id,
          kind: 'category.update',
          target: categoryId,
          detail: { fields: changedFields },
        });
        return reply.send(formatCategory(updated));
      } catch (err: any) {
        if (
          (err instanceof TicketError || err?.name === 'TicketError') &&
          err.code === 'not_found'
        ) {
          return reply.code(404).send({ code: 'not_found', message: 'Category not found' });
        }
        throw err;
      }
    }
  );

  app.delete(
    '/api/v1/guilds/:guildId/categories/:categoryId',
    { preHandler: [requireStaff] },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb;
      const { categoryId } = req.params as { categoryId: string };

      try {
        await deleteCategory(db, req.guildId, categoryId);
        await writeAudit(db, {
          guildId: req.guildId,
          actorId: req.user.id,
          kind: 'category.delete',
          target: categoryId,
        });
        return reply.code(204).send();
      } catch (err: any) {
        if (err instanceof TicketError || err?.name === 'TicketError') {
          if (err.code === 'not_found') {
            return reply.code(404).send({ code: 'not_found', message: 'Category not found' });
          }
          if (err.code === 'limit') {
            return reply.code(409).send({
              code: 'conflict',
              message: 'Category cannot be deleted while referenced by tickets',
            });
          }
        }
        throw err;
      }
    }
  );
}

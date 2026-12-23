import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  GateError,
  createGateApplication,
  getGateSettings,
  linkGateCode,
  listUserGateApplications,
  recordGateConsent,
  withdrawGateApplication,
  type GateErrorCode,
  type TicketsDb,
} from '@nakara-tickets/db';

const guardianSchema = z.object({
  name: z.string().min(1).max(80),
  relation: z.string().min(1).max(40),
  consent: z.boolean().optional(),
});

const createApplicationSchema = z.object({
  answers: z.record(z.string(), z.string().max(1000)).optional().default({}),
  consent: z.boolean(),
  consentVersion: z.number().int(),
  under20: z.boolean(),
  guardian: guardianSchema.nullable().optional(),
});

const consentSchema = z.object({
  consent: z.boolean(),
  consentVersion: z.number().int(),
});

const linkSchema = z.object({
  code: z.string().min(1),
});

const LINK_CODE_NOT_FOUND_MESSAGE = 'code_not_found';

const GATE_ERROR_STATUS: Record<GateErrorCode, number> = {
  not_found: 404,
  no_application: 404,
  code_not_found: 404,
  already_pending: 409,
  consent_outdated: 409,
  guardian_consent_required: 409,
  no_server: 409,
  invalid_transition: 409,
  code_taken: 409,
  closed: 409,
  consent_required: 400,
  guardian_required: 400,
  blocked: 403,
};

function sendGateError(reply: FastifyReply, err: GateError) {
  return reply.code(GATE_ERROR_STATUS[err.code]).send({
    code: err.code,
    message: err.message,
  });
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function toMyApplication(application: {
  id: string;
  status: string;
  consent_version: number;
  reviewed_at: Date | null;
  created_at: Date;
  updated_at: Date;
}) {
  return {
    id: application.id,
    status: application.status,
    consentVersion: application.consent_version,
    createdAt: toIso(application.created_at),
    updatedAt: toIso(application.updated_at),
    reviewedAt: toIso(application.reviewed_at),
  };
}

export default async function (app: FastifyInstance) {
  const rateBuckets = new Map<string, number[]>();

  const takeRateLimit = (key: string, limit: number, windowMs: number): boolean => {
    const now = Date.now();
    const cutoff = now - windowMs;
    const hits = (rateBuckets.get(key) ?? []).filter((at) => at > cutoff);

    if (hits.length >= limit) {
      rateBuckets.set(key, hits);
      return false;
    }

    hits.push(now);
    rateBuckets.set(key, hits);
    return true;
  };

  const requireUser = async (req: FastifyRequest, reply: FastifyReply) => {
    if (typeof app.requireUser !== 'function') {
      reply.code(500).send({ code: 'misconfigured', message: 'User auth misconfigured' });
      return;
    }
    await app.requireUser(req, reply);
  };

  // GET /api/v1/guilds/:guildId/gate/form
  app.get(
    '/api/v1/guilds/:guildId/gate/form',
    { preHandler: [requireUser] },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb | null;
      if (!db) {
        return reply.code(500).send({ code: 'server_error', message: 'Database handle not configured' });
      }

      const guildId = (req.params as { guildId?: string })?.guildId ?? req.guildId;
      const settings = await getGateSettings(db, guildId);

      if (!settings || !settings.enabled) {
        return reply.code(404).send({
          code: 'not_found',
          message: 'Gate is not enabled for this guild',
        });
      }

      const applications = await listUserGateApplications(db, guildId, req.user.id);
      const latest = applications[0];

      return reply.send({
        open: settings.apply_open,
        consentText: settings.consent_text,
        consentVersion: settings.consent_version,
        questions: settings.questions ?? [],
        mine: latest ? { id: latest.id, status: latest.status } : null,
      });
    }
  );

  // POST /api/v1/guilds/:guildId/gate/applications
  app.post(
    '/api/v1/guilds/:guildId/gate/applications',
    { preHandler: [requireUser] },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const parsed = createApplicationSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'invalid',
          message: parsed.error.issues.map((issue) => issue.message).join('; '),
        });
      }

      const db = req.server.db as TicketsDb | null;
      const dataKey = req.server.config?.TICKETS_DATA_KEY;
      if (!db) {
        return reply.code(500).send({ code: 'server_error', message: 'Database handle not configured' });
      }
      if (!dataKey) {
        return reply.code(500).send({ code: 'misconfigured', message: 'Data key not configured' });
      }

      const guildId = (req.params as { guildId?: string })?.guildId ?? req.guildId;

      if (!takeRateLimit(`application:${req.user.id}`, 3, 60 * 60 * 1000)) {
        return reply.code(429).send({ code: 'rate_limited', message: 'Too many applications' });
      }

      try {
        const application = await createGateApplication(db, dataKey, {
          guildId,
          userId: req.user.id,
          answers: parsed.data.answers,
          consent: parsed.data.consent,
          consentVersion: parsed.data.consentVersion,
          under20: parsed.data.under20,
          guardian: parsed.data.guardian ?? null,
        });

        return reply.code(201).send({
          id: application.id,
          status: application.status,
        });
      } catch (err) {
        if (err instanceof GateError) {
          return sendGateError(reply, err);
        }
        throw err;
      }
    }
  );

  // GET /api/v1/guilds/:guildId/gate/applications/me
  app.get(
    '/api/v1/guilds/:guildId/gate/applications/me',
    { preHandler: [requireUser] },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb | null;
      if (!db) {
        return reply.code(500).send({ code: 'server_error', message: 'Database handle not configured' });
      }

      const guildId = (req.params as { guildId?: string })?.guildId ?? req.guildId;
      const applications = await listUserGateApplications(db, guildId, req.user.id);

      return reply.send(applications.map(toMyApplication));
    }
  );

  // DELETE /api/v1/guilds/:guildId/gate/applications/me/:id
  app.delete(
    '/api/v1/guilds/:guildId/gate/applications/me/:id',
    { preHandler: [requireUser] },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb | null;
      const dataKey = req.server.config?.TICKETS_DATA_KEY;
      if (!db) {
        return reply.code(500).send({ code: 'server_error', message: 'Database handle not configured' });
      }
      if (!dataKey) {
        return reply.code(500).send({ code: 'misconfigured', message: 'Data key not configured' });
      }

      const guildId = (req.params as { guildId?: string })?.guildId ?? req.guildId;
      const { id } = req.params as { id: string };

      try {
        await withdrawGateApplication(db, dataKey, guildId, id, req.user.id);
        return reply.code(204).send();
      } catch (err) {
        if (err instanceof GateError) {
          return sendGateError(reply, err);
        }
        throw err;
      }
    }
  );

  // POST /api/v1/guilds/:guildId/gate/applications/me/:id/consent
  app.post(
    '/api/v1/guilds/:guildId/gate/applications/me/:id/consent',
    { preHandler: [requireUser] },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const parsed = consentSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'invalid',
          message: parsed.error.issues.map((issue) => issue.message).join('; '),
        });
      }
      if (parsed.data.consent !== true) {
        return reply.code(400).send({ code: 'consent_required', message: 'Consent is required' });
      }

      const db = req.server.db as TicketsDb | null;
      if (!db) {
        return reply.code(500).send({ code: 'server_error', message: 'Database handle not configured' });
      }

      const guildId = (req.params as { guildId?: string })?.guildId ?? req.guildId;
      const { id } = req.params as { id: string };

      const applications = await listUserGateApplications(db, guildId, req.user.id);
      if (!applications.some((application) => application.id === id)) {
        return reply.code(404).send({
          code: 'not_found',
          message: `Gate application ${id} not found in guild ${guildId}`,
        });
      }

      try {
        const consent = await recordGateConsent(db, guildId, id, parsed.data.consentVersion);
        return reply.send({
          ok: true,
          id: consent.application_id,
          consentVersion: consent.consent_version,
        });
      } catch (err) {
        if (err instanceof GateError) {
          return sendGateError(reply, err);
        }
        throw err;
      }
    }
  );

  // POST /api/v1/guilds/:guildId/gate/link
  app.post(
    '/api/v1/guilds/:guildId/gate/link',
    { preHandler: [requireUser] },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const parsed = linkSchema.safeParse(req.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'invalid',
          message: parsed.error.issues.map((issue) => issue.message).join('; '),
        });
      }

      const db = req.server.db as TicketsDb | null;
      const dataKey = req.server.config?.TICKETS_DATA_KEY;
      if (!db) {
        return reply.code(500).send({ code: 'server_error', message: 'Database handle not configured' });
      }
      if (!dataKey) {
        return reply.code(500).send({ code: 'misconfigured', message: 'Data key not configured' });
      }

      const guildId = (req.params as { guildId?: string })?.guildId ?? req.guildId;

      if (!takeRateLimit(`link:${req.user.id}`, 5, 10 * 60 * 1000)) {
        return reply.code(429).send({ code: 'rate_limited', message: 'Too many link attempts' });
      }

      try {
        await linkGateCode(db, dataKey, guildId, req.user.id, parsed.data.code);
        return reply.send({ ok: true });
      } catch (err) {
        if (err instanceof GateError) {
          // Expired rows surface as code_not_found. Answer used codes the same
          // way so a caller cannot probe whether a code exists.
          if (err.code === 'code_not_found' || err.code === 'code_taken') {
            return reply.code(404).send({
              code: 'code_not_found',
              message: LINK_CODE_NOT_FOUND_MESSAGE,
            });
          }
          return sendGateError(reply, err);
        }
        throw err;
      }
    }
  );
}

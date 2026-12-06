import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  GateError,
  approveGateApplication,
  auditLog,
  getGateApplication,
  getGateSettings,
  listGateApplications,
  putGateSettings,
  rejectGateApplication,
  revokeGateApplication,
  type GateApplicationListItem,
  type GateErrorCode,
  type GateSettingsPatch,
  type TicketsDb,
} from '@nakara-tickets/db';

const GATE_STATUSES = ['pending', 'approved', 'rejected', 'revoked', 'withdrawn'] as const;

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
  consent_required: 400,
  guardian_required: 400,
  blocked: 403,
  closed: 409,
};

const gateQuestionSchema = z.object({
  id: z.string().min(1).max(100),
  label: z.string().min(1).max(500),
  kind: z.enum(['short', 'long', 'choice']),
  options: z.array(z.string().min(1).max(500)).max(50).optional(),
  required: z.boolean().optional(),
});

const settingsSchema = z.object({
  enabled: z.boolean().optional(),
  serverId: z.string().uuid().nullable().optional(),
  server_id: z.string().uuid().nullable().optional(),
  consentText: z.string().min(1).max(20000).optional(),
  consent_text: z.string().min(1).max(20000).optional(),
  consentVersion: z.number().int().optional(),
  consent_version: z.number().int().optional(),
  questions: z.array(gateQuestionSchema).max(10).nullable().optional(),
  applyOpen: z.boolean().optional(),
  apply_open: z.boolean().optional(),
});

const reviewSchema = z.object({
  note: z.string().max(500).nullable().optional(),
});

type GateApplicationDetail = Awaited<ReturnType<typeof getGateApplication>>;
type GateSettingsRow = NonNullable<Awaited<ReturnType<typeof getGateSettings>>>;

function toIso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function maskIdentifier(value: string): string {
  const prefix = 'license:';
  if (!value.startsWith(prefix)) return value;

  const hex = value.slice(prefix.length);
  if (hex.length <= 8) return value;

  return `${prefix}${hex.slice(0, 4)}…${hex.slice(-4)}`;
}

function toApiSummary(application: GateApplicationListItem) {
  const createdAt = toIso(application.created_at);
  const reviewedAt = toIso(application.reviewed_at);

  return {
    id: application.id,
    guildId: application.guild_id,
    guild_id: application.guild_id,
    userId: application.user_id,
    user_id: application.user_id,
    status: application.status,
    under20: application.under_20,
    under_20: application.under_20,
    consentVersion: application.consent_version,
    consent_version: application.consent_version,
    createdAt,
    created_at: createdAt,
    reviewedAt,
    reviewed_at: reviewedAt,
    reviewedBy: application.reviewed_by ?? null,
    reviewed_by: application.reviewed_by ?? null,
  };
}

function toApiApplication(application: GateApplicationDetail) {
  const consentAt = toIso(application.consent_at);
  const guardianConsentAt = toIso(application.guardian_consent_at);
  const updatedAt = toIso(application.updated_at);
  const approvedIdentifiers = (application.approved_identifiers ?? []).map(maskIdentifier);

  return {
    ...toApiSummary(application),
    consentAt,
    consent_at: consentAt,
    guardian: application.guardian ?? null,
    guardianConsentAt,
    guardian_consent_at: guardianConsentAt,
    answers: application.answers ?? {},
    reviewNote: application.review_note ?? null,
    review_note: application.review_note ?? null,
    approvedIdentifiers,
    approved_identifiers: approvedIdentifiers,
    linkCodeId: application.link_code_id ?? null,
    link_code_id: application.link_code_id ?? null,
    updatedAt,
    updated_at: updatedAt,
  };
}

function toApiSettings(settings: GateSettingsRow) {
  const updatedAt = toIso(settings.updated_at);

  return {
    enabled: settings.enabled,
    serverId: settings.server_id ?? null,
    server_id: settings.server_id ?? null,
    consentText: settings.consent_text,
    consent_text: settings.consent_text,
    consentVersion: settings.consent_version,
    consent_version: settings.consent_version,
    questions: settings.questions ?? [],
    applyOpen: settings.apply_open,
    apply_open: settings.apply_open,
    updatedAt,
    updated_at: updatedAt,
  };
}

function isGateError(err: unknown): err is GateError {
  return (
    err instanceof GateError ||
    (typeof err === 'object' &&
      err !== null &&
      (err as { name?: unknown }).name === 'GateError')
  );
}

function sendGateError(reply: FastifyReply, err: unknown): boolean {
  if (!isGateError(err)) return false;

  const status = GATE_ERROR_STATUS[err.code] ?? 400;
  reply.code(status).send({ code: err.code, message: err.message });
  return true;
}

async function writeAudit(
  db: TicketsDb,
  guildId: string,
  actorId: string,
  kind: string,
  target: string,
  detail: Record<string, unknown> | null
) {
  await db.insert(auditLog).values({
    guild_id: guildId,
    actor_id: actorId,
    kind,
    target,
    detail,
  });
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

  const dataKeyFor = (req: FastifyRequest): Buffer | null =>
    req.server.config?.TICKETS_DATA_KEY ?? null;

  // GET /api/v1/guilds/:guildId/gate/applications
  app.get(
    '/api/v1/guilds/:guildId/gate/applications',
    { preHandler: staffHooks },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb;
      const guildId = guildIdFor(req);
      const query = (req.query ?? {}) as Record<string, string | undefined>;
      const status = query.status;

      if (status !== undefined && !(GATE_STATUSES as readonly string[]).includes(status)) {
        return reply.code(400).send({ code: 'invalid', message: 'status is invalid' });
      }

      const limit = 50;

      try {
        const rows = await listGateApplications(db, guildId, {
          status: status as (typeof GATE_STATUSES)[number] | undefined,
          cursor: query.cursor,
          limit: limit + 1,
        });

        const page = rows.length > limit ? rows.slice(0, limit) : rows;
        const nextCursor =
          rows.length > limit ? toIso(page[page.length - 1].created_at) : null;

        return reply.send({ items: page.map(toApiSummary), nextCursor, next: nextCursor });
      } catch (err) {
        if (sendGateError(reply, err)) return;
        throw err;
      }
    }
  );

  // GET /api/v1/guilds/:guildId/gate/applications/:id
  app.get(
    '/api/v1/guilds/:guildId/gate/applications/:id',
    { preHandler: staffHooks },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb;
      const guildId = guildIdFor(req);
      const { id } = req.params as { id: string };
      const dataKey = dataKeyFor(req);

      if (!dataKey) {
        return reply
          .code(500)
          .send({ code: 'misconfigured', message: 'Data key not configured' });
      }

      try {
        const application = await getGateApplication(db, dataKey, guildId, id);
        await writeAudit(db, guildId, req.user.id, 'gate.view', id, {
          userId: application.user_id,
        });
        return reply.send(toApiApplication(application));
      } catch (err) {
        if (sendGateError(reply, err)) return;
        throw err;
      }
    }
  );

  async function runReview(
    req: FastifyRequest,
    reply: FastifyReply,
    action: 'approve' | 'reject' | 'revoke'
  ) {
    const db = req.server.db as TicketsDb;
    const guildId = guildIdFor(req);
    const { id } = req.params as { id: string };
    const dataKey = dataKeyFor(req);

    if (!dataKey) {
      return reply
        .code(500)
        .send({ code: 'misconfigured', message: 'Data key not configured' });
    }

    const parsed = reviewSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'invalid',
        message: parsed.error.issues.map((i) => i.message).join('; '),
      });
    }

    const note = parsed.data.note ?? null;

    try {
      if (action === 'approve') {
        await approveGateApplication(db, dataKey, guildId, id, req.user.id, { note });
      } else if (action === 'reject') {
        await rejectGateApplication(db, dataKey, guildId, id, req.user.id, { note });
      } else {
        await revokeGateApplication(db, dataKey, guildId, id, req.user.id, { note });
      }

      const application = await getGateApplication(db, dataKey, guildId, id);
      await writeAudit(db, guildId, req.user.id, `gate.${action}`, id, {
        userId: application.user_id,
      });

      return reply.send(toApiApplication(application));
    } catch (err) {
      if (sendGateError(reply, err)) return;
      throw err;
    }
  }

  // POST /api/v1/guilds/:guildId/gate/applications/:id/approve
  app.post(
    '/api/v1/guilds/:guildId/gate/applications/:id/approve',
    { preHandler: staffHooks },
    (req: FastifyRequest, reply: FastifyReply) => runReview(req, reply, 'approve')
  );

  // POST /api/v1/guilds/:guildId/gate/applications/:id/reject
  app.post(
    '/api/v1/guilds/:guildId/gate/applications/:id/reject',
    { preHandler: staffHooks },
    (req: FastifyRequest, reply: FastifyReply) => runReview(req, reply, 'reject')
  );

  // POST /api/v1/guilds/:guildId/gate/applications/:id/revoke
  app.post(
    '/api/v1/guilds/:guildId/gate/applications/:id/revoke',
    { preHandler: staffHooks },
    (req: FastifyRequest, reply: FastifyReply) => runReview(req, reply, 'revoke')
  );

  // GET /api/v1/guilds/:guildId/gate/settings
  app.get(
    '/api/v1/guilds/:guildId/gate/settings',
    { preHandler: staffHooks },
    async (req: FastifyRequest, reply: FastifyReply) => {
      const db = req.server.db as TicketsDb;
      const guildId = guildIdFor(req);
      const settings = await getGateSettings(db, guildId);

      if (!settings) {
        return reply.type('application/json').send('null');
      }

      return reply.send(toApiSettings(settings));
    }
  );

  // PUT /api/v1/guilds/:guildId/gate/settings
  app.put(
    '/api/v1/guilds/:guildId/gate/settings',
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
      const patch: GateSettingsPatch = {};

      if (data.enabled !== undefined) patch.enabled = data.enabled;

      const serverId = data.serverId !== undefined ? data.serverId : data.server_id;
      if (serverId !== undefined) patch.serverId = serverId;

      const consentText =
        data.consentText !== undefined ? data.consentText : data.consent_text;
      if (consentText !== undefined) patch.consentText = consentText;

      const consentVersion =
        data.consentVersion !== undefined ? data.consentVersion : data.consent_version;
      if (consentVersion !== undefined) patch.consentVersion = consentVersion;

      if (data.questions !== undefined) patch.questions = data.questions;

      const applyOpen = data.applyOpen !== undefined ? data.applyOpen : data.apply_open;
      if (applyOpen !== undefined) patch.applyOpen = applyOpen;

      try {
        const updated = await putGateSettings(db, guildId, patch);
        return reply.send(toApiSettings(updated));
      } catch (err) {
        if (sendGateError(reply, err)) return;
        throw err;
      }
    }
  );
}

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
export type BridgeEventHandler = (gameServerId: string, events: any[]) => Promise<void> | void;

const handlers = new Map<string, BridgeEventHandler>();
const rateLimits = new Map<string, { count: number; resetAt: number }>();
const MAX_EVENTS = 200;
const MAX_BODY_BYTES = 64 * 1024;
const RATE_LIMIT = 60;
const RATE_WINDOW_MS = 60_000;

export function registerBridgeEventKind(kind: string, handler: BridgeEventHandler): void {
  handlers.set(kind, handler);
}

function checkRateLimit(serverId: string): boolean {
  const now = Date.now();
  // Prune expired entries
  for (const [key, entry] of rateLimits.entries()) {
    if (now > entry.resetAt) rateLimits.delete(key);
  }
  const entry = rateLimits.get(serverId);
  if (!entry || now > entry.resetAt) {
    rateLimits.set(serverId, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_LIMIT) return false;
  entry.count++;
  return true;
}

export default async function (app: FastifyInstance) {
  const requireBridgeAuth = async (req: FastifyRequest, reply: FastifyReply) => {
    if (app.requireBridge) return app.requireBridge(req, reply);
    reply.code(401).send({ code: 'unauthorized', message: 'unauthorized' });
  };

  // POST /bridge/v1/events
  app.post('/bridge/v1/events', { preHandler: [requireBridgeAuth] }, async (req: FastifyRequest, reply: FastifyReply) => {
    if (req.rawBody && req.rawBody.length > MAX_BODY_BYTES) {
      return reply.code(400).send({ error: 'body_too_large' });
    }

    const body = (req.body ?? {}) as any;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return reply.code(400).send({ error: 'invalid' });
    }

    const { kind, events } = body;
    if (typeof kind !== 'string' || kind.length === 0 || kind.length > 64 || !Array.isArray(events)) {
      return reply.code(400).send({ error: 'invalid' });
    }
    if (events.length > MAX_EVENTS) {
      return reply.code(400).send({ error: 'too_many_events' });
    }
    if (!events.every((event: any) => event && typeof event === 'object' && !Array.isArray(event))) {
      return reply.code(400).send({ error: 'invalid' });
    }

    const server = req.gameServer!;
    if (!checkRateLimit(server.id)) {
      return reply.code(429).send({ error: 'rate_limited' });
    }

    const handler = handlers.get(kind);
    if (!handler) {
      return reply.code(400).send({ error: 'unknown_kind' });
    }

    try {
      await handler(server.id, events);
    } catch (err: any) {
      if (err?.statusCode === 400) {
        return reply.code(400).send({ error: err.code ?? 'invalid', field: err.field });
      }
      app.log?.warn?.(err, 'bridge event handler failed');
      return reply.code(500).send({ error: 'handler_failed' });
    }

    return reply.code(200).send({ ok: true });
  });
}

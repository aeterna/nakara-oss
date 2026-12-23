import { and, eq, gt, isNotNull, lte } from 'drizzle-orm';
import { openBytes } from '@nakara-tickets/core';
import { gameServers, guardAlerts, pulseEvents, writeAudit } from '@nakara-tickets/db';
import type { Job, JobContext } from '../worker.js';

const WEBHOOK_RE =
  /^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\/[0-9]{17,20}\/[A-Za-z0-9_-]{30,100}$/;
const MAX_CONTENT_LEN = 1900;

interface CountEntry {
  serverName: string;
  check: string;
  n: number;
}

function formatDigest(entries: CountEntry[]): string {
  const sorted = [...entries].sort(
    (a, b) => a.serverName.localeCompare(b.serverName) || a.check.localeCompare(b.check)
  );
  const content = sorted.map((e) => `${e.serverName} · ${e.check} · ${e.n}`).join('\n');
  if (content.length <= MAX_CONTENT_LEN) return content;
  return `${content.slice(0, MAX_CONTENT_LEN - 1)}…`;
}

export const guardAlertsJob: Job = {
  name: 'guard-alerts',
  intervalMs: 60 * 1000,
  async run(ctx: JobContext): Promise<void> {
    const now = new Date();
    const nowMs = now.getTime();
    const fetchImpl: typeof fetch = (ctx as { fetch?: typeof fetch }).fetch ?? fetch;

    const rows = await ctx.db
      .select()
      .from(guardAlerts)
      .where(and(eq(guardAlerts.enabled, true), isNotNull(guardAlerts.webhook_enc)));

    for (const row of rows) {
      if (!row.webhook_enc || row.checks.length === 0) continue;

      const intervalMs = row.interval_minutes * 60_000;
      if (row.last_sent_at) {
        const lastSentMs = new Date(row.last_sent_at).getTime();
        if (nowMs - lastSentMs < intervalMs) continue;
      }

      let webhookUrl: string;
      try {
        webhookUrl = openBytes(
          ctx.config.TICKETS_DATA_KEY,
          Buffer.from(row.webhook_enc, 'base64')
        ).toString('utf8');
      } catch {
        ctx.log.warn(`Guard alert webhook could not be decrypted for guild ${row.guild_id}`);
        continue;
      }

      if (!WEBHOOK_RE.test(webhookUrl)) {
        ctx.log.warn(`Guard alert webhook failed URL validation for guild ${row.guild_id}`);
        continue;
      }

      const since = row.last_sent_at
        ? new Date(row.last_sent_at)
        : new Date(nowMs - intervalMs);

      const events = await ctx.db
        .select({
          serverId: pulseEvents.server_id,
          serverName: gameServers.name,
          data: pulseEvents.data,
        })
        .from(pulseEvents)
        .innerJoin(gameServers, eq(pulseEvents.server_id, gameServers.id))
        .where(
          and(
            eq(pulseEvents.guild_id, row.guild_id),
            eq(pulseEvents.type, 'guard_count'),
            gt(pulseEvents.received_at, since),
            lte(pulseEvents.received_at, now)
          )
        );

      const selected = new Set(row.checks);
      const sums = new Map<string, CountEntry>();
      for (const ev of events) {
        const d = ev.data as { check?: unknown; n?: unknown } | null;
        if (!d || typeof d.check !== 'string' || !selected.has(d.check)) continue;
        if (typeof d.n !== 'number' || !Number.isFinite(d.n) || d.n <= 0) continue;
        const key = `${ev.serverId}\0${d.check}`;
        const existing = sums.get(key);
        if (existing) existing.n += d.n;
        else sums.set(key, { serverName: ev.serverName, check: d.check, n: d.n });
      }

      if (sums.size > 0) {
        const content = formatDigest(Array.from(sums.values()));
        let res: Response;
        try {
          res = await fetchImpl(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
            signal: AbortSignal.timeout(10_000),
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message.replaceAll(webhookUrl, '[REDACTED]') : 'network error';
          ctx.log.warn(`Guard alert webhook request failed for guild ${row.guild_id}: ${msg}`);
          continue;
        }

        if (res.status === 401 || res.status === 404) {
          await ctx.db
            .update(guardAlerts)
            .set({ enabled: false, updated_at: now })
            .where(eq(guardAlerts.guild_id, row.guild_id));
          await writeAudit(ctx.db, {
            guildId: row.guild_id,
            actorId: 'system',
            kind: 'guard.alerts.disabled',
            target: null,
            detail: { status: res.status },
          });
          continue;
        }

        if (res.status === 429) {
          ctx.log.warn(`Guard alert webhook rate limited (429) for guild ${row.guild_id}; skipping run`);
          continue;
        }

        if (!res.ok) {
          ctx.log.warn(`Guard alert webhook returned ${res.status} for guild ${row.guild_id}`);
          continue;
        }
      }

      await ctx.db
        .update(guardAlerts)
        .set({ last_sent_at: now, updated_at: now })
        .where(eq(guardAlerts.guild_id, row.guild_id));
    }
  },
};

export default guardAlertsJob;

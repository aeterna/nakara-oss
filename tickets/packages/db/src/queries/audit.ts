import type { TicketsDb } from '../index.js';
import { auditLog } from '../schema.js';

type AuditTransaction = Parameters<Parameters<TicketsDb['transaction']>[0]>[0];

export interface AuditEntry {
  guildId: string;
  actorId: string;
  kind: string;
  target?: string | null;
  detail?: Record<string, unknown> | null;
}

export async function writeAudit(
  db: TicketsDb | AuditTransaction,
  entry: AuditEntry,
): Promise<void> {
  await (db as TicketsDb).insert(auditLog).values({
    guild_id: entry.guildId,
    actor_id: entry.actorId,
    kind: entry.kind,
    target: entry.target ?? null,
    detail: entry.detail ?? null,
  });
}

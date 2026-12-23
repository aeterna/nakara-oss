import { and, eq, gte, lt } from 'drizzle-orm';
import type { TicketsDb } from '../index.js';
import { slaSettings, tickets } from '../schema.js';
import { inGuild } from '../index.js';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const MIN_FIRST_RESPONSE_MINUTES = 1;
const MAX_FIRST_RESPONSE_MINUTES = 10_080;
const MIN_RESOLVE_HOURS = 1;
const MAX_RESOLVE_HOURS = 2_160;

export interface SlaSettingsPatch {
  firstResponseMinutes?: number | null;
  resolveHours?: number | null;
}

export type SlaSettingsRow = typeof slaSettings.$inferSelect;

export interface SlaReportOptions {
  from: Date;
  to: Date;
  now?: Date;
  categoryId?: string;
}

export interface SlaMetricReport {
  target: number | null;
  measured: number;
  met: number;
  breached: number;
  open_breaching: number;
}

export interface SlaReport {
  firstResponse: SlaMetricReport;
  resolve: SlaMetricReport;
  tickets: number;
}

function validateTarget(
  value: number | null | undefined,
  field: string,
  min: number,
  max: number,
): void {
  if (value === undefined || value === null) return;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${field} must be an integer between ${min} and ${max}`);
  }
}

export async function getSlaSettings(
  db: TicketsDb,
  guildId: string,
): Promise<SlaSettingsRow | null> {
  const rows = await db
    .select()
    .from(slaSettings)
    .where(inGuild(slaSettings, guildId))
    .limit(1);

  return rows[0] ?? null;
}

export async function putSlaSettings(
  db: TicketsDb,
  guildId: string,
  patch: SlaSettingsPatch = {},
): Promise<SlaSettingsRow> {
  validateTarget(
    patch.firstResponseMinutes,
    'firstResponseMinutes',
    MIN_FIRST_RESPONSE_MINUTES,
    MAX_FIRST_RESPONSE_MINUTES,
  );
  validateTarget(
    patch.resolveHours,
    'resolveHours',
    MIN_RESOLVE_HOURS,
    MAX_RESOLVE_HOURS,
  );

  const now = new Date();

  const [inserted] = await db
    .insert(slaSettings)
    .values({
      guild_id: guildId,
      first_response_minutes: patch.firstResponseMinutes ?? null,
      resolve_hours: patch.resolveHours ?? null,
      updated_at: now,
    })
    .onConflictDoNothing({ target: slaSettings.guild_id })
    .returning();

  if (inserted) return inserted;

  const updateData: Partial<typeof slaSettings.$inferInsert> = {
    updated_at: now,
  };
  if (patch.firstResponseMinutes !== undefined) {
    updateData.first_response_minutes = patch.firstResponseMinutes;
  }
  if (patch.resolveHours !== undefined) {
    updateData.resolve_hours = patch.resolveHours;
  }

  const [updated] = await db
    .update(slaSettings)
    .set(updateData)
    .where(eq(slaSettings.guild_id, guildId))
    .returning();

  if (updated) return updated;

  const existing = await getSlaSettings(db, guildId);
  if (!existing) {
    throw new Error(`SLA settings for guild ${guildId} could not be stored`);
  }
  return existing;
}

function emptyMetric(target: number | null): SlaMetricReport {
  return {
    target,
    measured: 0,
    met: 0,
    breached: 0,
    open_breaching: 0,
  };
}

export async function slaReport(
  db: TicketsDb,
  guildId: string,
  opts: SlaReportOptions,
): Promise<SlaReport> {
  const now = opts.now ?? new Date();
  const settings = await getSlaSettings(db, guildId);

  const conditions = [
    inGuild(tickets, guildId),
    gte(tickets.created_at, opts.from),
    lt(tickets.created_at, opts.to),
  ];
  if (opts.categoryId !== undefined) {
    conditions.push(eq(tickets.category_id, opts.categoryId));
  }

  const rows = await db
    .select({
      status: tickets.status,
      created_at: tickets.created_at,
      first_response_at: tickets.first_response_at,
      closed_at: tickets.closed_at,
    })
    .from(tickets)
    .where(and(...conditions));

  const firstResponse = emptyMetric(settings?.first_response_minutes ?? null);
  const resolve = emptyMetric(settings?.resolve_hours ?? null);

  const firstResponseTargetMs =
    firstResponse.target === null ? null : firstResponse.target * MINUTE_MS;
  const resolveTargetMs =
    resolve.target === null ? null : resolve.target * HOUR_MS;

  for (const row of rows) {
    const createdAt = row.created_at.getTime();
    const stillOpen = row.status !== 'closed';

    if (row.first_response_at) {
      firstResponse.measured += 1;
    }
    if (firstResponseTargetMs !== null) {
      if (row.first_response_at) {
        if (row.first_response_at.getTime() - createdAt <= firstResponseTargetMs) {
          firstResponse.met += 1;
        } else {
          firstResponse.breached += 1;
        }
      } else if (now.getTime() - createdAt > firstResponseTargetMs) {
        if (stillOpen) {
          firstResponse.open_breaching += 1;
        } else {
          firstResponse.breached += 1;
        }
      }
    }

    if (row.closed_at) {
      resolve.measured += 1;
    }
    // Resolve time is closed_at - created_at using the ticket's current closed_at.
    // A reopened ticket's time spent closed before the reopen is not subtracted in 0.1.
    if (resolveTargetMs !== null) {
      if (row.closed_at) {
        if (row.closed_at.getTime() - createdAt <= resolveTargetMs) {
          resolve.met += 1;
        } else {
          resolve.breached += 1;
        }
      } else if (now.getTime() - createdAt > resolveTargetMs) {
        if (stillOpen) {
          resolve.open_breaching += 1;
        } else {
          resolve.breached += 1;
        }
      }
    }
  }

  return {
    firstResponse,
    resolve,
    tickets: rows.length,
  };
}

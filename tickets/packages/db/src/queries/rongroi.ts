import { and, eq, like, sql } from 'drizzle-orm';
import type { TicketsDb } from '../index.js';
import { inGuild } from '../index.js';
import { guildSettings, rongroiCases } from '../schema.js';

const CASE_ID_RE = /^[0-9a-f]{32}$/;
const OPENED_BY_RE = /^(staff:[0-9]+|resource:[A-Za-z0-9_.-]{1,64})$/;
const OPENED_KEYS = new Set(['caseId', 'type', 'openedBy', 'at', 'expiresAt', 'retentionDays', 'reason']);
const SUBMITTED_KEYS = new Set(['caseId', 'type', 'at', 'found', 'notFound', 'unmeasured', 'declined', 'retentionDays']);

export interface RongroiOpenedEvent {
  type: 'opened';
  caseId: string;
  openedBy: string;
  at: number;
  expiresAt: number;
  retentionDays: number;
  reason?: string;
}

export interface RongroiSubmittedEvent {
  type: 'submitted';
  caseId: string;
  at: number;
  found: number;
  notFound: number;
  unmeasured: number;
  declined: boolean;
  retentionDays: number;
}

export type RongroiEventInput = RongroiOpenedEvent | RongroiSubmittedEvent;
export type RongroiCaseRow = typeof rongroiCases.$inferSelect;
export type RongroiValidationResult = { ok: true } | { ok: false; field: string };

const MAX_DATE_MS = 253402300799999;
const isNonNegInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
const isValidTimestampMs = (v: unknown): v is number => isNonNegInt(v) && v <= MAX_DATE_MS;

export function validateRongroiEvents(events: unknown): RongroiValidationResult {
  if (!Array.isArray(events)) return { ok: false, field: 'events' };

  for (const raw of events) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, field: 'event' };
    const ev = raw as Record<string, unknown>;
    if (ev.type !== 'opened' && ev.type !== 'submitted') return { ok: false, field: 'type' };

    const allowed = ev.type === 'opened' ? OPENED_KEYS : SUBMITTED_KEYS;
    for (const k of Object.keys(ev)) {
      if (!allowed.has(k)) return { ok: false, field: k };
    }
    if (typeof ev.caseId !== 'string' || !CASE_ID_RE.test(ev.caseId)) return { ok: false, field: 'caseId' };
    if (!isValidTimestampMs(ev.at)) return { ok: false, field: 'at' };
    if (typeof ev.retentionDays !== 'number' || !Number.isInteger(ev.retentionDays) || ev.retentionDays < 1 || ev.retentionDays > 365) {
      return { ok: false, field: 'retentionDays' };
    }

    if (ev.type === 'opened') {
      if (typeof ev.openedBy !== 'string' || !OPENED_BY_RE.test(ev.openedBy)) return { ok: false, field: 'openedBy' };
      if (!isValidTimestampMs(ev.expiresAt)) return { ok: false, field: 'expiresAt' };
      if (ev.reason !== undefined && (typeof ev.reason !== 'string' || ev.reason.length > 200)) {
        return { ok: false, field: 'reason' };
      }
    } else {
      for (const f of ['found', 'notFound', 'unmeasured'] as const) {
        if (!isNonNegInt(ev[f])) return { ok: false, field: f };
      }
      if (typeof ev.declined !== 'boolean') return { ok: false, field: 'declined' };
    }
  }
  return { ok: true };
}

export async function storeRongroiEvents(
  db: TicketsDb,
  guildId: string,
  gameServerId: string,
  events: RongroiEventInput[],
  now: Date = new Date(),
): Promise<{ stored: number }> {
  if (events.length === 0) return { stored: 0 };

  const [settings] = await db
    .select({ rongroi_channel_id: guildSettings.rongroi_channel_id })
    .from(guildSettings)
    .where(inGuild(guildSettings, guildId))
    .limit(1);
  if (!settings?.rongroi_channel_id) return { stored: 0 };

  const nowMs = now.getTime();
  for (const ev of events) {
    const eventAt = new Date(ev.at);
    const lastEventAt = new Date(Math.min(ev.at, nowMs));
    const fields =
      ev.type === 'opened'
        ? {
            opened_by: ev.openedBy,
            reason: ev.reason ?? null,
            opened_at: eventAt,
            expires_at: new Date(ev.expiresAt),
          }
        : {
            submitted_at: eventAt,
            found: ev.found,
            not_found: ev.notFound,
            unmeasured: ev.unmeasured,
            declined: ev.declined,
          };

    await db
      .insert(rongroiCases)
      .values({
        guild_id: guildId,
        game_server_id: gameServerId,
        case_id: ev.caseId,
        short_code: ev.caseId.slice(0, 8),
        retention_days: ev.retentionDays,
        last_event_at: lastEventAt,
        notice_state: 'pending',
        ...fields,
      })
      .onConflictDoUpdate({
        target: [rongroiCases.game_server_id, rongroiCases.case_id],
        set: {
          ...fields,
          retention_days: ev.retentionDays,
          last_event_at: sql`greatest(${rongroiCases.last_event_at}, ${lastEventAt})`,
          notice_state: 'pending',
          notice_failures: 0,
          notice_claimed_at: null,
          notice_next_attempt_at: null,
        },
      });
  }
  return { stored: events.length };
}

export async function findRongroiCasesByPrefix(db: TicketsDb, guildId: string, codePrefix: string): Promise<RongroiCaseRow[]> {
  return await db.select().from(rongroiCases).where(and(eq(rongroiCases.guild_id, guildId), like(rongroiCases.case_id, `${codePrefix}%`))).limit(2);
}

export async function purgeExpiredRongroiCases(db: TicketsDb, now: Date = new Date()): Promise<number> {
  const deleted = await db
    .delete(rongroiCases)
    .where(
      sql`${rongroiCases.last_event_at} < (${now}::timestamptz - ((least(${rongroiCases.retention_days}, 30) + case when ${rongroiCases.notice_state} in ('pending', 'posting') then 1 else 0 end) * interval '1 day'))`,
    )
    .returning({ case_id: rongroiCases.case_id });
  return deleted.length;
}

export function formatRongroiCaseNotice(
  row: Pick<RongroiCaseRow, 'short_code' | 'opened_by' | 'opened_at' | 'reason' | 'submitted_at' | 'found' | 'not_found' | 'unmeasured' | 'declined'>,
  locale: string | null | undefined,
): string {
  const isTh = locale === 'th';
  const openTime = row.opened_at ? row.opened_at.toISOString() : '-';
  const lines = isTh
    ? [`เคส Rongroi \`${row.short_code}\``, `เปิดโดย: ${row.opened_by ?? '-'}`, `เวลาเปิด: ${openTime}`]
    : [`Rongroi case \`${row.short_code}\``, `Opened by: ${row.opened_by ?? '-'}`, `Opened at: ${openTime}`];
  if (row.reason) {
    const cleanReason = row.reason.replace(/`/g, '').replace(/\s+/g, ' ').trim();
    if (cleanReason) {
      lines.push(isTh ? `เหตุผล: ${cleanReason}` : `Reason: ${cleanReason}`);
    }
  }
  if (row.submitted_at !== null) {
    lines.push(
      isTh
        ? `หลักฐาน — พบ: ${row.found ?? 0} · ไม่พบ: ${row.not_found ?? 0} · วัดไม่ได้: ${row.unmeasured ?? 0} · ปฏิเสธ: ${row.declined ? 'ใช่' : 'ไม่'}`
        : `Evidence — Found: ${row.found ?? 0} · Not found: ${row.not_found ?? 0} · Unmeasured: ${row.unmeasured ?? 0} · Declined: ${row.declined ? 'yes' : 'no'}`,
    );
  }
  lines.push(isTh ? 'ดูรายละเอียดเต็มในเกมด้วย /rongroi' : 'Open the full case in game with /rongroi');
  return lines.join('\n');
}

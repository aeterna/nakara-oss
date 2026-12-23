import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { TicketsDb } from '../index.js';
import {
  gameServers,
  guilds,
  pulseEvents,
  pulsePlayers,
  pulseSettings,
} from '../schema.js';
import { inGuild } from '../index.js';

const DAY_SECONDS = 24 * 60 * 60;
const DAY_MS = DAY_SECONDS * 1000;
const MAX_DATA_BYTES = 1024;
const PLAYER_HASH_RE = /^[0-9a-f]{64}$/;
const PULSE_EVENT_TYPES = [
  'join',
  'leave',
  'firsthour_step',
  'firsthour_done',
  'gate_approved',
  'guard_count',
] as const;

export type PulseEventType = (typeof PULSE_EVENT_TYPES)[number];

export interface PulseEventInput {
  type: string;
  player?: string | null;
  at: number;
  data?: Record<string, unknown> | null;
}

export type PulseValidationResult =
  | { ok: true }
  | { ok: false; field: string };

export interface PulseSettingsPatch {
  enabled?: boolean;
  retention_days?: number;
  retentionDays?: number;
  tz_offset_minutes?: number;
  tzOffsetMinutes?: number;
  min_cohort?: number;
  minCohort?: number;
}

export type PulseSettingsRow = typeof pulseSettings.$inferSelect;

export interface PulseRetentionRow {
  day: string;
  cohort: number;
  d1: number | null;
  d7: number | null;
  players: number;
  medianSession: number | null;
  firsthourDone: number | null;
}

export interface PulseRetentionResult {
  tz: number;
  rows: PulseRetentionRow[];
}

function toDate(now: Date | number): Date {
  if (now instanceof Date) return now;
  return new Date(now > 1e11 ? now : now * 1000);
}

function nowUnixSeconds(now: Date | number): number {
  return Math.floor(toDate(now).getTime() / 1000);
}

export function validatePulseEvents(
  events: unknown,
  now: Date | number = new Date(),
): PulseValidationResult {
  if (!Array.isArray(events)) {
    return { ok: false, field: 'events' };
  }

  const nowSeconds = nowUnixSeconds(now);
  const minAt = nowSeconds - 7 * DAY_SECONDS;
  const maxAt = nowSeconds + 5 * 60;

  for (const raw of events) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, field: 'event' };
    }

    const event = raw as Record<string, unknown>;

    if (
      typeof event.type !== 'string' ||
      !(PULSE_EVENT_TYPES as readonly string[]).includes(event.type)
    ) {
      return { ok: false, field: 'type' };
    }
    const type = event.type as PulseEventType;

    if (
      typeof event.at !== 'number' ||
      !Number.isInteger(event.at) ||
      event.at < minAt ||
      event.at > maxAt
    ) {
      return { ok: false, field: 'at' };
    }

    if (type === 'guard_count') {
      if (event.player !== undefined) {
        return { ok: false, field: 'player' };
      }
    } else if (
      typeof event.player !== 'string' ||
      !PLAYER_HASH_RE.test(event.player)
    ) {
      return { ok: false, field: 'player' };
    }

    if (event.data !== undefined) {
      if (
        event.data === null ||
        typeof event.data !== 'object' ||
        Array.isArray(event.data)
      ) {
        return { ok: false, field: 'data' };
      }

      let json: string;
      try {
        json = JSON.stringify(event.data);
      } catch {
        return { ok: false, field: 'data' };
      }
      if (Buffer.byteLength(json, 'utf8') > MAX_DATA_BYTES) {
        return { ok: false, field: 'data' };
      }
    }
  }

  return { ok: true };
}

export async function getPulseSettings(
  db: TicketsDb,
  guildId: string,
): Promise<PulseSettingsRow | null> {
  const rows = await db
    .select()
    .from(pulseSettings)
    .where(inGuild(pulseSettings, guildId))
    .limit(1);

  return rows[0] ?? null;
}

export async function putPulseSettings(
  db: TicketsDb,
  guildId: string,
  patch: PulseSettingsPatch = {},
): Promise<PulseSettingsRow> {
  const retentionDays = patch.retention_days ?? patch.retentionDays;
  if (
    retentionDays !== undefined &&
    (!Number.isInteger(retentionDays) ||
      retentionDays < 7 ||
      retentionDays > 365)
  ) {
    throw new RangeError('retention_days must be an integer between 7 and 365');
  }

  const tzOffsetMinutes = patch.tz_offset_minutes ?? patch.tzOffsetMinutes;
  const minCohort = patch.min_cohort ?? patch.minCohort;
  const now = new Date();

  const [inserted] = await db
    .insert(pulseSettings)
    .values({
      guild_id: guildId,
      enabled: patch.enabled ?? false,
      retention_days: retentionDays ?? 90,
      tz_offset_minutes: tzOffsetMinutes ?? 420,
      min_cohort: minCohort ?? 5,
      updated_at: now,
    })
    .onConflictDoNothing()
    .returning();

  if (inserted) return inserted;

  const updateData: Partial<typeof pulseSettings.$inferInsert> = {
    updated_at: now,
  };
  if (patch.enabled !== undefined) updateData.enabled = patch.enabled;
  if (retentionDays !== undefined) updateData.retention_days = retentionDays;
  if (tzOffsetMinutes !== undefined) {
    updateData.tz_offset_minutes = tzOffsetMinutes;
  }
  if (minCohort !== undefined) updateData.min_cohort = minCohort;

  const [updated] = await db
    .update(pulseSettings)
    .set(updateData)
    .where(eq(pulseSettings.guild_id, guildId))
    .returning();

  if (updated) return updated;

  const existing = await getPulseSettings(db, guildId);
  if (!existing) {
    throw new Error(`Pulse settings for guild ${guildId} could not be stored`);
  }
  return existing;
}

export interface StorePulseEventsResult {
  stored: number;
}

export async function storePulseEvents(
  db: TicketsDb,
  guildId: string,
  serverId: string,
  events: PulseEventInput[],
  now: Date | number = new Date(),
): Promise<StorePulseEventsResult> {
  if (events.length === 0) {
    return { stored: 0 };
  }

  const receivedAt = toDate(now);

  const [settings] = await db
    .select({ enabled: pulseSettings.enabled })
    .from(pulseSettings)
    .where(
      and(
        inGuild(pulseSettings, guildId),
        eq(pulseSettings.enabled, true),
      ),
    )
    .limit(1);

  if (!settings) {
    return { stored: 0 };
  }

  const rows = events.map((event) => ({
    guild_id: guildId,
    server_id: serverId,
    type: event.type,
    player_hash: event.type === 'guard_count' ? null : event.player ?? null,
    at: new Date(event.at * 1000),
    data: event.data ?? null,
    received_at: receivedAt,
  }));

  return await db.transaction(async (tx) => {
    await tx.insert(pulseEvents).values(rows);

    for (const event of events) {
      if (event.type !== 'join') continue;
      if (typeof event.player !== 'string') continue;

      const at = new Date(event.at * 1000);
      await tx
        .insert(pulsePlayers)
        .values({
          server_id: serverId,
          player_hash: event.player,
          first_seen_at: at,
          last_seen_at: at,
        })
        .onConflictDoUpdate({
          target: [pulsePlayers.server_id, pulsePlayers.player_hash],
          set: {
            first_seen_at: sql`least(${pulsePlayers.first_seen_at}, excluded.first_seen_at)`,
            last_seen_at: sql`greatest(${pulsePlayers.last_seen_at}, excluded.last_seen_at)`,
          },
        });
    }

    return { stored: rows.length };
  });
}

function dayKey(ms: number, offsetMinutes: number): string {
  return new Date(ms + offsetMinutes * 60_000).toISOString().slice(0, 10);
}

function dayStartMs(key: string, offsetMinutes: number): number {
  return Date.parse(`${key}T00:00:00.000Z`) - offsetMinutes * 60_000;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle];
  return (sorted[middle - 1] + sorted[middle]) / 2;
}

export async function pulseRetention(
  db: TicketsDb,
  guildId: string,
  serverId: string,
  days: number = 30,
  now: Date | number = new Date(),
): Promise<PulseRetentionResult> {
  const [settings] = await db
    .select()
    .from(pulseSettings)
    .where(inGuild(pulseSettings, guildId))
    .limit(1);

  const offset = settings?.tz_offset_minutes ?? 420;
  const minCohort = settings?.min_cohort ?? 5;
  const dayCount = Math.max(1, Math.floor(days));
  const nowMs = toDate(now).getTime();
  const todayKey = dayKey(nowMs, offset);
  const todayStart = dayStartMs(todayKey, offset);

  const keys: string[] = [];
  for (let i = dayCount - 1; i >= 0; i -= 1) {
    keys.push(dayKey(todayStart - i * DAY_MS, offset));
  }

  const windowStart = new Date(dayStartMs(keys[0], offset));
  const windowEnd = new Date(todayStart + DAY_MS);

  const playerRows = await db
    .select({
      player_hash: pulsePlayers.player_hash,
      first_seen_at: pulsePlayers.first_seen_at,
    })
    .from(pulsePlayers)
    .where(
      and(
        eq(pulsePlayers.server_id, serverId),
        gte(pulsePlayers.first_seen_at, windowStart),
        lt(pulsePlayers.first_seen_at, windowEnd),
      ),
    );

  const eventRows = await db
    .select({
      type: pulseEvents.type,
      player_hash: pulseEvents.player_hash,
      at: pulseEvents.at,
      data: pulseEvents.data,
    })
    .from(pulseEvents)
    .where(
      and(
        inGuild(pulseEvents, guildId),
        eq(pulseEvents.server_id, serverId),
        inArray(pulseEvents.type, ['join', 'leave', 'firsthour_done']),
        gte(pulseEvents.at, windowStart),
        lt(pulseEvents.at, windowEnd),
      ),
    );

  const cohorts = new Map<string, Set<string>>();
  const firstSeenByHash = new Map<string, number>();
  for (const row of playerRows) {
    const key = dayKey(row.first_seen_at.getTime(), offset);
    let cohort = cohorts.get(key);
    if (!cohort) {
      cohort = new Set<string>();
      cohorts.set(key, cohort);
    }
    cohort.add(row.player_hash);
    firstSeenByHash.set(row.player_hash, row.first_seen_at.getTime());
  }

  const joins = new Map<string, Set<string>>();
  const sessions = new Map<string, number[]>();
  const firsthour = new Map<string, number[]>();

  for (const row of eventRows) {
    if (typeof row.player_hash !== 'string') continue;
    const key = dayKey(row.at.getTime(), offset);

    if (row.type === 'join') {
      let joinSet = joins.get(key);
      if (!joinSet) {
        joinSet = new Set<string>();
        joins.set(key, joinSet);
      }
      joinSet.add(row.player_hash);
    } else if (row.type === 'leave') {
      const data = row.data as Record<string, unknown> | null;
      if (!data || typeof data !== 'object') continue;
      const seconds = data.seconds;
      if (typeof seconds !== 'number' || !Number.isFinite(seconds)) continue;
      const minSessionSeconds = data.minSessionSeconds;
      if (
        typeof minSessionSeconds === 'number' &&
        Number.isFinite(minSessionSeconds) &&
        seconds < minSessionSeconds
      ) {
        continue;
      }
      let list = sessions.get(key);
      if (!list) {
        list = [];
        sessions.set(key, list);
      }
      list.push(seconds);
    } else if (row.type === 'firsthour_done') {
      let list = firsthour.get(row.player_hash);
      if (!list) {
        list = [];
        firsthour.set(row.player_hash, list);
      }
      list.push(row.at.getTime());
    }
  }

  const hasFirsthourEvents = firsthour.size > 0;
  const rows: PulseRetentionRow[] = [];

  for (const key of keys) {
    const cohort = cohorts.get(key) ?? new Set<string>();
    const start = dayStartMs(key, offset);
    const nextKey = dayKey(start + DAY_MS, offset);
    const d7Key = dayKey(start + 7 * DAY_MS, offset);

    let d1: number | null = null;
    if (cohort.size >= minCohort && nowMs >= start + 2 * DAY_MS) {
      const nextJoins = joins.get(nextKey);
      let returned = 0;
      if (nextJoins) {
        for (const hash of cohort) {
          if (nextJoins.has(hash)) returned += 1;
        }
      }
      d1 = returned / cohort.size;
    }

    let d7: number | null = null;
    if (cohort.size >= minCohort && nowMs >= start + 8 * DAY_MS) {
      const d7Joins = joins.get(d7Key);
      let returned = 0;
      if (d7Joins) {
        for (const hash of cohort) {
          if (d7Joins.has(hash)) returned += 1;
        }
      }
      d7 = returned / cohort.size;
    }

    let firsthourDone: number | null = null;
    if (hasFirsthourEvents && cohort.size > 0) {
      let completed = 0;
      for (const hash of cohort) {
        const firstSeen = firstSeenByHash.get(hash);
        if (firstSeen === undefined) continue;
        const eventsAt = firsthour.get(hash);
        if (
          eventsAt?.some(
            (at) => at >= firstSeen && at < firstSeen + 7 * DAY_MS,
          )
        ) {
          completed += 1;
        }
      }
      firsthourDone = completed / cohort.size;
    }

    rows.push({
      day: key,
      cohort: cohort.size,
      d1,
      d7,
      players: joins.get(key)?.size ?? 0,
      medianSession: median(sessions.get(key) ?? []),
      firsthourDone,
    });
  }

  return { tz: offset, rows };
}

export interface ErasePulsePlayerResult {
  events: number;
  players: number;
}

export async function erasePulsePlayer(
  db: TicketsDb,
  guildId: string,
  playerHash: string,
): Promise<ErasePulsePlayerResult> {
  const serverRows = await db
    .select({ id: gameServers.id })
    .from(gameServers)
    .where(inGuild(gameServers, guildId));
  const serverIds = serverRows.map((row) => row.id);

  return await db.transaction(async (tx) => {
    const deletedEvents = await tx
      .delete(pulseEvents)
      .where(
        and(
          inGuild(pulseEvents, guildId),
          eq(pulseEvents.player_hash, playerHash),
        ),
      )
      .returning({ id: pulseEvents.id });

    let deletedPlayers = 0;
    if (serverIds.length > 0) {
      const players = await tx
        .delete(pulsePlayers)
        .where(
          and(
            inArray(pulsePlayers.server_id, serverIds),
            eq(pulsePlayers.player_hash, playerHash),
          ),
        )
        .returning({ server_id: pulsePlayers.server_id });
      deletedPlayers = players.length;
    }

    return { events: deletedEvents.length, players: deletedPlayers };
  });
}

export interface PurgePulseResult {
  events: number;
  players: number;
}

export async function purgeExpiredPulse(
  db: TicketsDb,
  now: Date | number = new Date(),
): Promise<PurgePulseResult> {
  const nowDate = toDate(now);
  const settingsRows = await db
    .select({
      guild_id: pulseSettings.guild_id,
      retention_days: pulseSettings.retention_days,
    })
    .from(pulseSettings);

  const retentionByGuild = new Map<string, number>();
  for (const row of settingsRows) {
    retentionByGuild.set(row.guild_id, row.retention_days);
  }

  const guildRows = await db
    .select({ guild_id: guilds.guild_id })
    .from(guilds);
  const eventGuildRows = await db
    .selectDistinct({ guild_id: pulseEvents.guild_id })
    .from(pulseEvents);
  const serverRows = await db
    .select({ id: gameServers.id, guild_id: gameServers.guild_id })
    .from(gameServers);

  const serversByGuild = new Map<string, string[]>();
  for (const row of serverRows) {
    let list = serversByGuild.get(row.guild_id);
    if (!list) {
      list = [];
      serversByGuild.set(row.guild_id, list);
    }
    list.push(row.id);
  }

  const guildIds = new Set<string>();
  for (const row of guildRows) guildIds.add(row.guild_id);
  for (const row of eventGuildRows) guildIds.add(row.guild_id);
  for (const guildId of retentionByGuild.keys()) guildIds.add(guildId);
  for (const guildId of serversByGuild.keys()) guildIds.add(guildId);

  let events = 0;
  let players = 0;

  for (const guildId of guildIds) {
    const retentionDays = retentionByGuild.get(guildId) ?? 90;
    const cutoff = new Date(nowDate.getTime() - retentionDays * DAY_MS);

    const deletedEvents = await db
      .delete(pulseEvents)
      .where(
        and(
          inGuild(pulseEvents, guildId),
          lt(pulseEvents.at, cutoff),
        ),
      )
      .returning({ id: pulseEvents.id });
    events += deletedEvents.length;

    const serverIds = serversByGuild.get(guildId) ?? [];
    if (serverIds.length > 0) {
      const deletedPlayers = await db
        .delete(pulsePlayers)
        .where(
          and(
            inArray(pulsePlayers.server_id, serverIds),
            lt(pulsePlayers.last_seen_at, cutoff),
          ),
        )
        .returning({ server_id: pulsePlayers.server_id });
      players += deletedPlayers.length;
    }
  }

  return { events, players };
}

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { eq } from 'drizzle-orm';
import * as schema from '../src/schema.js';
import {
  guilds,
  gameServers,
  pulseEvents,
  pulsePlayers,
  getPulseSettings,
  putPulseSettings,
  validatePulseEvents,
  storePulseEvents,
  pulseRetention,
  erasePulsePlayer,
  purgeExpiredPulse,
  type PulseEventInput,
  type PulseSettingsPatch,
  type TicketsDb,
} from '../src/index.js';

const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));

const GUILD = 'guild-pulse';
const GUILD_2 = 'guild-pulse-2';
const SERVER = '11111111-1111-1111-1111-111111111111';
const SERVER_B = '22222222-2222-2222-2222-222222222222';
const SERVER_2 = '33333333-3333-3333-3333-333333333333';

const DAY_SECONDS = 24 * 60 * 60;

const ALL_TABLES = [
  'attachments',
  'audit_log',
  'blocks',
  'bridge_nonces',
  'categories',
  'data_requests',
  'game_actions',
  'game_servers',
  'gate_applications',
  'gate_consents',
  'gate_link_codes',
  'gate_settings',
  'guild_settings',
  'guilds',
  'messages',
  'pair_codes',
  'panels',
  'pulse_events',
  'pulse_players',
  'pulse_settings',
  'ratings',
  'sessions',
  'sla_settings',
  'tags',
  'ticket_members',
  'tickets',
];

let client: PGlite;
let db: TicketsDb;

beforeAll(async () => {
  client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder });
  db = drizzle(client, { schema }) as TicketsDb;
}, 60_000);

afterAll(async () => {
  await client.close();
});

beforeEach(async () => {
  await client.exec(`TRUNCATE ${ALL_TABLES.join(', ')} RESTART IDENTITY CASCADE;`);

  await db.insert(guilds).values([
    { guild_id: GUILD, name: 'Pulse Guild' },
    { guild_id: GUILD_2, name: 'Pulse Guild 2' },
  ]);
  await db.insert(gameServers).values([
    { id: SERVER, guild_id: GUILD, name: 'Server 1', secret_enc: Buffer.from([0]) },
    { id: SERVER_B, guild_id: GUILD, name: 'Server 1b', secret_enc: Buffer.from([2]) },
    { id: SERVER_2, guild_id: GUILD_2, name: 'Server 2', secret_enc: Buffer.from([1]) },
  ]);
});

function hash(n: number): string {
  return n.toString(16).padStart(2, '0').repeat(32);
}

function unix(iso: string): number {
  return Math.floor(Date.parse(iso) / 1000);
}

function join(player: string, at: number, data: Record<string, unknown> = { fw: 'qbx' }): PulseEventInput {
  return { type: 'join', player, at, data };
}

function leave(player: string, at: number, data: Record<string, unknown>): PulseEventInput {
  return { type: 'leave', player, at, data };
}

function enablePulse(overrides: PulseSettingsPatch = {}) {
  return putPulseSettings(db, GUILD, {
    enabled: true,
    retention_days: 90,
    tz_offset_minutes: 420,
    min_cohort: 5,
    ...overrides,
  });
}

describe('Pulse settings', () => {
  it('creates, reads and updates settings while enforcing retention bounds', async () => {
    expect(await getPulseSettings(db, GUILD)).toBeNull();

    const created = await putPulseSettings(db, GUILD, {
      enabled: true,
      retention_days: 30,
      tz_offset_minutes: 420,
      min_cohort: 3,
    });
    expect(created).toMatchObject({
      guild_id: GUILD,
      enabled: true,
      retention_days: 30,
      tz_offset_minutes: 420,
      min_cohort: 3,
    });
    expect(created.updated_at).toBeInstanceOf(Date);

    expect((await getPulseSettings(db, GUILD))?.retention_days).toBe(30);

    const updated = await putPulseSettings(db, GUILD, {
      enabled: false,
      retention_days: 60,
    });
    expect(updated).toMatchObject({
      guild_id: GUILD,
      enabled: false,
      retention_days: 60,
      tz_offset_minutes: 420,
      min_cohort: 3,
    });

    await expect(putPulseSettings(db, GUILD, { retention_days: 6 })).rejects.toThrow(
      /retention_days/,
    );
    await expect(putPulseSettings(db, GUILD, { retention_days: 366 })).rejects.toThrow(
      /retention_days/,
    );
    expect((await getPulseSettings(db, GUILD))?.retention_days).toBe(60);
  });
});

describe('Pulse event validation', () => {
  const now = new Date('2026-01-10T00:00:00Z');
  const nowSeconds = Math.floor(now.getTime() / 1000);

  it('accepts every contract type and reports the first invalid field', () => {
    expect(
      validatePulseEvents(
        [
          { type: 'join', player: hash(1), at: nowSeconds, data: { fw: 'qbx' } },
          { type: 'leave', player: hash(1), at: nowSeconds, data: { seconds: 60 } },
          { type: 'firsthour_step', player: hash(1), at: nowSeconds, data: { step: 'a' } },
          { type: 'firsthour_done', player: hash(1), at: nowSeconds, data: { seconds: 60 } },
          { type: 'gate_approved', player: hash(1), at: nowSeconds },
          { type: 'guard_count', at: nowSeconds, data: { check: 'x', n: 1 } },
        ],
        now,
      ),
    ).toEqual({ ok: true });

    expect(
      validatePulseEvents([{ type: 'bogus', player: hash(1), at: nowSeconds }], now),
    ).toEqual({ ok: false, field: 'type' });
    expect(validatePulseEvents([{ type: 'join', at: nowSeconds }], now)).toEqual({
      ok: false,
      field: 'player',
    });
    expect(
      validatePulseEvents([{ type: 'join', player: 'A'.repeat(64), at: nowSeconds }], now),
    ).toEqual({ ok: false, field: 'player' });
    expect(
      validatePulseEvents(
        [{ type: 'guard_count', player: hash(1), at: nowSeconds, data: { check: 'x' } }],
        now,
      ),
    ).toEqual({ ok: false, field: 'player' });
    expect(
      validatePulseEvents([{ type: 'join', player: hash(1), at: nowSeconds + 1.5 }], now),
    ).toEqual({ ok: false, field: 'at' });
    expect(
      validatePulseEvents(
        [{ type: 'join', player: hash(1), at: nowSeconds - 7 * DAY_SECONDS - 1 }],
        now,
      ),
    ).toEqual({ ok: false, field: 'at' });
    expect(
      validatePulseEvents(
        [{ type: 'join', player: hash(1), at: nowSeconds + 5 * 60 + 1 }],
        now,
      ),
    ).toEqual({ ok: false, field: 'at' });
    expect(
      validatePulseEvents(
        [{ type: 'join', player: hash(1), at: nowSeconds, data: { blob: 'x'.repeat(1100) } }],
        now,
      ),
    ).toEqual({ ok: false, field: 'data' });
    expect(
      validatePulseEvents(
        [{ type: 'join', player: hash(1), at: nowSeconds, data: [] }],
        now,
      ),
    ).toEqual({ ok: false, field: 'data' });
  });

  it('accepts the exact age window boundaries', () => {
    expect(
      validatePulseEvents(
        [{ type: 'join', player: hash(1), at: nowSeconds - 7 * DAY_SECONDS }],
        now,
      ),
    ).toEqual({ ok: true });
    expect(
      validatePulseEvents([{ type: 'join', player: hash(1), at: nowSeconds + 5 * 60 }], now),
    ).toEqual({ ok: true });
  });
});

describe('Pulse event storage', () => {
  it('stores nothing while Pulse has no settings or is disabled for the guild', async () => {
    const now = new Date('2026-01-10T00:00:00Z');
    const events = [
      join(hash(1), unix('2026-01-09T00:00:00Z')),
      leave(hash(1), unix('2026-01-09T01:00:00Z'), { seconds: 60 }),
      { type: 'guard_count', at: unix('2026-01-09T02:00:00Z'), data: { check: 'x', n: 2 } },
    ];

    expect(await storePulseEvents(db, GUILD, SERVER, events, now)).toEqual({ stored: 0 });

    await putPulseSettings(db, GUILD, { enabled: false });
    expect(await storePulseEvents(db, GUILD, SERVER, events, now)).toEqual({ stored: 0 });
    expect(await db.select().from(pulseEvents)).toHaveLength(0);
    expect(await db.select().from(pulsePlayers)).toHaveLength(0);

    await putPulseSettings(db, GUILD, { enabled: true });
    expect(await storePulseEvents(db, GUILD, SERVER, events, now)).toEqual({ stored: 3 });

    const stored = await db.select().from(pulseEvents);
    expect(stored).toHaveLength(3);
    expect(stored.find((row) => row.type === 'guard_count')?.player_hash).toBeNull();
    expect(stored[0].guild_id).toBe(GUILD);
    expect(stored[0].server_id).toBe(SERVER);
    expect(stored[0].received_at.toISOString()).toBe(now.toISOString());

    const players = await db.select().from(pulsePlayers);
    expect(players).toHaveLength(1);
    expect(players[0].player_hash).toBe(hash(1));
  });

  it('keeps first_seen_at and the greatest last_seen_at on repeated joins', async () => {
    await enablePulse();
    const first = unix('2026-01-01T01:00:00Z');
    const last = unix('2026-01-05T01:00:00Z');
    const earlier = unix('2025-12-30T01:00:00Z');

    await storePulseEvents(db, GUILD, SERVER, [join(hash(1), first)], new Date(first * 1000));
    await storePulseEvents(db, GUILD, SERVER, [join(hash(1), last)], new Date(last * 1000));

    let [row] = await db
      .select()
      .from(pulsePlayers)
      .where(eq(pulsePlayers.player_hash, hash(1)));
    expect(row.first_seen_at.toISOString()).toBe(new Date(first * 1000).toISOString());
    expect(row.last_seen_at.toISOString()).toBe(new Date(last * 1000).toISOString());

    await storePulseEvents(
      db,
      GUILD,
      SERVER,
      [join(hash(1), earlier)],
      new Date(earlier * 1000),
    );
    [row] = await db
      .select()
      .from(pulsePlayers)
      .where(eq(pulsePlayers.player_hash, hash(1)));
    expect(row.first_seen_at.toISOString()).toBe(new Date(earlier * 1000).toISOString());
    expect(row.last_seen_at.toISOString()).toBe(new Date(last * 1000).toISOString());
  });
});

describe('Pulse retention', () => {
  it('computes cohorts, D1, D7, players, sessions and first-hour completion across a tz boundary', async () => {
    await enablePulse();
    const now = new Date('2026-01-10T00:00:00Z');
    const events: PulseEventInput[] = [];

    // 2026-01-01 local (UTC+07:00): six new players, including two in the last minute of the day.
    for (const [iso, n] of [
      ['2025-12-31T18:00:00Z', 1],
      ['2025-12-31T20:00:00Z', 2],
      ['2026-01-01T00:00:00Z', 3],
      ['2026-01-01T05:00:00Z', 4],
      ['2026-01-01T16:59:00Z', 5],
      ['2026-01-01T16:59:30Z', 6],
    ] as const) {
      events.push(join(hash(n), unix(iso)));
    }

    // 2026-01-01T17:00Z is exactly 2026-01-02 00:00 local, so this player belongs to the next day.
    events.push(join(hash(7), unix('2026-01-01T17:00:00Z')));

    // Day +1 returns for three of the six.
    events.push(join(hash(1), unix('2026-01-02T01:00:00Z')));
    events.push(join(hash(2), unix('2026-01-02T10:00:00Z')));
    events.push(join(hash(3), unix('2026-01-02T16:59:00Z')));
    // 2026-01-02T17:00Z is 2026-01-03 00:00 local: not a day +1 return.
    events.push(join(hash(4), unix('2026-01-02T17:00:00Z')));

    // Day +7 returns for two of the six.
    events.push(join(hash(1), unix('2026-01-08T00:00:00Z')));
    events.push(join(hash(2), unix('2026-01-08T16:59:00Z')));
    // 2026-01-08T17:00Z is 2026-01-09 00:00 local: not a day +7 return.
    events.push(join(hash(4), unix('2026-01-08T17:00:00Z')));

    // A cohort on 2026-01-09 local whose D1 day has not ended yet.
    for (let n = 8; n <= 13; n += 1) {
      events.push(join(hash(n), unix('2026-01-09T03:00:00Z')));
    }

    // 2026-01-01 local sessions: 100 and 200 count, 10 and 50 fall under their minSessionSeconds.
    events.push(leave(hash(1), unix('2026-01-01T02:00:00Z'), { seconds: 100, minSessionSeconds: 30 }));
    events.push(leave(hash(2), unix('2026-01-01T03:00:00Z'), { seconds: 10, minSessionSeconds: 30 }));
    events.push(leave(hash(3), unix('2026-01-01T04:00:00Z'), { seconds: 200 }));
    events.push(leave(hash(4), unix('2026-01-01T05:00:00Z'), { seconds: 50, minSessionSeconds: 60 }));

    // Only two of the six have a firsthour_done within seven days of their first join.
    events.push({ type: 'firsthour_done', player: hash(1), at: unix('2026-01-03T10:00:00Z'), data: { seconds: 600 } });
    events.push({ type: 'firsthour_done', player: hash(2), at: unix('2026-01-05T10:00:00Z'), data: { seconds: 600 } });
    events.push({ type: 'firsthour_done', player: hash(3), at: unix('2026-01-09T10:00:00Z'), data: { seconds: 600 } });

    expect(await storePulseEvents(db, GUILD, SERVER, events, now)).toEqual({
      stored: events.length,
    });

    const result = await pulseRetention(db, GUILD, SERVER, 30, now);

    expect(result.tz).toBe(420);
    expect(result.rows).toHaveLength(30);
    expect(result.rows[result.rows.length - 1].day).toBe('2026-01-10');

    const cohortDay = result.rows.find((row) => row.day === '2026-01-01');
    expect(cohortDay).toBeDefined();
    expect(cohortDay?.cohort).toBe(6);
    expect(cohortDay?.d1).toBeCloseTo(3 / 6, 6);
    expect(cohortDay?.d7).toBeCloseTo(2 / 6, 6);
    expect(cohortDay?.players).toBe(6);
    expect(cohortDay?.medianSession).toBe(150);
    expect(cohortDay?.firsthourDone).toBeCloseTo(2 / 6, 6);

    const nextDay = result.rows.find((row) => row.day === '2026-01-02');
    expect(nextDay?.cohort).toBe(1);
    expect(nextDay?.players).toBe(4);

    const unfinishedDay = result.rows.find((row) => row.day === '2026-01-09');
    expect(unfinishedDay?.cohort).toBe(6);
    expect(unfinishedDay?.d1).toBeNull();
    expect(unfinishedDay?.d7).toBeNull();
  });

  it('hides D1 and D7 until the cohort reaches min_cohort', async () => {
    await enablePulse({ min_cohort: 5 });
    const now = new Date('2026-01-10T00:00:00Z');
    const events: PulseEventInput[] = [
      join(hash(1), unix('2026-01-01T02:00:00Z')),
      join(hash(2), unix('2026-01-01T03:00:00Z')),
      join(hash(3), unix('2026-01-01T04:00:00Z')),
      join(hash(1), unix('2026-01-02T02:00:00Z')),
      join(hash(2), unix('2026-01-02T03:00:00Z')),
    ];
    await storePulseEvents(db, GUILD, SERVER, events, now);

    let result = await pulseRetention(db, GUILD, SERVER, 30, now);
    let row = result.rows.find((entry) => entry.day === '2026-01-01');
    expect(row?.cohort).toBe(3);
    expect(row?.d1).toBeNull();
    expect(row?.d7).toBeNull();

    await putPulseSettings(db, GUILD, { min_cohort: 2 });
    result = await pulseRetention(db, GUILD, SERVER, 30, now);
    row = result.rows.find((entry) => entry.day === '2026-01-01');
    expect(row?.d1).toBeCloseTo(2 / 3, 6);
    expect(row?.d7).toBe(0);
  });
});

describe('Pulse erasure and purge', () => {
  it('erases one hash across every game server of the guild only', async () => {
    await enablePulse();
    await putPulseSettings(db, GUILD_2, { enabled: true });
    const at = unix('2026-01-01T00:00:00Z');
    const target = hash(1);
    const other = hash(2);

    await storePulseEvents(db, GUILD, SERVER, [join(target, at), join(other, at)], new Date(at * 1000));
    await storePulseEvents(db, GUILD, SERVER_B, [join(target, at)], new Date(at * 1000));
    await storePulseEvents(db, GUILD_2, SERVER_2, [join(target, at)], new Date(at * 1000));

    expect(await erasePulsePlayer(db, GUILD, target)).toEqual({ events: 2, players: 2 });

    const remainingEvents = await db.select().from(pulseEvents);
    expect(remainingEvents).toHaveLength(2);
    expect(
      remainingEvents.some((row) => row.guild_id === GUILD && row.player_hash === target),
    ).toBe(false);
    expect(
      remainingEvents.some((row) => row.guild_id === GUILD_2 && row.player_hash === target),
    ).toBe(true);

    const remainingPlayers = await db.select().from(pulsePlayers);
    expect(remainingPlayers).toHaveLength(2);
    expect(
      remainingPlayers.some((row) => row.server_id === SERVER && row.player_hash === other),
    ).toBe(true);
    expect(
      remainingPlayers.some((row) => row.server_id === SERVER_2 && row.player_hash === target),
    ).toBe(true);
  });

  it('purges events and players older than each guild retention', async () => {
    await putPulseSettings(db, GUILD, { enabled: true, retention_days: 7 });
    await putPulseSettings(db, GUILD_2, { enabled: true, retention_days: 90 });
    const now = new Date('2026-01-10T00:00:00Z');
    const nowSeconds = Math.floor(now.getTime() / 1000);

    const old = nowSeconds - 8 * DAY_SECONDS;
    const recent = nowSeconds - 1 * DAY_SECONDS;
    const thirtyDays = nowSeconds - 30 * DAY_SECONDS;

    await storePulseEvents(db, GUILD, SERVER, [join(hash(1), old), join(hash(2), recent)], now);
    await storePulseEvents(db, GUILD_2, SERVER_2, [join(hash(3), thirtyDays)], now);

    expect(await purgeExpiredPulse(db, now)).toEqual({ events: 1, players: 1 });

    const remainingEvents = await db.select().from(pulseEvents);
    expect(remainingEvents.map((row) => row.player_hash).sort()).toEqual(
      [hash(2), hash(3)].sort(),
    );

    const remainingPlayers = await db.select().from(pulsePlayers);
    expect(remainingPlayers.map((row) => row.player_hash).sort()).toEqual(
      [hash(2), hash(3)].sort(),
    );
  });

  it('keeps rows within the default 90-day retention when no settings exist', async () => {
    const now = new Date('2026-01-10T00:00:00Z');
    const nowSeconds = Math.floor(now.getTime() / 1000);
    // Insert directly: no pulse_settings row means the default 90-day retention applies.
    await db.insert(pulseEvents).values([
      {
        guild_id: GUILD,
        server_id: SERVER,
        type: 'join',
        player_hash: hash(1),
        at: new Date((nowSeconds - 91 * DAY_SECONDS) * 1000),
        data: null,
      },
      {
        guild_id: GUILD,
        server_id: SERVER,
        type: 'join',
        player_hash: hash(2),
        at: new Date((nowSeconds - 89 * DAY_SECONDS) * 1000),
        data: null,
      },
    ]);
    await db.insert(pulsePlayers).values([
      {
        server_id: SERVER,
        player_hash: hash(1),
        first_seen_at: new Date((nowSeconds - 91 * DAY_SECONDS) * 1000),
        last_seen_at: new Date((nowSeconds - 91 * DAY_SECONDS) * 1000),
      },
      {
        server_id: SERVER,
        player_hash: hash(2),
        first_seen_at: new Date((nowSeconds - 89 * DAY_SECONDS) * 1000),
        last_seen_at: new Date((nowSeconds - 89 * DAY_SECONDS) * 1000),
      },
    ]);

    expect(await purgeExpiredPulse(db, now)).toEqual({ events: 1, players: 1 });
    const remaining = await db.select().from(pulseEvents);
    expect(remaining.map((row) => row.player_hash)).toEqual([hash(2)]);
  });
});

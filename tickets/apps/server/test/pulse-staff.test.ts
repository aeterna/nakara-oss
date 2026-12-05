import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import Fastify from 'fastify';
import { openTestDb } from '@nakara-tickets/db/test-support';
import {
  auditLog,
  gameServers,
  guilds,
  pulseEvents,
  pulsePlayers,
  pulseSettings,
} from '@nakara-tickets/db';
import { installSession } from '../src/session.js';
import { clearStaffCache } from '../src/staff.js';
import routes from '../src/routes/index.js';
import type { TicketsConfig } from '../src/config.js';
import { createTestSession } from './helpers/session.js';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('j4b pulse staff route acceptance tests', () => {
  const GUILD_A = '111111111111111111';
  const GUILD_B = '222222222222222222';
  const USER_STAFF = '333333333333333333';
  const ROLE_STAFF = '444444444444444444';
  const USER_OTHER = '555555555555555555';

  const mockConfig: TicketsConfig = {
    ROLE: 'all',
    PORT: 8080,
    DATABASE_URL: 'postgres://localhost:5432/mock',
    TICKETS_DATA_KEY: Buffer.alloc(32, 2),
    DISCORD_TOKEN: 'mock-bot-token',
    DISCORD_APP_ID: '123456789012345678',
    DISCORD_CLIENT_SECRET: 'mock-client-secret',
    PUBLIC_ORIGIN: 'http://localhost:8080',
    ALLOWED_GUILD_IDS: [GUILD_A, GUILD_B],
    STORAGE_DIR: '/tmp/tickets',
  };

  let testEnv: Awaited<ReturnType<typeof openTestDb>>;
  let testDb: any;
  let app: ReturnType<typeof Fastify>;
  let cookie: string;
  let csrf: string;

  beforeAll(async () => {
    testEnv = await openTestDb();
    testDb = testEnv.db;
  });

  afterAll(async () => {
    await testEnv.close();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(async () => {
    await testEnv.reset();
    clearStaffCache();

    await testDb.insert(guilds).values([
      { guild_id: GUILD_A, name: 'Guild A' },
      { guild_id: GUILD_B, name: 'Guild B' },
    ]);

    ({ cookie, csrf } = await createTestSession(testDb, mockConfig, {
      userId: USER_STAFF,
      username: 'staffuser',
    }));

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string) => {
        const urlStr = String(url);
        if (urlStr.includes(`/members/${USER_STAFF}`)) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              roles: [ROLE_STAFF],
              user: { id: USER_STAFF, username: 'staffuser', avatar: null },
            }),
          };
        }
        if (urlStr.includes('/members/')) {
          return { ok: false, status: 404, json: async () => ({ message: 'Unknown Member' }) };
        }
        if (urlStr.includes('/roles')) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              { id: ROLE_STAFF, name: 'Staff', permissions: String(1n << 3n) },
            ],
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    app = Fastify();
    app.decorate('config', mockConfig);
    app.decorate('db', testDb);
    await installSession(app, { config: mockConfig, db: testDb });
    await app.register(routes);
    await app.ready();
  });

  async function seedServer(guildId = GUILD_A): Promise<string> {
    const [row] = await testDb
      .insert(gameServers)
      .values({
        guild_id: guildId,
        name: 'Server',
        secret_enc: Buffer.from([0]),
        confirmed: true,
      })
      .returning();
    return row.id as string;
  }

  async function seedSettings(
    overrides: Partial<typeof pulseSettings.$inferInsert> = {}
  ) {
    const [row] = await testDb
      .insert(pulseSettings)
      .values({
        guild_id: GUILD_A,
        enabled: true,
        retention_days: 90,
        tz_offset_minutes: 0,
        min_cohort: 2,
        ...overrides,
      })
      .returning();
    return row;
  }

  function hash(n: number): string {
    return n.toString(16).padStart(64, '0');
  }

  function utcDayKey(daysAgo: number): string {
    return new Date(Date.now() - daysAgo * DAY_MS).toISOString().slice(0, 10);
  }

  const retentionUrl = `/api/v1/guilds/${GUILD_A}/pulse/retention`;
  const settingsUrl = `/api/v1/guilds/${GUILD_A}/pulse/settings`;
  const eraseUrl = (playerHash: string) =>
    `/api/v1/guilds/${GUILD_A}/pulse/players/${playerHash}`;

  it('j4b-1: every staff route returns 401 without a session', async () => {
    const requests: Array<{
      method: 'GET' | 'PUT' | 'DELETE';
      url: string;
      payload?: Record<string, unknown>;
    }> = [
      { method: 'GET', url: `${retentionUrl}?serverId=${randomUUID()}` },
      { method: 'GET', url: settingsUrl },
      { method: 'PUT', url: settingsUrl, payload: { enabled: true } },
      { method: 'DELETE', url: eraseUrl(hash(1)) },
    ];

    for (const request of requests) {
      const res = await app.inject(request);
      expect(res.statusCode).toBe(401);
      expect(res.json().code).toBe('unauthorized');
    }
  });

  it('j4b-2: a non-staff user is refused with 403 on every staff route', async () => {
    const other = await createTestSession(testDb, mockConfig, {
      userId: USER_OTHER,
      username: 'otheruser',
    });

    const requests: Array<{
      method: 'GET' | 'PUT' | 'DELETE';
      url: string;
      payload?: Record<string, unknown>;
    }> = [
      { method: 'GET', url: `${retentionUrl}?serverId=${randomUUID()}` },
      { method: 'GET', url: settingsUrl },
      { method: 'PUT', url: settingsUrl, payload: { enabled: true } },
      { method: 'DELETE', url: eraseUrl(hash(1)) },
    ];

    for (const request of requests) {
      const res = await app.inject({
        ...request,
        headers: { cookie: other.cookie, 'x-csrf-token': other.csrf },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe('forbidden');
    }
  });

  it('j4b-3: retention validates serverId and days', async () => {
    const serverId = await seedServer(GUILD_A);
    const foreignServerId = await seedServer(GUILD_B);

    const missing = await app.inject({
      method: 'GET',
      url: retentionUrl,
      headers: { cookie },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe('not_found');

    const foreign = await app.inject({
      method: 'GET',
      url: `${retentionUrl}?serverId=${foreignServerId}`,
      headers: { cookie },
    });
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json().code).toBe('not_found');

    for (const days of ['6', '91']) {
      const res = await app.inject({
        method: 'GET',
        url: `${retentionUrl}?serverId=${serverId}&days=${days}`,
        headers: { cookie },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('invalid');
    }
  });

  it('j4b-4: a seeded cohort returns retention rows with nulls kept null', async () => {
    const serverId = await seedServer(GUILD_A);
    await seedSettings();
    const targetDay = utcDayKey(3);
    const start = Date.parse(`${targetDay}T00:00:00.000Z`);
    const first = hash(1);
    const second = hash(2);

    await testDb.insert(pulsePlayers).values([
      { server_id: serverId, player_hash: first, first_seen_at: new Date(start + 12 * 3600_000), last_seen_at: new Date(start + 12 * 3600_000) },
      { server_id: serverId, player_hash: second, first_seen_at: new Date(start + 13 * 3600_000), last_seen_at: new Date(start + 13 * 3600_000) },
    ]);

    await testDb.insert(pulseEvents).values([
      { guild_id: GUILD_A, server_id: serverId, type: 'join', player_hash: first, at: new Date(start + 12 * 3600_000) },
      { guild_id: GUILD_A, server_id: serverId, type: 'join', player_hash: second, at: new Date(start + 13 * 3600_000) },
      { guild_id: GUILD_A, server_id: serverId, type: 'join', player_hash: first, at: new Date(start + DAY_MS + 12 * 3600_000) },
      { guild_id: GUILD_A, server_id: serverId, type: 'join', player_hash: second, at: new Date(start + DAY_MS + 13 * 3600_000) },
    ]);

    const res = await app.inject({
      method: 'GET',
      url: `${retentionUrl}?serverId=${serverId}&days=30`,
      headers: { cookie },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.tz).toBe(0);
    expect(body.rows).toHaveLength(30);

    const row = body.rows.find((entry: any) => entry.day === targetDay);
    expect(row).toBeDefined();
    expect(row.cohort).toBe(2);
    expect(row.d1).toBe(1);
    expect(row.d7).toBeNull();
    expect(row.players).toBe(2);
    expect(row.medianSession).toBeNull();
    expect(row.firsthourDone).toBeNull();
  });

  it('j4b-5: settings GET is JSON null, then PUT and GET round trip both key styles', async () => {
    const empty = await app.inject({
      method: 'GET',
      url: settingsUrl,
      headers: { cookie },
    });
    expect(empty.statusCode).toBe(200);
    expect(empty.body).toBe('null');
    expect(empty.json()).toBeNull();

    const created = await app.inject({
      method: 'PUT',
      url: settingsUrl,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: {
        enabled: true,
        retentionDays: 45,
        tzOffsetMinutes: -300,
        minCohort: 3,
      },
    });
    expect(created.statusCode).toBe(200);
    const createdBody = created.json();
    expect(createdBody.enabled).toBe(true);
    expect(createdBody.retentionDays).toBe(45);
    expect(createdBody.retention_days).toBe(45);
    expect(createdBody.tzOffsetMinutes).toBe(-300);
    expect(createdBody.tz_offset_minutes).toBe(-300);
    expect(createdBody.minCohort).toBe(3);
    expect(createdBody.min_cohort).toBe(3);
    expect(createdBody.updatedAt).toBeTruthy();

    const updated = await app.inject({
      method: 'PUT',
      url: settingsUrl,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { retention_days: 60, tz_offset_minutes: 120, min_cohort: 4 },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().retentionDays).toBe(60);
    expect(updated.json().tzOffsetMinutes).toBe(120);
    expect(updated.json().minCohort).toBe(4);

    const readBack = await app.inject({
      method: 'GET',
      url: settingsUrl,
      headers: { cookie },
    });
    expect(readBack.statusCode).toBe(200);
    expect(readBack.json()).toMatchObject({
      enabled: true,
      retentionDays: 60,
      tzOffsetMinutes: 120,
      minCohort: 4,
    });
  });

  it('j4b-6: settings PUT rejects out-of-range values', async () => {
    const payloads = [
      { retentionDays: 6 },
      { retentionDays: 366 },
      { retention_days: 6 },
      { tzOffsetMinutes: -721 },
      { tzOffsetMinutes: 841 },
      { tz_offset_minutes: 841 },
      { minCohort: 1 },
      { minCohort: 51 },
      { min_cohort: 1 },
      { enabled: 'yes' },
    ];

    for (const payload of payloads) {
      const res = await app.inject({
        method: 'PUT',
        url: settingsUrl,
        headers: { cookie, 'x-csrf-token': csrf },
        payload,
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('invalid');
    }
  });

  it('j4b-7: erase rejects a malformed player hash with 400', async () => {
    for (const bad of ['abc', 'a'.repeat(63), 'A'.repeat(64), 'g'.repeat(64)]) {
      const res = await app.inject({
        method: 'DELETE',
        url: eraseUrl(bad),
        headers: { cookie, 'x-csrf-token': csrf },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('invalid');
    }
  });

  it('j4b-8: erase deletes rows across guild servers, returns counts, and audits counts only', async () => {
    const serverA = await seedServer(GUILD_A);
    const serverB = await seedServer(GUILD_A);
    const serverC = await seedServer(GUILD_B);
    const target = hash(1);
    const other = hash(2);
    const at = new Date();

    await testDb.insert(pulseEvents).values([
      { guild_id: GUILD_A, server_id: serverA, type: 'join', player_hash: target, at },
      { guild_id: GUILD_A, server_id: serverA, type: 'leave', player_hash: target, at },
      { guild_id: GUILD_A, server_id: serverB, type: 'join', player_hash: target, at },
      { guild_id: GUILD_A, server_id: serverA, type: 'join', player_hash: other, at },
      { guild_id: GUILD_B, server_id: serverC, type: 'join', player_hash: target, at },
    ]);

    await testDb.insert(pulsePlayers).values([
      { server_id: serverA, player_hash: target, first_seen_at: at, last_seen_at: at },
      { server_id: serverB, player_hash: target, first_seen_at: at, last_seen_at: at },
      { server_id: serverA, player_hash: other, first_seen_at: at, last_seen_at: at },
      { server_id: serverC, player_hash: target, first_seen_at: at, last_seen_at: at },
    ]);

    const res = await app.inject({
      method: 'DELETE',
      url: eraseUrl(target),
      headers: { cookie, 'x-csrf-token': csrf },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ events: 3, players: 2 });

    const remainingEvents = await testDb.select().from(pulseEvents);
    expect(remainingEvents).toHaveLength(2);
    expect(
      remainingEvents.map((row: any) => `${row.server_id}:${row.player_hash}`).sort()
    ).toEqual([`${serverA}:${other}`, `${serverC}:${target}`].sort());

    const remainingPlayers = await testDb.select().from(pulsePlayers);
    expect(remainingPlayers).toHaveLength(2);
    expect(
      remainingPlayers.map((row: any) => `${row.server_id}:${row.player_hash}`)
    ).toEqual(
      expect.arrayContaining([
        `${serverA}:${other}`,
        `${serverC}:${target}`,
      ])
    );
    expect(
      remainingPlayers.some(
        (row: any) => row.server_id !== serverC && row.player_hash === target
      )
    ).toBe(false);

    const audits = await testDb
      .select()
      .from(auditLog)
      .where(eq(auditLog.kind, 'pulse.erase'));
    expect(audits).toHaveLength(1);
    expect(audits[0].guild_id).toBe(GUILD_A);
    expect(audits[0].actor_id).toBe(USER_STAFF);
    expect(audits[0].target).toBeNull();
    expect(audits[0].detail).toEqual({ events: 3, players: 2 });
    expect(JSON.stringify(audits[0].detail)).not.toContain(target);
    expect(String(audits[0].target ?? '')).not.toContain(target);
    expect(JSON.stringify(audits[0])).not.toContain(target);
  });

  it('j4b-9: the 31st erase in an hour is rate limited with 429', async () => {
    const target = hash(9);

    for (let index = 0; index < 30; index += 1) {
      const res = await app.inject({
        method: 'DELETE',
        url: eraseUrl(target),
        headers: { cookie, 'x-csrf-token': csrf },
      });
      expect(res.statusCode).toBe(200);
    }

    const limited = await app.inject({
      method: 'DELETE',
      url: eraseUrl(target),
      headers: { cookie, 'x-csrf-token': csrf },
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json().code).toBe('rate_limited');
  });
});

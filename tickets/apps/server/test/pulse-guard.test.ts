import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import Fastify from 'fastify';
import { openBytes, sealBytes } from '@nakara-tickets/core';
import { openTestDb } from '@nakara-tickets/db/test-support';
import { auditLog, gameServers, guardAlerts, guilds, pulseEvents, pulseSettings } from '@nakara-tickets/db';
import { installSession } from '../src/session.js';
import { clearStaffCache } from '../src/staff.js';
import routes from '../src/routes/index.js';
import type { TicketsConfig } from '../src/config.js';
import { createTestSession } from './helpers/session.js';

describe('guard counts and alerts routes (O8)', () => {
  const GUILD_A = '111111111111111111';
  const GUILD_B = '222222222222222222';
  const USER_STAFF = '333333333333333333';
  const ROLE_STAFF = '444444444444444444';
  const USER_OTHER = '555555555555555555';
  const VALID_WEBHOOK = 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789';

  const mockConfig: TicketsConfig = {
    ROLE: 'all', PORT: 8080, DATABASE_URL: 'postgres://localhost:5432/mock',
    TICKETS_DATA_KEY: Buffer.alloc(32, 2), DISCORD_TOKEN: 'mock-bot-token', DISCORD_APP_ID: '123456789012345678',
    DISCORD_CLIENT_SECRET: 'mock-client-secret', PUBLIC_ORIGIN: 'http://localhost:8080',
    ALLOWED_GUILD_IDS: [GUILD_A, GUILD_B], STORAGE_DIR: '/tmp/tickets',
  };

  let testEnv: Awaited<ReturnType<typeof openTestDb>>;
  let testDb: any;
  let app: ReturnType<typeof Fastify>;
  let cookie: string;
  let csrf: string;

  beforeAll(async () => { testEnv = await openTestDb(); testDb = testEnv.db; });
  afterAll(async () => { await testEnv.close(); });
  afterEach(() => { vi.unstubAllGlobals(); });

  beforeEach(async () => {
    await testEnv.reset();
    clearStaffCache();
    await testDb.insert(guilds).values([{ guild_id: GUILD_A, name: 'Guild A' }, { guild_id: GUILD_B, name: 'Guild B' }]);
    ({ cookie, csrf } = await createTestSession(testDb, mockConfig, { userId: USER_STAFF, username: 'staffuser' }));

    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (url: string) => {
      const s = String(url);
      if (s.includes(`/members/${USER_STAFF}`)) return { ok: true, status: 200, json: async () => ({ roles: [ROLE_STAFF], user: { id: USER_STAFF, username: 'staffuser', avatar: null } }) };
      if (s.includes('/roles')) return { ok: true, status: 200, json: async () => [{ id: ROLE_STAFF, name: 'Staff', permissions: String(1n << 3n) }] };
      return { ok: false, status: 404, json: async () => ({}) };
    }));

    app = Fastify();
    app.decorate('config', mockConfig);
    app.decorate('db', testDb);
    await installSession(app, { config: mockConfig, db: testDb });
    await app.register(routes);
    await app.ready();
  });

  async function seedServer(guildId = GUILD_A): Promise<string> {
    const [row] = await testDb.insert(gameServers).values({ guild_id: guildId, name: 'Server', secret_enc: Buffer.from([0]), confirmed: true }).returning();
    return row.id as string;
  }

  const guardUrl = `/api/v1/guilds/${GUILD_A}/pulse/guard`;
  const alertsUrl = `/api/v1/guilds/${GUILD_A}/pulse/guard/alerts`;

  it('requires staff auth (401 without session, 403 for non-staff)', async () => {
    const other = await createTestSession(testDb, mockConfig, { userId: USER_OTHER, username: 'otheruser' });
    for (const r of [
      { method: 'GET' as const, url: `${guardUrl}?serverId=${randomUUID()}` },
      { method: 'GET' as const, url: alertsUrl },
      { method: 'PUT' as const, url: alertsUrl, payload: { enabled: false } },
    ]) {
      expect((await app.inject(r)).statusCode).toBe(401);
      expect((await app.inject({ ...r, headers: { cookie: other.cookie, 'x-csrf-token': other.csrf } })).statusCode).toBe(403);
    }
  });

  it('validates serverId/days and returns empty arrays when Pulse is off', async () => {
    const serverId = await seedServer(GUILD_A);
    const foreignId = await seedServer(GUILD_B);
    expect((await app.inject({ method: 'GET', url: guardUrl, headers: { cookie } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `${guardUrl}?serverId=${foreignId}`, headers: { cookie } })).statusCode).toBe(404);
    for (const days of ['0', '91']) {
      expect((await app.inject({ method: 'GET', url: `${guardUrl}?serverId=${serverId}&days=${days}`, headers: { cookie } })).statusCode).toBe(400);
    }
    const offRes = await app.inject({ method: 'GET', url: `${guardUrl}?serverId=${serverId}`, headers: { cookie } });
    expect(offRes.statusCode).toBe(200);
    expect(offRes.json()).toEqual({ tz: 420, checks: [], rows: [] });
  });

  it('sums guard_count events per calendar day in guild tz, newest day first', async () => {
    const serverId = await seedServer(GUILD_A);
    await testDb.insert(pulseSettings).values({ guild_id: GUILD_A, enabled: true, tz_offset_minutes: 420 });
    const now = Date.now();
    const todayBkk = new Date(now + 420 * 60_000).toISOString().slice(0, 10);
    const prevBkk = new Date(now + 420 * 60_000 - 86_400_000).toISOString().slice(0, 10);
    const atToday = new Date(Date.parse(`${prevBkk}T17:30:00.000Z`));
    const atPrev = new Date(Date.parse(`${prevBkk}T16:30:00.000Z`));

    await testDb.insert(pulseEvents).values([
      { guild_id: GUILD_A, server_id: serverId, type: 'guard_count', player_hash: null, at: atToday, data: { check: 'event', n: 3 } },
      { guild_id: GUILD_A, server_id: serverId, type: 'guard_count', player_hash: null, at: atToday, data: { check: 'event', n: 2 } },
      { guild_id: GUILD_A, server_id: serverId, type: 'guard_count', player_hash: null, at: atPrev, data: { check: 'money', n: 4 } },
      { guild_id: GUILD_A, server_id: serverId, type: 'join', player_hash: '0'.repeat(64), at: atToday, data: null },
    ]);

    const res = await app.inject({ method: 'GET', url: `${guardUrl}?serverId=${serverId}&days=7`, headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      tz: 420,
      checks: [{ check: 'event', total: 5 }, { check: 'money', total: 4 }],
      rows: [{ day: todayBkk, check: 'event', n: 5 }, { day: prevBkk, check: 'money', n: 4 }],
    });
  });

  it('alerts GET defaults, PUT validation, sealing, clearing, and audit without URL', async () => {
    const defRes = await app.inject({ method: 'GET', url: alertsUrl, headers: { cookie } });
    expect(defRes.statusCode).toBe(200);
    expect(defRes.json()).toEqual({ enabled: false, checks: [], intervalMinutes: 15, webhookSet: false, lastSentAt: null });

    for (const payload of [
      { enabled: true }, { webhookUrl: 'https://example.com/webhook' },
      { webhookUrl: 'https://discord.com/api/webhooks/123/short' }, { checks: ['unknown_check'] },
      { intervalMinutes: 14 }, { intervalMinutes: 1441 },
    ]) {
      const bad = await app.inject({ method: 'PUT', url: alertsUrl, headers: { cookie, 'x-csrf-token': csrf }, payload });
      expect(bad.statusCode).toBe(400);
      expect(bad.body).not.toContain('https://');
    }

    const saved = await app.inject({
      method: 'PUT', url: alertsUrl, headers: { cookie, 'x-csrf-token': csrf },
      payload: { enabled: true, checks: ['event', 'money'], intervalMinutes: 30, webhookUrl: VALID_WEBHOOK },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json()).toEqual({ enabled: true, checks: ['event', 'money'], intervalMinutes: 30, webhookSet: true, lastSentAt: null });
    expect(saved.body).not.toContain(VALID_WEBHOOK);

    const [dbRow] = await testDb.select().from(guardAlerts).where(eq(guardAlerts.guild_id, GUILD_A));
    expect(openBytes(mockConfig.TICKETS_DATA_KEY, Buffer.from(dbRow.webhook_enc, 'base64')).toString('utf8')).toBe(VALID_WEBHOOK);

    const audits = await testDb.select().from(auditLog).where(eq(auditLog.kind, 'guard.alerts.update'));
    expect(audits).toHaveLength(1);
    expect(audits[0].detail).toEqual({ fields: ['enabled', 'checks', 'intervalMinutes', 'webhookUrl'] });
    expect(JSON.stringify(audits[0])).not.toContain(VALID_WEBHOOK);

    const cleared = await app.inject({ method: 'PUT', url: alertsUrl, headers: { cookie, 'x-csrf-token': csrf }, payload: { enabled: false, webhookUrl: '' } });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json().webhookSet).toBe(false);
  });

  it('resets last_sent_at only on false->true or webhook change and audits only changed fields', async () => {
    const sentAt = new Date('2026-12-08T10:00:00.000Z');
    const sealed = sealBytes(mockConfig.TICKETS_DATA_KEY, Buffer.from(VALID_WEBHOOK, 'utf8')).toString('base64');
    await testDb.insert(guardAlerts).values({
      guild_id: GUILD_A,
      enabled: true,
      webhook_enc: sealed,
      checks: ['event'],
      interval_minutes: 30,
      last_sent_at: sentAt,
    });

    // Unchanged enabled/checks with changed intervalMinutes preserves last_sent_at and audits only intervalMinutes
    const updateInterval = await app.inject({
      method: 'PUT', url: alertsUrl, headers: { cookie, 'x-csrf-token': csrf },
      payload: { enabled: true, checks: ['event'], intervalMinutes: 60 },
    });
    expect(updateInterval.statusCode).toBe(200);
    expect(updateInterval.json().lastSentAt).toBe(sentAt.toISOString());

    // Turning off preserves last_sent_at; turning back on resets last_sent_at to null
    await app.inject({
      method: 'PUT', url: alertsUrl, headers: { cookie, 'x-csrf-token': csrf },
      payload: { enabled: false },
    });
    const turnedOn = await app.inject({
      method: 'PUT', url: alertsUrl, headers: { cookie, 'x-csrf-token': csrf },
      payload: { enabled: true },
    });
    expect(turnedOn.statusCode).toBe(200);
    expect(turnedOn.json().lastSentAt).toBeNull();

    // Updating webhookUrl resets last_sent_at to null
    const sentAt2 = new Date('2026-12-08T11:00:00.000Z');
    await testDb.update(guardAlerts).set({ last_sent_at: sentAt2 }).where(eq(guardAlerts.guild_id, GUILD_A));
    const newWebhook = 'https://discord.com/api/webhooks/999999999999999999/abcdefghijklmnopqrstuvwxyz0123456789';
    const updatedWebhook = await app.inject({
      method: 'PUT', url: alertsUrl, headers: { cookie, 'x-csrf-token': csrf },
      payload: { webhookUrl: newWebhook },
    });
    expect(updatedWebhook.statusCode).toBe(200);
    expect(updatedWebhook.json().lastSentAt).toBeNull();

    // Clearing webhookUrl resets last_sent_at to null
    const sentAt3 = new Date('2026-12-08T12:00:00.000Z');
    await testDb.update(guardAlerts).set({ last_sent_at: sentAt3 }).where(eq(guardAlerts.guild_id, GUILD_A));
    const clearedWebhook = await app.inject({
      method: 'PUT', url: alertsUrl, headers: { cookie, 'x-csrf-token': csrf },
      payload: { enabled: false, webhookUrl: '' },
    });
    expect(clearedWebhook.statusCode).toBe(200);
    expect(clearedWebhook.json().lastSentAt).toBeNull();

    // Clearing an already-empty webhook does not record webhookUrl as changed
    const clearAgain = await app.inject({
      method: 'PUT', url: alertsUrl, headers: { cookie, 'x-csrf-token': csrf },
      payload: { webhookUrl: '' },
    });
    expect(clearAgain.statusCode).toBe(200);

    const audits = await testDb.select().from(auditLog).where(eq(auditLog.kind, 'guard.alerts.update'));
    expect(audits.map((a: any) => a.detail)).toEqual([
      { fields: ['intervalMinutes'] },
      { fields: ['enabled'] },
      { fields: ['enabled'] },
      { fields: ['webhookUrl'] },
      { fields: ['enabled', 'webhookUrl'] },
      { fields: [] },
    ]);
    for (const a of audits) {
      expect(JSON.stringify(a)).not.toContain('https://');
    }
  });
});

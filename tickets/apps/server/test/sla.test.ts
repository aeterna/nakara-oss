import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import Fastify from 'fastify';
import { openTestDb } from '@nakara-tickets/db/test-support';
import { auditLog, categories, guilds, tickets } from '@nakara-tickets/db';
import { installSession } from '../src/session.js';
import { clearStaffCache } from '../src/staff.js';
import routes from '../src/routes/index.js';
import type { TicketsConfig } from '../src/config.js';
import { createTestSession } from './helpers/session.js';

describe('SLA staff routes', () => {
  const GUILD_A = '111111111111111111';
  const GUILD_B = '222222222222222222';
  const USER_STAFF = '333333333333333333';
  const ROLE_STAFF = '444444444444444444';
  const USER_OTHER = '555555555555555555';

  const FROM = '2026-01-01T00:00:00Z';
  const TO = '2026-01-10T00:00:00Z';
  const BASE = Date.parse('2026-01-02T00:00:00Z');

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
  let nextNumber: number;

  const settingsUrl = `/api/v1/guilds/${GUILD_A}/sla/settings`;
  const reportUrl = `/api/v1/guilds/${GUILD_A}/sla/report`;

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
    nextNumber = 1;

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

  async function seedCategory(guildId = GUILD_A): Promise<string> {
    const id = randomUUID();
    await testDb.insert(categories).values({
      id,
      guild_id: guildId,
      name: 'Support',
      parent_channel_id: '999999999999999999',
    });
    return id;
  }

  function atMinutes(value: number): Date {
    return new Date(BASE + value * 60_000);
  }

  async function seedTicket(
    categoryId: string,
    overrides: Partial<typeof tickets.$inferInsert> = {}
  ) {
    const [row] = await testDb
      .insert(tickets)
      .values({
        guild_id: GUILD_A,
        category_id: categoryId,
        number: nextNumber++,
        status: 'closed',
        opener_id: 'opener',
        channel_id: `channel-${nextNumber}`,
        created_at: atMinutes(0),
        ...overrides,
      })
      .returning();
    return row;
  }

  it('sla-1: every staff route returns 401 without a session', async () => {
    const requests: Array<{
      method: 'GET' | 'PUT';
      url: string;
      payload?: Record<string, unknown>;
    }> = [
      { method: 'GET', url: settingsUrl },
      { method: 'PUT', url: settingsUrl, payload: { firstResponseMinutes: 30 } },
      { method: 'GET', url: reportUrl },
    ];

    for (const request of requests) {
      const res = await app.inject(request);
      expect(res.statusCode).toBe(401);
      expect(res.json().code).toBe('unauthorized');
    }
  });

  it('sla-2: a non-staff user is refused with 403 on every staff route', async () => {
    const other = await createTestSession(testDb, mockConfig, {
      userId: USER_OTHER,
      username: 'otheruser',
    });

    const requests: Array<{
      method: 'GET' | 'PUT';
      url: string;
      payload?: Record<string, unknown>;
    }> = [
      { method: 'GET', url: settingsUrl },
      { method: 'PUT', url: settingsUrl, payload: { firstResponseMinutes: 30 } },
      { method: 'GET', url: reportUrl },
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

  it('sla-3: settings GET is JSON null, then PUT and GET round trip both key styles', async () => {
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
      payload: { firstResponseMinutes: 30, resolveHours: 12 },
    });
    expect(created.statusCode).toBe(200);
    const createdBody = created.json();
    expect(createdBody).toMatchObject({
      firstResponseMinutes: 30,
      first_response_minutes: 30,
      resolveHours: 12,
      resolve_hours: 12,
    });
    expect(createdBody.updatedAt).toBeTruthy();
    expect(createdBody.updated_at).toBe(createdBody.updatedAt);

    const readBack = await app.inject({
      method: 'GET',
      url: settingsUrl,
      headers: { cookie },
    });
    expect(readBack.statusCode).toBe(200);
    expect(readBack.json()).toMatchObject({
      firstResponseMinutes: 30,
      resolveHours: 12,
    });

    const updated = await app.inject({
      method: 'PUT',
      url: settingsUrl,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { first_response_minutes: 45, resolve_hours: 24 },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      firstResponseMinutes: 45,
      first_response_minutes: 45,
      resolveHours: 24,
      resolve_hours: 24,
    });

    const cleared = await app.inject({
      method: 'PUT',
      url: settingsUrl,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { firstResponseMinutes: null, resolveHours: null },
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toMatchObject({
      firstResponseMinutes: null,
      first_response_minutes: null,
      resolveHours: null,
      resolve_hours: null,
    });
  });

  it('sla-4: settings PUT rejects out-of-range values and accepts the bounds', async () => {
    const invalidPayloads = [
      { firstResponseMinutes: 0 },
      { firstResponseMinutes: 10_081 },
      { first_response_minutes: 0 },
      { first_response_minutes: 10_081 },
      { resolveHours: 0 },
      { resolveHours: 2_161 },
      { resolve_hours: 0 },
      { resolve_hours: 2_161 },
      { firstResponseMinutes: 1.5 },
      { resolveHours: 1.5 },
      { firstResponseMinutes: '30' },
    ];

    for (const payload of invalidPayloads) {
      const res = await app.inject({
        method: 'PUT',
        url: settingsUrl,
        headers: { cookie, 'x-csrf-token': csrf },
        payload,
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('invalid');
    }

    const minimum = await app.inject({
      method: 'PUT',
      url: settingsUrl,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { firstResponseMinutes: 1, resolveHours: 1 },
    });
    expect(minimum.statusCode).toBe(200);
    expect(minimum.json()).toMatchObject({ firstResponseMinutes: 1, resolveHours: 1 });

    const maximum = await app.inject({
      method: 'PUT',
      url: settingsUrl,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { firstResponseMinutes: 10_080, resolveHours: 2_160 },
    });
    expect(maximum.statusCode).toBe(200);
    expect(maximum.json()).toMatchObject({
      firstResponseMinutes: 10_080,
      resolveHours: 2_160,
    });
  });

  it('sla-5: settings PUT writes an sla.update audit row with the changed fields', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: settingsUrl,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { firstResponseMinutes: 30, resolveHours: 12 },
    });
    expect(res.statusCode).toBe(200);

    const audits = await testDb
      .select()
      .from(auditLog)
      .where(eq(auditLog.kind, 'sla.update'));
    expect(audits).toHaveLength(1);
    expect(audits[0].guild_id).toBe(GUILD_A);
    expect(audits[0].actor_id).toBe(USER_STAFF);
    expect(audits[0].target).toBeNull();
    expect([...audits[0].detail.fields].sort()).toEqual([
      'firstResponseMinutes',
      'resolveHours',
    ]);
  });

  it('sla-6: report counts met and breached tickets, and filters by category', async () => {
    const category = await seedCategory(GUILD_A);
    const otherCategory = await seedCategory(GUILD_A);

    // First response and resolve both within target.
    await seedTicket(category, {
      first_response_at: atMinutes(30),
      closed_at: atMinutes(12 * 60),
    });
    // First response and resolve both over target.
    await seedTicket(category, {
      first_response_at: atMinutes(120),
      closed_at: atMinutes(36 * 60),
    });
    // Closed without a first response: breached once closed.
    await seedTicket(category, {
      first_response_at: null,
      closed_at: atMinutes(72 * 60),
    });
    // Exactly on both targets still counts as met.
    await seedTicket(category, {
      first_response_at: atMinutes(60),
      closed_at: atMinutes(24 * 60),
    });
    // Another category in the same guild.
    await seedTicket(otherCategory, {
      first_response_at: atMinutes(10),
      closed_at: atMinutes(60),
    });

    const settings = await app.inject({
      method: 'PUT',
      url: settingsUrl,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { firstResponseMinutes: 60, resolveHours: 24 },
    });
    expect(settings.statusCode).toBe(200);

    const res = await app.inject({
      method: 'GET',
      url: `${reportUrl}?from=${encodeURIComponent(FROM)}&to=${encodeURIComponent(TO)}`,
      headers: { cookie },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.from).toBe(new Date(FROM).toISOString());
    expect(body.to).toBe(new Date(TO).toISOString());
    expect(body.tickets).toBe(5);
    expect(body.firstResponse).toEqual({
      target: 60,
      measured: 4,
      met: 3,
      breached: 2,
      open_breaching: 0,
    });
    expect(body.resolve).toEqual({
      target: 24,
      measured: 5,
      met: 3,
      breached: 2,
      open_breaching: 0,
    });

    const filtered = await app.inject({
      method: 'GET',
      url: `${reportUrl}?from=${encodeURIComponent(FROM)}&to=${encodeURIComponent(TO)}&categoryId=${category}`,
      headers: { cookie },
    });
    expect(filtered.statusCode).toBe(200);
    expect(filtered.json().tickets).toBe(4);
    expect(filtered.json().firstResponse.met).toBe(2);
    expect(filtered.json().firstResponse.breached).toBe(2);
    expect(filtered.json().resolve.met).toBe(2);
    expect(filtered.json().resolve.breached).toBe(2);
  });

  it('sla-7: report validates the RFC 3339 range and its 92 day ceiling', async () => {
    const invalidUrls = [
      `${reportUrl}?from=${encodeURIComponent(FROM)}&to=${encodeURIComponent(FROM)}`,
      `${reportUrl}?from=${encodeURIComponent(TO)}&to=${encodeURIComponent(FROM)}`,
      `${reportUrl}?from=not-a-date&to=${encodeURIComponent(TO)}`,
      `${reportUrl}?from=not-a-date`,
      `${reportUrl}?from=${encodeURIComponent(FROM)}&to=${encodeURIComponent('2026-04-03T00:00:01Z')}`,
    ];

    for (const url of invalidUrls) {
      const res = await app.inject({ method: 'GET', url, headers: { cookie } });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe('invalid');
    }

    const maximum = await app.inject({
      method: 'GET',
      url: `${reportUrl}?from=${encodeURIComponent(FROM)}&to=${encodeURIComponent('2026-04-03T00:00:00Z')}`,
      headers: { cookie },
    });
    expect(maximum.statusCode).toBe(200);

    const recentFrom = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
    const oneSided = await app.inject({
      method: 'GET',
      url: `${reportUrl}?from=${encodeURIComponent(recentFrom)}`,
      headers: { cookie },
    });
    expect(oneSided.statusCode).toBe(200);
    expect(oneSided.json().from).toBe(recentFrom);

    const defaulted = await app.inject({
      method: 'GET',
      url: reportUrl,
      headers: { cookie },
    });
    expect(defaulted.statusCode).toBe(200);
    expect(typeof defaulted.json().from).toBe('string');
    expect(typeof defaulted.json().to).toBe('string');
    expect(Date.parse(defaulted.json().to)).toBeGreaterThan(Date.parse(defaulted.json().from));
  });

  it('sla-8: report rejects a foreign or unknown category with 404', async () => {
    const foreignCategory = await seedCategory(GUILD_B);
    const unknownCategory = randomUUID();

    for (const categoryId of [foreignCategory, unknownCategory]) {
      const res = await app.inject({
        method: 'GET',
        url: `${reportUrl}?from=${encodeURIComponent(FROM)}&to=${encodeURIComponent(TO)}&categoryId=${categoryId}`,
        headers: { cookie },
      });
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe('not_found');
    }
  });
});

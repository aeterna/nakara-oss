import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { sealBytes } from '@nakara-tickets/core';
import { openTestDb } from '@nakara-tickets/db/test-support';
import { auditLog, gameServers, guardAlerts, guilds, pulseEvents } from '@nakara-tickets/db';
import { jobs, guardAlertsJob } from '../src/jobs/index.js';
import type { JobContext } from '../src/worker.js';

const VALID_WEBHOOK =
  'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz0123456789';

describe('guard-alerts job (O8)', () => {
  const GUILD_ID = '100000000000000001';
  const DATA_KEY = Buffer.alloc(32, 3);

  let testEnv: Awaited<ReturnType<typeof openTestDb>>;
  let testDb: any;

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
    await testDb.insert(guilds).values({ guild_id: GUILD_ID, name: 'Test Guild' });
  });

  function sealWebhook(url: string): string {
    return sealBytes(DATA_KEY, Buffer.from(url, 'utf8')).toString('base64');
  }

  function makeCtx(log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() }): JobContext {
    return {
      db: testDb,
      config: { TICKETS_DATA_KEY: DATA_KEY } as any,
      discord: null,
      storage: null,
      log,
    };
  }

  async function seedServer(name: string): Promise<string> {
    const [row] = await testDb
      .insert(gameServers)
      .values({ guild_id: GUILD_ID, name, secret_enc: Buffer.from([0]), confirmed: true })
      .returning();
    return row.id as string;
  }

  it('ga-1: registers in jobs list with 60s interval, sums selected checks, sends digest, and respects interval', async () => {
    expect(jobs).toContain(guardAlertsJob);
    expect(guardAlertsJob.intervalMs).toBe(60_000);

    const serverA = await seedServer('Alpha');
    const serverB = await seedServer('Beta');
    const now = Date.now();

    await testDb.insert(guardAlerts).values({
      guild_id: GUILD_ID,
      enabled: true,
      webhook_enc: sealWebhook(VALID_WEBHOOK),
      checks: ['event', 'money'],
      interval_minutes: 15,
      last_sent_at: null,
    });

    await testDb.insert(pulseEvents).values([
      {
        guild_id: GUILD_ID,
        server_id: serverA,
        type: 'guard_count',
        player_hash: null,
        at: new Date(now - 5 * 60_000),
        received_at: new Date(now - 5 * 60_000),
        data: { check: 'event', n: 3 },
      },
      {
        guild_id: GUILD_ID,
        server_id: serverA,
        type: 'guard_count',
        player_hash: null,
        at: new Date(now - 2 * 60_000),
        received_at: new Date(now - 2 * 60_000),
        data: { check: 'event', n: 4 },
      },
      {
        guild_id: GUILD_ID,
        server_id: serverB,
        type: 'guard_count',
        player_hash: null,
        at: new Date(now - 3 * 60_000),
        received_at: new Date(now - 3 * 60_000),
        data: { check: 'money', n: 2 },
      },
      // Ignored: unselected check
      {
        guild_id: GUILD_ID,
        server_id: serverA,
        type: 'guard_count',
        player_hash: null,
        at: new Date(now - 2 * 60_000),
        received_at: new Date(now - 2 * 60_000),
        data: { check: 'explosion', n: 9 },
      },
      // Ignored: older than interval_minutes (15m) on first run
      {
        guild_id: GUILD_ID,
        server_id: serverA,
        type: 'guard_count',
        player_hash: null,
        at: new Date(now - 20 * 60_000),
        received_at: new Date(now - 20 * 60_000),
        data: { check: 'event', n: 99 },
      },
    ]);

    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204 });
    vi.stubGlobal('fetch', fetchMock);

    await guardAlertsJob.run(makeCtx());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(VALID_WEBHOOK);
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body);
    expect(body.allowed_mentions).toEqual({ parse: [] });
    expect(body.content).toContain('Alpha · event · 7');
    expect(body.content).toContain('Beta · money · 2');
    expect(body.content).not.toContain('explosion');
    expect(body.content).not.toContain('99');

    const [updated] = await testDb.select().from(guardAlerts).where(eq(guardAlerts.guild_id, GUILD_ID));
    expect(updated.last_sent_at).not.toBeNull();

    // Second run immediately after: interval has not passed
    fetchMock.mockClear();
    await guardAlertsJob.run(makeCtx());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ga-2: skips POST when sums are 0 but still moves last_sent_at', async () => {
    const oldSent = new Date(Date.now() - 20 * 60_000);
    await testDb.insert(guardAlerts).values({
      guild_id: GUILD_ID,
      enabled: true,
      webhook_enc: sealWebhook(VALID_WEBHOOK),
      checks: ['event'],
      interval_minutes: 15,
      last_sent_at: oldSent,
    });

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await guardAlertsJob.run(makeCtx());

    expect(fetchMock).not.toHaveBeenCalled();
    const [updated] = await testDb.select().from(guardAlerts).where(eq(guardAlerts.guild_id, GUILD_ID));
    expect(new Date(updated.last_sent_at).getTime()).toBeGreaterThan(oldSent.getTime());
  });

  it('ga-3: 404 or 401 from Discord disables alerts and writes guard.alerts.disabled audit', async () => {
    for (const status of [404, 401]) {
      await testEnv.reset();
      await testDb.insert(guilds).values({ guild_id: GUILD_ID, name: 'Test Guild' });
      const serverId = await seedServer('Alpha');

      await testDb.insert(guardAlerts).values({
        guild_id: GUILD_ID,
        enabled: true,
        webhook_enc: sealWebhook(VALID_WEBHOOK),
        checks: ['event'],
        interval_minutes: 15,
        last_sent_at: null,
      });
      await testDb.insert(pulseEvents).values({
        guild_id: GUILD_ID,
        server_id: serverId,
        type: 'guard_count',
        player_hash: null,
        at: new Date(),
        received_at: new Date(),
        data: { check: 'event', n: 1 },
      });

      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status }));
      await guardAlertsJob.run(makeCtx());

      const [row] = await testDb.select().from(guardAlerts).where(eq(guardAlerts.guild_id, GUILD_ID));
      expect(row.enabled).toBe(false);

      const audits = await testDb.select().from(auditLog).where(eq(auditLog.kind, 'guard.alerts.disabled'));
      expect(audits).toHaveLength(1);
      expect(audits[0].guild_id).toBe(GUILD_ID);
      expect(audits[0].actor_id).toBe('system');
      expect(JSON.stringify(audits[0])).not.toContain(VALID_WEBHOOK);
    }
  });

  it('ga-4: 429 skips this run without disabling or moving last_sent_at', async () => {
    const serverId = await seedServer('Alpha');
    const oldSent = new Date(Date.now() - 20 * 60_000);
    await testDb.insert(guardAlerts).values({
      guild_id: GUILD_ID,
      enabled: true,
      webhook_enc: sealWebhook(VALID_WEBHOOK),
      checks: ['event'],
      interval_minutes: 15,
      last_sent_at: oldSent,
    });
    await testDb.insert(pulseEvents).values({
      guild_id: GUILD_ID,
      server_id: serverId,
      type: 'guard_count',
      player_hash: null,
      at: new Date(),
      received_at: new Date(),
      data: { check: 'event', n: 5 },
    });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 429 }));
    await guardAlertsJob.run(makeCtx());

    const [row] = await testDb.select().from(guardAlerts).where(eq(guardAlerts.guild_id, GUILD_ID));
    expect(row.enabled).toBe(true);
    expect(new Date(row.last_sent_at).getTime()).toBe(oldSent.getTime());
  });

  it('ga-5: truncates message content at 1900 characters with ellipsis', async () => {
    await testDb.insert(guardAlerts).values({
      guild_id: GUILD_ID,
      enabled: true,
      webhook_enc: sealWebhook(VALID_WEBHOOK),
      checks: ['event'],
      interval_minutes: 15,
      last_sent_at: null,
    });

    const serverValues = Array.from({ length: 60 }, (_, i) => ({
      guild_id: GUILD_ID,
      name: `LongServerName-${String(i).padStart(2, '0')}-${'x'.repeat(25)}`,
      secret_enc: Buffer.from([0]),
      confirmed: true,
    }));
    const insertedServers = await testDb.insert(gameServers).values(serverValues).returning();
    await testDb.insert(pulseEvents).values(
      insertedServers.map((s: any) => ({
        guild_id: GUILD_ID,
        server_id: s.id,
        type: 'guard_count',
        player_hash: null,
        at: new Date(),
        received_at: new Date(),
        data: { check: 'event', n: 1 },
      }))
    );

    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 204 });
    vi.stubGlobal('fetch', fetchMock);

    await guardAlertsJob.run(makeCtx());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.content.length).toBe(1900);
    expect(body.content.endsWith('…')).toBe(true);
  });

  it('ga-6: logs warning without webhook URL on other HTTP errors', async () => {
    const serverId = await seedServer('Alpha');
    await testDb.insert(guardAlerts).values({
      guild_id: GUILD_ID,
      enabled: true,
      webhook_enc: sealWebhook(VALID_WEBHOOK),
      checks: ['event'],
      interval_minutes: 15,
      last_sent_at: null,
    });
    await testDb.insert(pulseEvents).values({
      guild_id: GUILD_ID,
      server_id: serverId,
      type: 'guard_count',
      player_hash: null,
      at: new Date(),
      received_at: new Date(),
      data: { check: 'event', n: 2 },
    });

    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500 }));

    await guardAlertsJob.run(makeCtx(log));

    expect(log.warn).toHaveBeenCalled();
    const warnText = log.warn.mock.calls.flat().map(String).join(' ');
    expect(warnText).not.toContain(VALID_WEBHOOK);
  });
});

import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { signBridge, sealBytes } from '@nakara-tickets/core';
import { openTestDb } from '@nakara-tickets/db/test-support';
import * as schema from '@nakara-tickets/db';
import { buildApp } from '../src/app.js';
import { installBridgeAuth } from '../src/bridge/auth.js';
import { jobs, rongroiNoticesJob } from '../src/jobs/index.js';
import { exportGuild } from '../src/privacy.js';
import type { TicketsConfig } from '../src/config.js';
import type { JobContext } from '../src/worker.js';

const KEY = Buffer.alloc(32, 7);
const GUILD_ID = '100000000000000001';
const CHANNEL_ID = '200000000000000002';
const CASE_ID = '0123456789abcdef0123456789abcdef';

describe('rongroi events, notices job, and privacy', () => {
  let env: Awaited<ReturnType<typeof openTestDb>>;
  let db: any;
  let config: TicketsConfig;
  let seq = 0;

  beforeAll(async () => { env = await openTestDb(); db = env.db; });
  afterAll(async () => { await env.close(); });
  beforeEach(async () => {
    await env.reset();
    config = {
      ROLE: 'all', PORT: 8080, DATABASE_URL: 'postgres://test', TICKETS_DATA_KEY: KEY,
      DISCORD_TOKEN: 't', DISCORD_APP_ID: '123456789012345678', DISCORD_CLIENT_SECRET: 's',
      PUBLIC_ORIGIN: 'http://localhost:8080', ALLOWED_GUILD_IDS: [GUILD_ID], STORAGE_DIR: '/data/files',
    };
    await db.insert(schema.guilds).values({ guild_id: GUILD_ID, name: 'Test Guild' });
    await db.insert(schema.guildSettings).values({ guild_id: GUILD_ID, locale: 'en' });
  });

  const makeApp = () => {
    const app = buildApp({ db, config });
    installBridgeAuth(app, { db, dataKey: KEY });
    return app;
  };

  async function seedServer() {
    const secret = Buffer.alloc(32, 9);
    const [row] = await db.insert(schema.gameServers)
      .values({ guild_id: GUILD_ID, name: 'Main', secret_enc: sealBytes(KEY, secret), confirmed: true })
      .returning();
    return { id: row.id as string, secret };
  }

  function postEvents(app: any, srv: { id: string; secret: Buffer }, events: any[]) {
    const timestamp = Math.floor(Date.now() / 1000);
    const nonce = `nonce-rr-${String(++seq).padStart(12, '0')}`;
    const payload = JSON.stringify({ kind: 'rongroi', events });
    const signature = signBridge(srv.secret, { timestamp, nonce, method: 'POST', pathWithQuery: '/bridge/v1/events', body: payload });
    return app.inject({
      method: 'POST',
      url: '/bridge/v1/events',
      headers: {
        'content-type': 'application/json', 'x-tickets-server': srv.id,
        'x-tickets-timestamp': String(timestamp), 'x-tickets-nonce': nonce,
        'x-tickets-signature': signature, 'x-tickets-protocol': '1',
      },
      payload,
    });
  }

  it('validates fields strictly and rejects unknown keys and bad fields', async () => {
    const app = makeApp();
    const srv = await seedServer();
    const now = Math.floor(Date.now() / 1000);
    const ok = { type: 'opened', caseId: CASE_ID, openedBy: 'staff:12', at: now, expiresAt: now + 300, retentionDays: 30 };

    for (const ev of [
      { ...ok, extra: 1 }, { ...ok, caseId: 'bad' }, { ...ok, openedBy: 'player:12' },
      { ...ok, retentionDays: 0 }, { ...ok, retentionDays: 366 }, { ...ok, reason: 'x'.repeat(201) },
      { type: 'submitted', caseId: CASE_ID, at: now, found: -1, notFound: 0, unmeasured: 0, declined: 0, retentionDays: 30 },
      { type: 'unknown', caseId: CASE_ID, at: now, retentionDays: 30 },
    ]) {
      const res = await postEvents(app, srv, [ev]);
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('invalid');
    }
  });

  it('drops events when guild has no rongroi_channel_id', async () => {
    const app = makeApp();
    const srv = await seedServer();
    const now = Math.floor(Date.now() / 1000);
    const res = await postEvents(app, srv, [
      { type: 'opened', caseId: CASE_ID, openedBy: 'staff:1', at: now, expiresAt: now + 60, retentionDays: 30 },
    ]);
    expect(res.statusCode).toBe(200);
    expect(await db.select().from(schema.rongroiCases)).toHaveLength(0);
  });

  it('upserts opened -> submitted, posts once then edits, deletes expired, and handles privacy', async () => {
    expect(jobs).toContain(rongroiNoticesJob);
    expect(rongroiNoticesJob.intervalMs).toBe(15_000);

    await db.update(schema.guildSettings).set({ rongroi_channel_id: CHANNEL_ID }).where(eq(schema.guildSettings.guild_id, GUILD_ID));
    const app = makeApp();
    const srv = await seedServer();
    const now = Math.floor(Date.now() / 1000);

    expect((await postEvents(app, srv, [
      { type: 'opened', caseId: CASE_ID, openedBy: 'staff:42', reason: 'check', at: now - 10, expiresAt: now + 300, retentionDays: 30 },
    ])).statusCode).toBe(200);

    const sendMessage = vi.fn().mockResolvedValue({ id: 'msg-1' });
    const editMessage = vi.fn().mockResolvedValue({ id: 'msg-1' });
    const ctx: JobContext = { db, config, discord: { sendMessage, editMessage } as any, storage: null, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };

    await rongroiNoticesJob.run(ctx);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(editMessage).not.toHaveBeenCalled();
    const firstText: string = sendMessage.mock.calls[0][1].content;
    expect(firstText).toContain('01234567');
    expect(firstText).toContain('staff:42');
    expect(firstText).toContain('Open the full case in game with /rongroi');
    expect(firstText).not.toMatch(/\b(clean|cheating|safe|suspicious|score)\b/i);

    expect((await postEvents(app, srv, [
      { type: 'submitted', caseId: CASE_ID, at: now, found: 1, notFound: 2, unmeasured: 3, declined: 4, retentionDays: 30 },
    ])).statusCode).toBe(200);
    const rows = await db.select().from(schema.rongroiCases);
    expect(rows).toHaveLength(1);
    expect(rows[0].notice_state).toBe('pending');

    await rongroiNoticesJob.run(ctx);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(editMessage).toHaveBeenCalledTimes(1);
    expect(editMessage.mock.calls[0][1]).toBe('msg-1');
    expect(editMessage.mock.calls[0][2].content).toContain('Found: 1');

    await db.insert(schema.rongroiCases).values({
      guild_id: GUILD_ID, game_server_id: srv.id, case_id: 'f'.repeat(32), short_code: 'ffffffff',
      retention_days: 90, last_event_at: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000), notice_state: 'posted',
    });
    await rongroiNoticesJob.run(ctx);
    expect(await db.select().from(schema.rongroiCases)).toHaveLength(1);

    const exported = await exportGuild(db, KEY, GUILD_ID);
    expect(exported.rongroi_cases).toHaveLength(1);
    await db.delete(schema.guilds).where(eq(schema.guilds.guild_id, GUILD_ID));
    expect(await db.select().from(schema.rongroiCases)).toHaveLength(0);
  });
});

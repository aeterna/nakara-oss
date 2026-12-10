import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { signBridge, sealBytes } from '@nakara-tickets/core';
import { openTestDb } from '@nakara-tickets/db/test-support';
import * as schema from '@nakara-tickets/db';
import { buildApp } from '../src/app.js';
import { installBridgeAuth } from '../src/bridge/auth.js';
import { jobs, rongroiNoticesJob } from '../src/jobs/index.js';
import { DiscordRestError } from '../src/discord-rest.js';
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
    const now = Date.now();
    const ok = { type: 'opened', caseId: CASE_ID, openedBy: 'staff:12', at: now, expiresAt: now + 300_000, retentionDays: 30 };
    const okSub = { type: 'submitted', caseId: CASE_ID, at: now, found: 0, notFound: 0, unmeasured: 0, declined: false, retentionDays: 30 };

    for (const ev of [
      { ...ok, extra: 1 }, { ...ok, caseId: 'bad' }, { ...ok, openedBy: 'player:12' },
      { ...ok, retentionDays: 0 }, { ...ok, retentionDays: 366 }, { ...ok, reason: 'x'.repeat(201) },
      { ...ok, at: -1 }, { ...ok, at: 253402300800000 }, { ...ok, at: 1.5 },
      { ...ok, expiresAt: -1 }, { ...ok, expiresAt: 253402300800000 }, { ...ok, expiresAt: 1.5 },
      { ...okSub, found: -1 }, { ...okSub, declined: 0 },
      { ...ok, type: 'unknown' },
    ]) {
      const res = await postEvents(app, srv, [ev]);
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe('invalid');
    }

    for (const field of ['at', 'expiresAt']) {
      const res = await postEvents(app, srv, [{ ...ok, [field]: 253402300800000 }]);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid', field });
    }

    await db.update(schema.guildSettings).set({ rongroi_channel_id: CHANNEL_ID }).where(eq(schema.guildSettings.guild_id, GUILD_ID));
    expect((await postEvents(app, srv, [
      { ...ok, at: 0, expiresAt: 253402300799999 },
    ])).statusCode).toBe(200);
  });

  it('drops events when guild has no rongroi_channel_id', async () => {
    const app = makeApp();
    const srv = await seedServer();
    const now = Date.now();
    const res = await postEvents(app, srv, [
      { type: 'opened', caseId: CASE_ID, openedBy: 'staff:1', at: now, expiresAt: now + 60_000, retentionDays: 30 },
    ]);
    expect(res.statusCode).toBe(200);
    expect(await db.select().from(schema.rongroiCases)).toHaveLength(0);
  });

  it('stores ms timestamps accurately and clamps far-future last_event_at to now', async () => {
    await db.update(schema.guildSettings).set({ rongroi_channel_id: CHANNEL_ID }).where(eq(schema.guildSettings.guild_id, GUILD_ID));
    const app = makeApp();
    const srv = await seedServer();
    const exactMs = Date.now() - 5_000;
    const futureMs = Date.now() + 365 * 24 * 60 * 60 * 1000;

    const before = Date.now();
    expect((await postEvents(app, srv, [
      { type: 'opened', caseId: CASE_ID, openedBy: 'staff:1', at: exactMs, expiresAt: exactMs + 60_000, retentionDays: 30 },
    ])).statusCode).toBe(200);
    const [row1] = await db.select().from(schema.rongroiCases);
    expect(row1.opened_at.getTime()).toBe(exactMs);
    expect(row1.expires_at.getTime()).toBe(exactMs + 60_000);

    const futureCaseId = 'a'.repeat(32);
    expect((await postEvents(app, srv, [
      { type: 'opened', caseId: futureCaseId, openedBy: 'staff:2', at: futureMs, expiresAt: futureMs + 60_000, retentionDays: 30 },
    ])).statusCode).toBe(200);
    const after = Date.now();
    const [row2] = await db.select().from(schema.rongroiCases).where(eq(schema.rongroiCases.case_id, futureCaseId));
    expect(row2.opened_at.getTime()).toBe(futureMs);
    expect(row2.last_event_at.getTime()).toBeGreaterThanOrEqual(before);
    expect(row2.last_event_at.getTime()).toBeLessThanOrEqual(after);
  });

  it('upserts opened -> submitted, posts once then edits, deletes expired, and handles privacy', async () => {
    expect(jobs).toContain(rongroiNoticesJob);
    expect(rongroiNoticesJob.intervalMs).toBe(15_000);

    await db.update(schema.guildSettings).set({ rongroi_channel_id: CHANNEL_ID }).where(eq(schema.guildSettings.guild_id, GUILD_ID));
    const app = makeApp();
    const srv = await seedServer();
    const now = Date.now();

    expect((await postEvents(app, srv, [
      { type: 'opened', caseId: CASE_ID, openedBy: 'staff:42', reason: 'check', at: now - 10_000, expiresAt: now + 300_000, retentionDays: 30 },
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

    expect((await postEvents(app, srv, [
      { type: 'submitted', caseId: CASE_ID, at: now, found: 1, notFound: 2, unmeasured: 3, declined: true, retentionDays: 30 },
    ])).statusCode).toBe(200);
    const rows = await db.select().from(schema.rongroiCases);
    expect(rows).toHaveLength(1);
    expect(rows[0].notice_state).toBe('pending');
    expect(rows[0].declined).toBe(true);

    await rongroiNoticesJob.run(ctx);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(editMessage).toHaveBeenCalledTimes(1);
    expect(editMessage.mock.calls[0][1]).toBe('msg-1');
    expect(editMessage.mock.calls[0][2].content).toContain('Evidence — Found: 1 · Not found: 2 · Unmeasured: 3 · Declined: yes');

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

  it('formats evidence wording without verdict terms in both th and en', () => {
    const sample = {
      short_code: '01234567',
      opened_by: 'staff:42',
      opened_at: new Date('2026-12-10T00:00:00.000Z'),
      reason: null,
      submitted_at: new Date('2026-12-10T00:05:00.000Z'),
      found: 2,
      not_found: 1,
      unmeasured: 0,
      declined: false,
    };
    const forbidden = /(clean|cheat|safe|suspicious|score|สะอาด|โกง|ปลอดภัย|น่าสงสัย|คะแนน)/i;

    const thText = schema.formatRongroiCaseNotice(sample, 'th');
    expect(thText).toContain('หลักฐาน — พบ: 2 · ไม่พบ: 1 · วัดไม่ได้: 0 · ปฏิเสธ: ไม่');
    expect(thText).not.toMatch(forbidden);
    expect(schema.formatRongroiCaseNotice({ ...sample, declined: true }, 'th')).toContain('ปฏิเสธ: ใช่');

    const enText = schema.formatRongroiCaseNotice(sample, 'en');
    expect(enText).toContain('Evidence — Found: 2 · Not found: 1 · Unmeasured: 0 · Declined: no');
    expect(enText).not.toMatch(forbidden);
    expect(schema.formatRongroiCaseNotice({ ...sample, declined: true }, 'en')).toContain('Declined: yes');

    const multilineReason = schema.formatRongroiCaseNotice(
      { ...sample, reason: 'check\tnow\nEvidence — `override`' },
      'en',
    );
    expect(multilineReason).toContain('Reason: check now Evidence — override');
    expect(multilineReason).not.toContain('\nEvidence — override');
  });

  it('skips pending and posting rows during purge until min(retention_days, 30) + 1 days', async () => {
    const srv = await seedServer();
    const now = new Date('2026-12-10T12:00:00.000Z');
    const dayMs = 24 * 60 * 60 * 1000;
    const hourMs = 60 * 60 * 1000;

    await db.insert(schema.rongroiCases).values([
      {
        guild_id: GUILD_ID, game_server_id: srv.id, case_id: '1'.repeat(32), short_code: '11111111',
        retention_days: 30, last_event_at: new Date(now.getTime() - 30 * dayMs - hourMs), notice_state: 'posted',
      },
      {
        guild_id: GUILD_ID, game_server_id: srv.id, case_id: '2'.repeat(32), short_code: '22222222',
        retention_days: 30, last_event_at: new Date(now.getTime() - 30 * dayMs - hourMs), notice_state: 'pending',
      },
      {
        guild_id: GUILD_ID, game_server_id: srv.id, case_id: '3'.repeat(32), short_code: '33333333',
        retention_days: 30, last_event_at: new Date(now.getTime() - 30 * dayMs - hourMs), notice_state: 'posting',
      },
      {
        guild_id: GUILD_ID, game_server_id: srv.id, case_id: '4'.repeat(32), short_code: '44444444',
        retention_days: 30, last_event_at: new Date(now.getTime() - 31 * dayMs - hourMs), notice_state: 'pending',
      },
      {
        guild_id: GUILD_ID, game_server_id: srv.id, case_id: '5'.repeat(32), short_code: '55555555',
        retention_days: 90, last_event_at: new Date(now.getTime() - 30 * dayMs - hourMs), notice_state: 'pending',
      },
      {
        guild_id: GUILD_ID, game_server_id: srv.id, case_id: '6'.repeat(32), short_code: '66666666',
        retention_days: 90, last_event_at: new Date(now.getTime() - 31 * dayMs - hourMs), notice_state: 'pending',
      },
    ]);

    const purged = await schema.purgeExpiredRongroiCases(db, now);
    expect(purged).toBe(3);
    const remaining = await db.select().from(schema.rongroiCases);
    expect(remaining.map((r: any) => r.short_code).sort()).toEqual(['22222222', '33333333', '55555555']);
  });

  it('handles notice job race: keeps pending when event arrives mid-send and recovers stale posting', async () => {
    await db.update(schema.guildSettings).set({ rongroi_channel_id: CHANNEL_ID }).where(eq(schema.guildSettings.guild_id, GUILD_ID));
    const srv = await seedServer();
    const now = Date.now();
    await schema.storeRongroiEvents(db, GUILD_ID, srv.id, [
      { type: 'opened', caseId: CASE_ID, openedBy: 'staff:1', at: now - 5_000, expiresAt: now + 60_000, retentionDays: 30 },
    ]);

    const sendMessage = vi.fn().mockImplementation(async () => {
      await schema.storeRongroiEvents(db, GUILD_ID, srv.id, [
        { type: 'submitted', caseId: CASE_ID, at: now, found: 3, notFound: 0, unmeasured: 0, declined: false, retentionDays: 30 },
      ]);
      return { id: 'msg-race' };
    });
    const editMessage = vi.fn().mockResolvedValue({ id: 'msg-race' });
    const ctx: JobContext = { db, config, discord: { sendMessage, editMessage } as any, storage: null, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };

    await rongroiNoticesJob.run(ctx);
    expect(sendMessage).toHaveBeenCalledTimes(1);
    const [afterFirst] = await db.select().from(schema.rongroiCases);
    expect(afterFirst.notice_state).toBe('pending');
    expect(afterFirst.notice_message_id).toBe('msg-race');

    await rongroiNoticesJob.run(ctx);
    expect(editMessage).toHaveBeenCalledTimes(1);
    expect(editMessage.mock.calls[0][1]).toBe('msg-race');
    expect(editMessage.mock.calls[0][2].content).toContain('Found: 3');
    const [afterSecond] = await db.select().from(schema.rongroiCases);
    expect(afterSecond.notice_state).toBe('posted');

    const staleId = 'b'.repeat(32);
    await db.insert(schema.rongroiCases).values({
      guild_id: GUILD_ID, game_server_id: srv.id, case_id: staleId, short_code: 'bbbbbbbb',
      opened_by: 'staff:9', opened_at: new Date(now), last_event_at: new Date(now),
      notice_state: 'posting', notice_claimed_at: new Date(now - 6 * 60 * 1000),
    });
    await rongroiNoticesJob.run(ctx);
    expect(sendMessage).toHaveBeenCalledTimes(2);
    const [recovered] = await db.select().from(schema.rongroiCases).where(eq(schema.rongroiCases.case_id, staleId));
    expect(recovered.notice_state).toBe('posted');
  });

  it('keeps row pending with failures 0 when an event arrives between claim and failed send', async () => {
    await db.update(schema.guildSettings).set({ rongroi_channel_id: CHANNEL_ID }).where(eq(schema.guildSettings.guild_id, GUILD_ID));
    const srv = await seedServer();
    const now = Date.now();
    await schema.storeRongroiEvents(db, GUILD_ID, srv.id, [
      { type: 'opened', caseId: CASE_ID, openedBy: 'staff:1', at: now - 5_000, expiresAt: now + 60_000, retentionDays: 30 },
    ]);

    const sendMessage = vi.fn().mockImplementationOnce(async () => {
      await schema.storeRongroiEvents(db, GUILD_ID, srv.id, [
        { type: 'submitted', caseId: CASE_ID, at: now, found: 2, notFound: 1, unmeasured: 0, declined: false, retentionDays: 30 },
      ]);
      throw new DiscordRestError(500, 'Internal Error');
    });
    const editMessage = vi.fn().mockResolvedValue({ id: 'msg-1' });
    const ctx: JobContext = { db, config, discord: { sendMessage, editMessage } as any, storage: null, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };

    await rongroiNoticesJob.run(ctx);
    const [afterFail] = await db.select().from(schema.rongroiCases);
    expect(afterFail.notice_state).toBe('pending');
    expect(afterFail.notice_failures).toBe(0);
    expect(afterFail.notice_next_attempt_at).toBeNull();
    expect(afterFail.notice_claimed_at).toBeNull();
    expect(afterFail.submitted_at).not.toBeNull();

    sendMessage.mockResolvedValueOnce({ id: 'msg-ok' });
    await rongroiNoticesJob.run(ctx);
    const [afterOk] = await db.select().from(schema.rongroiCases);
    expect(afterOk.notice_state).toBe('posted');
    expect(afterOk.notice_message_id).toBe('msg-ok');
  });

  it('handles channel change, 404/403 edit fallback, backoff window, and stops retrying after 10 failures', async () => {
    await db.update(schema.guildSettings).set({ rongroi_channel_id: CHANNEL_ID }).where(eq(schema.guildSettings.guild_id, GUILD_ID));
    const srv = await seedServer();
    const now = Date.now();
    await schema.storeRongroiEvents(db, GUILD_ID, srv.id, [
      { type: 'opened', caseId: CASE_ID, openedBy: 'staff:1', at: now - 5_000, expiresAt: now + 60_000, retentionDays: 30 },
    ]);

    const sendMessage = vi.fn().mockResolvedValue({ id: 'msg-1' });
    const editMessage = vi.fn().mockResolvedValue({ id: 'msg-1' });
    const ctx: JobContext = { db, config, discord: { sendMessage, editMessage } as any, storage: null, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };

    // Initial post records notice_channel_id
    await rongroiNoticesJob.run(ctx);
    expect(sendMessage).toHaveBeenCalledTimes(1);

    // Channel changed -> posts new message in new channel
    const NEW_CHANNEL = '300000000000000003';
    await db.update(schema.guildSettings).set({ rongroi_channel_id: NEW_CHANNEL }).where(eq(schema.guildSettings.guild_id, GUILD_ID));
    await schema.storeRongroiEvents(db, GUILD_ID, srv.id, [
      { type: 'submitted', caseId: CASE_ID, at: now - 2_000, found: 1, notFound: 0, unmeasured: 0, declined: false, retentionDays: 30 },
    ]);
    sendMessage.mockResolvedValueOnce({ id: 'msg-2' });
    await rongroiNoticesJob.run(ctx);
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(sendMessage.mock.calls[1][0]).toBe(NEW_CHANNEL);
    expect(editMessage).not.toHaveBeenCalled();

    // 404 on edit -> clears notice_message_id and posts again on same tick
    editMessage.mockRejectedValueOnce(new DiscordRestError(404, 'Unknown Message'));
    sendMessage.mockResolvedValueOnce({ id: 'msg-3' });
    await schema.storeRongroiEvents(db, GUILD_ID, srv.id, [
      { type: 'submitted', caseId: CASE_ID, at: now - 1_000, found: 2, notFound: 0, unmeasured: 0, declined: false, retentionDays: 30 },
    ]);
    await rongroiNoticesJob.run(ctx);
    expect(editMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledTimes(3);
    const [after404] = await db.select().from(schema.rongroiCases);
    expect(after404.notice_message_id).toBe('msg-3');
    expect(after404.notice_state).toBe('posted');

    // 403 on edit -> clears notice_message_id and posts again on same tick
    editMessage.mockRejectedValueOnce(new DiscordRestError(403, 'Missing Access'));
    sendMessage.mockResolvedValueOnce({ id: 'msg-4' });
    await schema.storeRongroiEvents(db, GUILD_ID, srv.id, [
      { type: 'submitted', caseId: CASE_ID, at: now, found: 3, notFound: 0, unmeasured: 0, declined: false, retentionDays: 30 },
    ]);
    await rongroiNoticesJob.run(ctx);
    expect(editMessage).toHaveBeenCalledTimes(2);
    expect(sendMessage).toHaveBeenCalledTimes(4);

    // Other failure (500) -> exponential backoff up to 1h; at 10 sets notice_state='failed' and stops retrying
    const failCaseId = 'c'.repeat(32);
    await schema.storeRongroiEvents(db, GUILD_ID, srv.id, [
      { type: 'opened', caseId: failCaseId, openedBy: 'staff:5', at: now, expiresAt: now + 60_000, retentionDays: 30 },
    ]);
    sendMessage.mockRejectedValue(new DiscordRestError(500, 'Internal Error'));

    const beforeFirst = Date.now();
    await rongroiNoticesJob.run(ctx);
    const afterFirstFail = Date.now();
    const [firstFailRow] = await db.select().from(schema.rongroiCases).where(eq(schema.rongroiCases.case_id, failCaseId));
    expect(firstFailRow.notice_failures).toBe(1);
    expect(firstFailRow.notice_state).toBe('pending');
    expect(firstFailRow.notice_next_attempt_at.getTime()).toBeGreaterThanOrEqual(beforeFirst + 15_000);
    expect(firstFailRow.notice_next_attempt_at.getTime()).toBeLessThanOrEqual(afterFirstFail + 15_000);

    // Immediate re-run is skipped because notice_next_attempt_at is in the future
    const callsAfterFirst = sendMessage.mock.calls.length;
    await rongroiNoticesJob.run(ctx);
    expect(sendMessage).toHaveBeenCalledTimes(callsAfterFirst);

    for (let i = 2; i <= 10; i++) {
      await db
        .update(schema.rongroiCases)
        .set({ notice_next_attempt_at: new Date(Date.now() - 1000) })
        .where(eq(schema.rongroiCases.case_id, failCaseId));
      const beforeRun = Date.now();
      await rongroiNoticesJob.run(ctx);
      const afterRun = Date.now();
      const [row] = await db.select().from(schema.rongroiCases).where(eq(schema.rongroiCases.case_id, failCaseId));
      expect(row.notice_failures).toBe(i);
      if (i < 10) {
        expect(row.notice_state).toBe('pending');
        const expectedDelay = Math.min(15_000 * 2 ** (i - 1), 3_600_000);
        expect(row.notice_next_attempt_at.getTime()).toBeGreaterThanOrEqual(beforeRun + expectedDelay);
        expect(row.notice_next_attempt_at.getTime()).toBeLessThanOrEqual(afterRun + expectedDelay);
      } else {
        expect(row.notice_state).toBe('failed');
        expect(row.notice_next_attempt_at).toBeNull();
      }
    }
    const callsAt10 = sendMessage.mock.calls.length;
    await rongroiNoticesJob.run(ctx);
    expect(sendMessage).toHaveBeenCalledTimes(callsAt10);
  });

  it('resets failed rongroi cases to pending when settings PUT changes rongroiChannelId', async () => {
    const OTHER_GUILD_ID = '900000000000000009';
    await db.insert(schema.guilds).values({ guild_id: OTHER_GUILD_ID, name: 'Other Guild' });
    await db.insert(schema.guildSettings).values({ guild_id: OTHER_GUILD_ID, locale: 'en', rongroi_channel_id: CHANNEL_ID });
    await db.update(schema.guildSettings).set({ rongroi_channel_id: CHANNEL_ID }).where(eq(schema.guildSettings.guild_id, GUILD_ID));

    const srv = await seedServer();
    const [otherSrv] = await db.insert(schema.gameServers)
      .values({ guild_id: OTHER_GUILD_ID, name: 'Other', secret_enc: sealBytes(KEY, Buffer.alloc(32, 8)), confirmed: true })
      .returning();

    const now = new Date();
    const failedCaseId = 'd'.repeat(32);
    const postedCaseId = 'e'.repeat(32);
    const otherFailedCaseId = 'f'.repeat(32);
    await db.insert(schema.rongroiCases).values([
      {
        guild_id: GUILD_ID, game_server_id: srv.id, case_id: failedCaseId, short_code: 'dddddddd',
        last_event_at: now, notice_state: 'failed', notice_failures: 10, notice_next_attempt_at: new Date(now.getTime() + 60_000),
      },
      {
        guild_id: GUILD_ID, game_server_id: srv.id, case_id: postedCaseId, short_code: 'eeeeeeee',
        last_event_at: now, notice_state: 'posted', notice_failures: 0,
      },
      {
        guild_id: OTHER_GUILD_ID, game_server_id: otherSrv.id, case_id: otherFailedCaseId, short_code: 'ffffffff',
        last_event_at: now, notice_state: 'failed', notice_failures: 10,
      },
    ]);

    const app = buildApp({ db, config });
    app.decorate('requireStaff', async (req: any) => {
      req.guildId = req.params.guildId;
      req.user = { id: 'staff-1' };
    });

    // Unchanged rongroiChannelId does not reset failed rows
    const unchangedRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/guilds/${GUILD_ID}/settings`,
      payload: { locale: 'en', retentionDays: 90, logChannelId: null, ratingDm: false, rongroiChannelId: CHANNEL_ID },
    });
    expect(unchangedRes.statusCode).toBe(200);
    const [stillFailed] = await db.select().from(schema.rongroiCases).where(eq(schema.rongroiCases.case_id, failedCaseId));
    expect(stillFailed.notice_state).toBe('failed');
    expect(stillFailed.notice_failures).toBe(10);

    // Changed rongroiChannelId resets failed rows in this guild only
    const changedRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/guilds/${GUILD_ID}/settings`,
      payload: { locale: 'en', retentionDays: 90, logChannelId: null, ratingDm: false, rongroiChannelId: '300000000000000003' },
    });
    expect(changedRes.statusCode).toBe(200);

    const [resetRow] = await db.select().from(schema.rongroiCases).where(eq(schema.rongroiCases.case_id, failedCaseId));
    expect(resetRow.notice_state).toBe('pending');
    expect(resetRow.notice_failures).toBe(0);
    expect(resetRow.notice_next_attempt_at).toBeNull();

    const [postedRow] = await db.select().from(schema.rongroiCases).where(eq(schema.rongroiCases.case_id, postedCaseId));
    expect(postedRow.notice_state).toBe('posted');

    const [otherRow] = await db.select().from(schema.rongroiCases).where(eq(schema.rongroiCases.case_id, otherFailedCaseId));
    expect(otherRow.notice_state).toBe('failed');
  });
});

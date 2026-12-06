import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import * as schema from '@nakara-tickets/db';
import { signBridge, sealBytes } from '@nakara-tickets/core';
import { openTestDb } from '@nakara-tickets/db/test-support';
import { buildApp } from '../src/app.js';
import { installBridgeAuth } from '../src/bridge/auth.js';
import type { TicketsConfig } from '../src/config.js';

describe('bridge gate result acceptance tests (g3r)', () => {
  let testEnv: Awaited<ReturnType<typeof openTestDb>>;
  let db: any;
  let config: TicketsConfig;
  const dataKey = Buffer.alloc(32, 9);
  const guildId = '123456789012345678';
  const discordId = '111122223333444455';
  const identifier = `discord:${discordId}`;
  let serverId: string;
  let rawSecret: string;
  let applicationId: string;
  let actionId: string;

  beforeAll(async () => {
    testEnv = await openTestDb();
    db = testEnv.db;
  });

  beforeEach(async () => {
    await testEnv.reset();

    config = {
      ROLE: 'all',
      PORT: 8080,
      DATABASE_URL: 'postgres://test',
      TICKETS_DATA_KEY: dataKey,
      DISCORD_TOKEN: 'test-token',
      DISCORD_APP_ID: '123456789012345678',
      DISCORD_CLIENT_SECRET: 'test-secret',
      PUBLIC_ORIGIN: 'http://localhost:8080',
      ALLOWED_GUILD_IDS: [guildId],
      STORAGE_DIR: '/data/files',
    };

    await db.insert(schema.guilds).values({
      guild_id: guildId,
      name: 'Test Guild',
    });

    rawSecret = randomBytes(32).toString('base64url');
    const secretEnc = sealBytes(dataKey, Buffer.from(rawSecret, 'base64url'));

    const [server] = await db
      .insert(schema.gameServers)
      .values({
        guild_id: guildId,
        name: 'Game Server 1',
        secret_enc: secretEnc,
        confirmed: true,
      })
      .returning();
    serverId = server.id;

    const [application] = await db
      .insert(schema.gateApplications)
      .values({
        guild_id: guildId,
        user_id: discordId,
        status: 'approved',
        answers_enc: Buffer.from([0]),
        consent_version: 1,
        consent_at: new Date(),
        under_20: false,
        reviewed_by: 'staff',
        reviewed_at: new Date(),
      })
      .returning();
    applicationId = application.id;

    const [action] = await db
      .insert(schema.gameActions)
      .values({
        guild_id: guildId,
        ticket_id: null,
        application_id: application.id,
        server_id: server.id,
        action: 'gate.approve',
        params: { identifier },
        status: 'leased',
        requested_by: 'staff',
        expires_at: new Date(Date.now() + 60 * 1000),
      })
      .returning();
    actionId = action.id;
  });

  afterAll(async () => {
    await testEnv.close();
  });

  function createTestApp(discordMock?: any) {
    const app = buildApp({ db, config, discord: discordMock });
    installBridgeAuth(app, { db, dataKey: config.TICKETS_DATA_KEY });
    return app;
  }

  it('(g3r) an ok gate.approve result appends the identifier and posts no Discord line', async () => {
    const discordMock = {
      sendMessage: vi.fn(),
      editMessage: vi.fn(),
      deleteMessage: vi.fn(),
      createDM: vi.fn(),
    };

    const app = createTestApp(discordMock);

    const nowSec = Math.floor(Date.now() / 1000);
    const nonce = 'nonce-test-g3r-gate-ok';
    const pathWithQuery = `/bridge/v1/actions/${actionId}/result`;
    const payload = JSON.stringify({ ok: true, code: 'done', data: { identifier } });
    const sig = signBridge(Buffer.from(rawSecret, 'base64url'), {
      timestamp: nowSec,
      nonce,
      method: 'POST',
      pathWithQuery,
      body: payload,
    });

    const res = await app.inject({
      method: 'POST',
      url: pathWithQuery,
      headers: {
        'content-type': 'application/json',
        'x-tickets-server': serverId,
        'x-tickets-timestamp': String(nowSec),
        'x-tickets-nonce': nonce,
        'x-tickets-signature': sig,
        'x-tickets-protocol': '1',
      },
      payload,
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });

    const [stored] = await db
      .select()
      .from(schema.gateApplications)
      .where(eq(schema.gateApplications.id, applicationId));
    expect(stored.approved_identifiers).toEqual([identifier]);

    expect(discordMock.sendMessage).not.toHaveBeenCalled();
  });
});

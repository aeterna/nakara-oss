import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { openTestDb, type TestDbHandle } from '@nakara-tickets/db/test-support';
import * as schema from '@nakara-tickets/db';
import { buildApp } from '../src/app.js';
import type { TicketsConfig } from '../src/config.js';
import { sha256hex, normalizePairCode } from '../src/bridge/pair-code.js';
import type { FastifyInstance } from 'fastify';

describe('audit writes for remaining config routes (KA2)', () => {
  const GUILD_A = '111111111111111111';
  const GUILD_B = '222222222222222222';
  const USER_STAFF = '333333333333333333';
  const CHANNEL_ID = '555555555555555555';
  const BLOCKED_USER = '999999999999999999';

  let testEnv: TestDbHandle;
  let app: FastifyInstance;
  let panelCategoryId: string;

  const config: TicketsConfig = {
    ROLE: 'all',
    PORT: 8080,
    DATABASE_URL: 'postgres://test',
    TICKETS_DATA_KEY: Buffer.alloc(32, 11),
    DISCORD_TOKEN: 'test-token',
    DISCORD_APP_ID: '123456789012345678',
    DISCORD_CLIENT_SECRET: 'test-secret',
    PUBLIC_ORIGIN: 'http://localhost:8080',
    ALLOWED_GUILD_IDS: [GUILD_A, GUILD_B],
    STORAGE_DIR: '/data/files',
  };

  const panelPayload = () => ({
    channelId: CHANNEL_ID,
    embed: { title: 'Support Panel' },
    buttons: [{ categoryId: panelCategoryId, label: 'Support' }],
  });

  beforeAll(async () => {
    testEnv = await openTestDb();
    app = buildApp({
      db: testEnv.db,
      config,
      discord: {
        sendMessage: async () => ({ id: 'discord-msg-new' }),
        editMessage: async () => ({ id: 'discord-msg-edited' }),
        deleteMessage: async () => undefined,
        createDM: async () => ({ id: 'discord-dm' }),
        getChannel: async (channelId: string) => ({ id: channelId, guild_id: GUILD_A, type: 0 }),
      } as any,
    });
    app.decorate('requireStaff', async (req: any) => {
      req.guildId = req.params?.guildId ?? GUILD_A;
      req.user = { id: USER_STAFF, username: 'staffuser', avatar: null };
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await testEnv.close();
  });

  beforeEach(async () => {
    await testEnv.reset();
    await testEnv.db.insert(schema.guilds).values([
      { guild_id: GUILD_A, name: 'Guild A' },
      { guild_id: GUILD_B, name: 'Guild B' },
    ]);
    await testEnv.db.insert(schema.guildSettings).values([
      { guild_id: GUILD_A },
      { guild_id: GUILD_B },
    ]);
    const [category] = await testEnv.db
      .insert(schema.categories)
      .values({
        guild_id: GUILD_A,
        name: 'Support',
        parent_channel_id: CHANNEL_ID,
      })
      .returning();
    panelCategoryId = category.id;
  });

  async function auditRows() {
    return testEnv.db.select().from(schema.auditLog).where(eq(schema.auditLog.guild_id, GUILD_A));
  }

  it('KA2-1: panel create, update, send and delete each write one audit row', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/panels`,
      payload: panelPayload(),
    });
    expect(createRes.statusCode).toBe(201);
    const panelId = createRes.json().id;

    let rows = await auditRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('panel.create');
    expect(rows[0].target).toBe(panelId);
    expect(rows[0].actor_id).toBe(USER_STAFF);

    const updateRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/guilds/${GUILD_A}/panels/${panelId}`,
      payload: { ...panelPayload(), embed: { title: 'Updated Panel' } },
    });
    expect(updateRes.statusCode).toBe(200);

    rows = await auditRows();
    expect(rows).toHaveLength(2);
    const updateRow = rows.find((r) => r.kind === 'panel.update');
    expect(updateRow).toBeDefined();
    expect(updateRow!.target).toBe(panelId);
    expect(updateRow!.actor_id).toBe(USER_STAFF);
    expect((updateRow!.detail as { fields: string[] }).fields).toContain('embed');

    const sendRes = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/panels/${panelId}/send`,
    });
    expect(sendRes.statusCode).toBe(200);

    rows = await auditRows();
    expect(rows).toHaveLength(3);
    const sendRow = rows.find((r) => r.kind === 'panel.send');
    expect(sendRow).toBeDefined();
    expect(sendRow!.target).toBe(panelId);
    expect(sendRow!.actor_id).toBe(USER_STAFF);
    expect(sendRow!.detail).toEqual({ channelId: CHANNEL_ID });

    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/guilds/${GUILD_A}/panels/${panelId}`,
    });
    expect(deleteRes.statusCode).toBe(204);

    rows = await auditRows();
    expect(rows).toHaveLength(4);
    const deleteRow = rows.find((r) => r.kind === 'panel.delete');
    expect(deleteRow).toBeDefined();
    expect(deleteRow!.target).toBe(panelId);
    expect(deleteRow!.actor_id).toBe(USER_STAFF);
  });

  it('KA2-2: block create and delete each write one audit row with the blocked user as target', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/blocks`,
      payload: { userId: BLOCKED_USER, reason: 'spam' },
    });
    expect(createRes.statusCode).toBe(201);

    let rows = await auditRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('block.create');
    expect(rows[0].target).toBe(BLOCKED_USER);
    expect(rows[0].actor_id).toBe(USER_STAFF);

    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/guilds/${GUILD_A}/blocks/${BLOCKED_USER}`,
    });
    expect(deleteRes.statusCode).toBe(204);

    rows = await auditRows();
    expect(rows).toHaveLength(2);
    const deleteRow = rows.find((r) => r.kind === 'block.delete');
    expect(deleteRow).toBeDefined();
    expect(deleteRow!.target).toBe(BLOCKED_USER);
    expect(deleteRow!.actor_id).toBe(USER_STAFF);
  });

  it('KA2-3: pair-code and server update write audit rows; the pair-code row never contains the code', async () => {
    const pairRes = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/game-servers/pair-codes`,
    });
    expect(pairRes.statusCode).toBe(201);
    const pairCode = pairRes.json().code as string;

    let rows = await auditRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('server.pair_code');
    expect(rows[0].actor_id).toBe(USER_STAFF);
    expect(rows[0].detail).toBeNull();
    expect(JSON.stringify(rows[0])).not.toContain(pairCode);

    const [server] = await testEnv.db
      .insert(schema.gameServers)
      .values({
        guild_id: GUILD_A,
        name: 'Initial Name',
        secret_enc: Buffer.alloc(32, 3),
        confirmed: false,
      })
      .returning();

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/guilds/${GUILD_A}/game-servers/${server.id}`,
      payload: { name: 'Renamed Server', confirmed: true },
    });
    expect(patchRes.statusCode).toBe(200);

    rows = await auditRows();
    expect(rows).toHaveLength(2);
    const updateRow = rows.find((r) => r.kind === 'server.update');
    expect(updateRow).toBeDefined();
    expect(updateRow!.target).toBe(server.id);
    expect(updateRow!.actor_id).toBe(USER_STAFF);
    expect((updateRow!.detail as { fields: string[] }).fields).toEqual(
      expect.arrayContaining(['name', 'confirmed'])
    );
  });

  it('KA2-4: bridge pair writes one server.pair row; it never contains the pair code or secret', async () => {
    const rawCode = 'PAIRCODE10';
    await testEnv.db.insert(schema.pairCodes).values({
      guild_id: GUILD_A,
      code_hash: sha256hex(normalizePairCode(rawCode)),
      expires_at: new Date(Date.now() + 10 * 60 * 1000),
    });

    const pairRes = await app.inject({
      method: 'POST',
      url: '/bridge/v1/pair',
      payload: {
        code: rawCode,
        serverName: 'Audit Server',
        edition: 'gta5',
        resourceVersion: '0.1.0',
        protocol: 1,
      },
    });
    expect(pairRes.statusCode).toBe(200);
    const body = pairRes.json();

    const rows = await auditRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('server.pair');
    expect(rows[0].actor_id).toBe(`game:${body.serverId}`);
    expect(rows[0].target).toBe(body.serverId);
    expect(rows[0].detail).toBeNull();

    const serialized = JSON.stringify(rows[0]);
    expect(serialized).not.toContain(rawCode);
    expect(serialized).not.toContain(body.secret);
  });

  it('KA2-5: refused requests write no audit rows', async () => {
    const control = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/blocks`,
      payload: { userId: BLOCKED_USER, reason: 'control' },
    });
    expect(control.statusCode).toBe(201);
    expect(await auditRows()).toHaveLength(1);

    const badBlock = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/blocks`,
      payload: { userId: 'not-a-snowflake' },
    });
    expect(badBlock.statusCode).toBe(400);

    const badPanel = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/panels`,
      payload: { channelId: CHANNEL_ID, embed: { title: 'x' }, buttons: [] },
    });
    expect(badPanel.statusCode).toBe(400);

    const missingPanel = await app.inject({
      method: 'DELETE',
      url: `/api/v1/guilds/${GUILD_A}/panels/00000000-0000-4000-8000-000000000000`,
    });
    expect(missingPanel.statusCode).toBe(404);

    const missingServer = await app.inject({
      method: 'PATCH',
      url: `/api/v1/guilds/${GUILD_A}/game-servers/00000000-0000-4000-8000-000000000000`,
      payload: { name: 'Nope' },
    });
    expect(missingServer.statusCode).toBe(404);

    const badPair = await app.inject({
      method: 'POST',
      url: '/bridge/v1/pair',
      payload: { code: 'UNKNOWNCOD', serverName: 'Nope', protocol: 1 },
    });
    expect(badPair.statusCode).toBe(400);

    const rows = await auditRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('block.create');
  });
});

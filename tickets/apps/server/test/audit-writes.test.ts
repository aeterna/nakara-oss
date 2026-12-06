import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { openTestDb, type TestDbHandle } from '@nakara-tickets/db/test-support';
import { auditLog, guilds, guildSettings } from '@nakara-tickets/db';
import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';

describe('audit writes for config routes (KA1)', () => {
  const GUILD_A = '111111111111111111';
  const GUILD_B = '222222222222222222';
  const USER_STAFF = '333333333333333333';

  let testEnv: TestDbHandle;
  let app: FastifyInstance;

  beforeAll(async () => {
    testEnv = await openTestDb();
    app = buildApp({ db: testEnv.db });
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
    await testEnv.db.insert(guilds).values([
      { guild_id: GUILD_A, name: 'Guild A' },
      { guild_id: GUILD_B, name: 'Guild B' },
    ]);
    await testEnv.db.insert(guildSettings).values([
      { guild_id: GUILD_A },
      { guild_id: GUILD_B },
    ]);
  });

  async function auditRows() {
    return testEnv.db.select().from(auditLog).where(eq(auditLog.guild_id, GUILD_A));
  }

  const categoryPayload = {
    name: 'Billing',
    staffRoleIds: [] as string[],
    mode: 'thread',
    parentChannelId: '123456789012345678',
  };

  it('KA1-1: category create, update and delete each write one audit row', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/categories`,
      payload: categoryPayload,
    });
    expect(createRes.statusCode).toBe(201);
    const categoryId = createRes.json().id;

    let rows = await auditRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('category.create');
    expect(rows[0].target).toBe(categoryId);
    expect(rows[0].actor_id).toBe(USER_STAFF);
    expect((rows[0].detail as { fields: string[] }).fields).toContain('name');

    const updateRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/guilds/${GUILD_A}/categories/${categoryId}`,
      payload: { ...categoryPayload, name: 'Billing Updated' },
    });
    expect(updateRes.statusCode).toBe(200);

    rows = await auditRows();
    expect(rows).toHaveLength(2);
    const updateRow = rows.find((r) => r.kind === 'category.update');
    expect(updateRow).toBeDefined();
    expect(updateRow!.target).toBe(categoryId);
    expect(updateRow!.actor_id).toBe(USER_STAFF);
    expect((updateRow!.detail as { fields: string[] }).fields).toContain('name');

    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/guilds/${GUILD_A}/categories/${categoryId}`,
    });
    expect(deleteRes.statusCode).toBe(204);

    rows = await auditRows();
    expect(rows).toHaveLength(3);
    const deleteRow = rows.find((r) => r.kind === 'category.delete');
    expect(deleteRow).toBeDefined();
    expect(deleteRow!.target).toBe(categoryId);
    expect(deleteRow!.actor_id).toBe(USER_STAFF);
  });

  it('KA1-2: tag create, update and delete each write one audit row', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/tags`,
      payload: { name: 'welcome', content: 'Welcome {user}' },
    });
    expect(createRes.statusCode).toBe(201);
    const tagId = createRes.json().id;

    let rows = await auditRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('tag.create');
    expect(rows[0].target).toBe(tagId);
    expect(rows[0].actor_id).toBe(USER_STAFF);

    const updateRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/guilds/${GUILD_A}/tags/${tagId}`,
      payload: { name: 'welcome-renamed', content: 'Updated {user}' },
    });
    expect(updateRes.statusCode).toBe(200);

    rows = await auditRows();
    expect(rows).toHaveLength(2);
    const updateRow = rows.find((r) => r.kind === 'tag.update');
    expect(updateRow).toBeDefined();
    expect(updateRow!.target).toBe(tagId);
    expect(updateRow!.actor_id).toBe(USER_STAFF);
    expect((updateRow!.detail as { fields: string[] }).fields).toEqual(
      expect.arrayContaining(['name', 'body'])
    );

    const deleteRes = await app.inject({
      method: 'DELETE',
      url: `/api/v1/guilds/${GUILD_A}/tags/${tagId}`,
    });
    expect(deleteRes.statusCode).toBe(204);

    rows = await auditRows();
    expect(rows).toHaveLength(3);
    const deleteRow = rows.find((r) => r.kind === 'tag.delete');
    expect(deleteRow).toBeDefined();
    expect(deleteRow!.target).toBe(tagId);
    expect(deleteRow!.actor_id).toBe(USER_STAFF);
  });

  it('KA1-3: settings update audit records changed keys, never values', async () => {
    const res = await app.inject({
      method: 'PUT',
      url: `/api/v1/guilds/${GUILD_A}/settings`,
      payload: {
        locale: 'en',
        retentionDays: 120,
        logChannelId: '987654321098765432',
        ratingDm: true,
        privacyPolicyUrl: 'https://example.com/private-policy-path',
      },
    });
    expect(res.statusCode).toBe(200);

    const rows = await auditRows();
    expect(rows).toHaveLength(1);
    const row = rows[0];
    expect(row.kind).toBe('settings.update');
    expect(row.target).toBe(GUILD_A);
    expect(row.actor_id).toBe(USER_STAFF);

    expect(Object.keys(row.detail as Record<string, unknown>)).toEqual(['fields']);
    expect([...(row.detail as { fields: string[] }).fields].sort()).toEqual(
      ['locale', 'retentionDays', 'logChannelId', 'ratingDm', 'privacyPolicyUrl'].sort()
    );

    const serialized = JSON.stringify(row.detail);
    expect(serialized).not.toContain('private-policy-path');
    expect(serialized).not.toContain('987654321098765432');
    expect(serialized).not.toContain('120');
  });

  it('KA1-4: refused requests write no audit rows', async () => {
    const created = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/tags`,
      payload: { name: 'control-tag', content: 'Control' },
    });
    expect(created.statusCode).toBe(201);
    expect(await auditRows()).toHaveLength(1);

    const badCategory = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/categories`,
      payload: { name: 'Missing required fields' },
    });
    expect(badCategory.statusCode).toBe(400);

    const missingTag = await app.inject({
      method: 'PUT',
      url: `/api/v1/guilds/${GUILD_A}/tags/00000000-0000-4000-8000-000000000000`,
      payload: { name: 'missing', content: 'nope' },
    });
    expect(missingTag.statusCode).toBe(404);

    const deleteMissingTag = await app.inject({
      method: 'DELETE',
      url: `/api/v1/guilds/${GUILD_A}/tags/00000000-0000-4000-8000-000000000000`,
    });
    expect(deleteMissingTag.statusCode).toBe(404);

    const badSettings = await app.inject({
      method: 'PUT',
      url: `/api/v1/guilds/${GUILD_A}/settings`,
      payload: { locale: 'fr', logChannelId: null },
    });
    expect(badSettings.statusCode).toBe(400);

    expect(await auditRows()).toHaveLength(1);
  });
});

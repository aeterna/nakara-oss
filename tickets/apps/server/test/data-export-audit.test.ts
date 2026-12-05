import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { openTestDb, type TestDbHandle } from '@nakara-tickets/db/test-support';
import { auditLog, guilds, guildSettings } from '@nakara-tickets/db';
import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';
import type { TicketsConfig } from '../src/config.js';

describe('guild export audit (KB)', () => {
  const GUILD_ID = '111111111111111111';
  const USER_STAFF = '222222222222222222';

  let testEnv: TestDbHandle;
  let app: FastifyInstance;

  beforeAll(async () => {
    testEnv = await openTestDb();
    app = buildApp({
      db: testEnv.db,
      config: {
        TICKETS_DATA_KEY: Buffer.alloc(32, 5),
      } as unknown as TicketsConfig,
    });
    app.decorate('requireStaff', async (req: any) => {
      req.guildId = req.params?.guildId ?? GUILD_ID;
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
    await testEnv.db.insert(guilds).values({ guild_id: GUILD_ID, name: 'Guild A' });
    await testEnv.db.insert(guildSettings).values({ guild_id: GUILD_ID });
  });

  it('KB-export-1: writes exactly one guild.export row after a successful export', async () => {
    const res = await app.inject({
      method: 'GET',
      url: `/api/v1/guilds/${GUILD_ID}/export`,
    });
    expect(res.statusCode).toBe(200);

    const rows = await testEnv.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.guild_id, GUILD_ID));

    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('guild.export');
    expect(rows[0].actor_id).toBe(USER_STAFF);
    expect(rows[0].target).toBe(GUILD_ID);
    expect(rows[0].detail).toBeNull();
  });
});

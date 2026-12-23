import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import * as schema from '../src/schema.js';
import type { TicketsDb } from '../src/index.js';
import { openTestDb, type TestDbHandle } from '../test-support/pglite.js';
import { ensureGuild, createCategory, openTicket } from '../src/index.js';

describe('openTicket audit (KB)', () => {
  const GUILD_ID = '111111111111111111';
  const OPENER_ID = '222222222222222222';

  let testDb: TestDbHandle;
  let db: TicketsDb;

  beforeAll(async () => {
    testDb = await openTestDb();
    db = testDb.db;
  });

  beforeEach(async () => {
    await testDb.reset();
    await ensureGuild(db, GUILD_ID, 'Guild 1');
  });

  afterAll(async () => {
    await testDb.close();
  });

  it('KB-open-1: writes exactly one ticket.open row for the opener', async () => {
    const cat = await createCategory(db, GUILD_ID, {
      name: 'General',
      parentChannelId: '100',
    });

    const ticket = await openTicket(db, {
      guildId: GUILD_ID,
      categoryId: cat.id,
      openerId: OPENER_ID,
      channelId: 'chan_open_audit',
    });

    const rows = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.guild_id, GUILD_ID));

    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('ticket.open');
    expect(rows[0].actor_id).toBe(OPENER_ID);
    expect(rows[0].target).toBe(ticket.id);
    expect(rows[0].detail).toEqual({ categoryId: cat.id });
  });

  it('KB-open-2: a refused open writes no audit row', async () => {
    const cat = await createCategory(db, GUILD_ID, {
      name: 'General',
      parentChannelId: '100',
    });

    await db.insert(schema.blocks).values({
      guild_id: GUILD_ID,
      user_id: OPENER_ID,
      created_by: 'admin_1',
      reason: 'Spamming',
    });

    await expect(
      openTicket(db, {
        guildId: GUILD_ID,
        categoryId: cat.id,
        openerId: OPENER_ID,
        channelId: 'chan_refused',
      }),
    ).rejects.toMatchObject({ code: 'blocked' });

    const rows = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.guild_id, GUILD_ID));

    expect(rows).toHaveLength(0);
  });
});

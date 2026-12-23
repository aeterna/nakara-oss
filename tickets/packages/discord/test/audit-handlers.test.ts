import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  openTestDb,
  type TestDbHandle,
} from '@nakara-tickets/db/test-support';
import {
  ensureGuild,
  categories,
  tickets,
  tags,
  panels,
  auditLog,
} from '@nakara-tickets/db';
import { handlePanelSend } from '../src/handlers/panel.js';
import { handleTagCommand } from '../src/handlers/tag.js';
import type { DiscordPort } from '../src/types.js';

describe('discord handler audit (KB)', () => {
  const GUILD_ID = '111111111111111111';
  const FALLBACK_GUILD_ID = '999999999999999999';
  const STAFF_ID = '222222222222222222';
  const OPENER_ID = '333333333333333333';
  const STAFF_ROLE_ID = '444444444444444444';
  const CHANNEL_ID = '555555555555555555';
  const TARGET_CHANNEL_ID = '666666666666666666';

  let testEnv: TestDbHandle;
  let db: TestDbHandle['db'];

  beforeAll(async () => {
    testEnv = await openTestDb();
    db = testEnv.db;
  });

  afterAll(async () => {
    await testEnv.close();
  });

  beforeEach(async () => {
    await testEnv.reset();
  });

  async function auditRows(guildId: string, kind: string) {
    const rows = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.guild_id, guildId));
    return rows.filter((r) => r.kind === kind);
  }

  it('KB-h1: panel.send writes one row for the invoking staff user', async () => {
    await ensureGuild(db, GUILD_ID, 'Guild 1');
    const [cat] = await db
      .insert(categories)
      .values({
        guild_id: GUILD_ID,
        name: 'General',
        mode: 'thread',
        parent_channel_id: '777777777777777777',
        staff_role_ids: [],
      })
      .returning();

    const port = {
      replyEphemeral: vi.fn().mockResolvedValue(undefined),
      deferReply: vi.fn().mockResolvedValue(undefined),
      sendMessage: vi.fn().mockResolvedValue({ id: 'panel-message-id' }),
      editReply: vi.fn().mockResolvedValue(undefined),
    };

    const interaction = {
      guildId: GUILD_ID,
      user: { id: STAFF_ID },
      member: { user: { id: STAFF_ID }, roles: [], permissions: { bitfield: 0n } },
      memberPermissions: 32n,
      memberRoleIds: [],
    };

    await handlePanelSend(
      port as unknown as DiscordPort,
      db,
      interaction,
      [cat.id],
      TARGET_CHANNEL_ID,
    );

    const [panelRow] = await db
      .select()
      .from(panels)
      .where(eq(panels.guild_id, GUILD_ID));

    const rows = await auditRows(GUILD_ID, 'panel.send');
    expect(rows).toHaveLength(1);
    expect(rows[0].actor_id).toBe(STAFF_ID);
    expect(rows[0].target).toBe(panelRow.id);
    expect(rows[0].detail).toEqual({ channelId: TARGET_CHANNEL_ID });
  });

  it('KB-h2: tag.use writes one row for the staff user and ticket', async () => {
    await ensureGuild(db, GUILD_ID, 'Guild 1');
    const [cat] = await db
      .insert(categories)
      .values({
        guild_id: GUILD_ID,
        name: 'General',
        mode: 'thread',
        parent_channel_id: '777777777777777777',
        staff_role_ids: [STAFF_ROLE_ID],
      })
      .returning();
    const [ticket] = await db
      .insert(tickets)
      .values({
        guild_id: GUILD_ID,
        category_id: cat.id,
        number: 42,
        status: 'open',
        opener_id: OPENER_ID,
        channel_id: CHANNEL_ID,
      })
      .returning();
    const [tag] = await db
      .insert(tags)
      .values({
        guild_id: GUILD_ID,
        name: 'welcome',
        body: 'Hello {user}!',
      })
      .returning();

    const port = {
      sendMessage: vi.fn().mockResolvedValue({ id: 'tag-message-id' }),
      deferReply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
    };

    const interaction = {
      guildId: GUILD_ID,
      channelId: CHANNEL_ID,
      user: { id: STAFF_ID },
      member: {
        user: { id: STAFF_ID },
        roles: [STAFF_ROLE_ID],
        permissions: { bitfield: 0n },
      },
      memberPermissions: 0n,
      memberRoleIds: [STAFF_ROLE_ID],
      options: {
        getString: vi.fn().mockReturnValue('welcome'),
        get: vi.fn().mockReturnValue({ value: 'welcome' }),
      },
      deferred: true,
      deferReply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
    };

    await handleTagCommand(port as unknown as DiscordPort, db, interaction);

    const rows = await auditRows(GUILD_ID, 'tag.use');
    expect(rows).toHaveLength(1);
    expect(rows[0].actor_id).toBe(STAFF_ID);
    expect(rows[0].target).toBe(tag.id);
    expect(rows[0].detail).toEqual({ ticketId: ticket.id });
  });

  it('KB-h3: an unknown guild name uses the Thai i18n fallback label', async () => {
    const [cat] = await db
      .insert(categories)
      .values({
        guild_id: FALLBACK_GUILD_ID,
        name: 'General',
        mode: 'thread',
        parent_channel_id: '888888888888888888',
        staff_role_ids: [STAFF_ROLE_ID],
      })
      .returning();
    await db.insert(tickets).values({
      guild_id: FALLBACK_GUILD_ID,
      category_id: cat.id,
      number: 7,
      status: 'open',
      opener_id: OPENER_ID,
      channel_id: '888888888888888889',
    });
    await db.insert(tags).values({
      guild_id: FALLBACK_GUILD_ID,
      name: 'fallback',
      body: 'Ticket {ticket} in {server}',
    });

    const port = {
      sendMessage: vi.fn().mockResolvedValue({ id: 'fallback-message-id' }),
      deferReply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
    };

    const interaction = {
      guildId: FALLBACK_GUILD_ID,
      channelId: '888888888888888889',
      user: { id: STAFF_ID },
      member: {
        user: { id: STAFF_ID },
        roles: [STAFF_ROLE_ID],
        permissions: { bitfield: 0n },
      },
      memberPermissions: 0n,
      memberRoleIds: [STAFF_ROLE_ID],
      options: {
        getString: vi.fn().mockReturnValue('fallback'),
        get: vi.fn().mockReturnValue({ value: 'fallback' }),
      },
      deferred: true,
      deferReply: vi.fn().mockResolvedValue(undefined),
      editReply: vi.fn().mockResolvedValue(undefined),
    };

    await handleTagCommand(port as unknown as DiscordPort, db, interaction);

    expect(port.sendMessage).toHaveBeenCalledTimes(1);
    const [, payload] = (port.sendMessage as any).mock.calls[0];
    expect(payload.content).toBe('Ticket 7 in เซิร์ฟเวอร์');

    const rows = await auditRows(FALLBACK_GUILD_ID, 'tag.use');
    expect(rows).toHaveLength(1);
  });
});

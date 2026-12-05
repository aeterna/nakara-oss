import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { openTestDb, type TestDbHandle } from '@nakara-tickets/db/test-support';
import { guilds, guildSettings, categories, tickets, ratings, auditLog, inGuild } from '@nakara-tickets/db';
import { and, eq } from 'drizzle-orm';
import { ratingOnClose, handleRatingButton, handleRatingModal } from '../src/handlers/rating.js';
import { t } from '../src/i18n.js';
import type { DiscordPort, CloseHookContext } from '../src/types.js';

describe('rating handlers (acceptance tests s3, s4)', () => {
  let testDb: TestDbHandle;

  beforeAll(async () => {
    testDb = await openTestDb();
  });

  afterAll(async () => {
    await testDb.close();
  });

  beforeEach(async () => {
    await testDb.reset();
  });

  it('s3: opener rates once (second → refused), non-opener refused, feedback stored, staff_id = claimer', async () => {
    const db = testDb.db;
    const guildId = 'guild-100';
    const openerId = 'opener-user-1';
    const claimerId = 'staff-claimer-1';
    const nonOpenerId = 'random-user-2';

    // Seed guild & category
    await db.insert(guilds).values({ guild_id: guildId, name: 'Rating Test Guild' });
    const [cat] = await db
      .insert(categories)
      .values({
        guild_id: guildId,
        name: 'Support',
        parent_channel_id: 'chan-cat',
        mode: 'thread',
      })
      .returning();

    // Seed ticket with claimer
    const [ticket] = await db
      .insert(tickets)
      .values({
        guild_id: guildId,
        number: 101,
        category_id: cat.id,
        opener_id: openerId,
        claimer_id: claimerId,
        channel_id: 'thread-101',
        status: 'closed',
      })
      .returning();

    const mockPort: DiscordPort = {
      createPrivateThread: vi.fn(),
      addMember: vi.fn(),
      sendMessage: vi.fn(),
      editMessage: vi.fn(),
      showModal: vi.fn(),
      replyEphemeral: vi.fn(),
      deferReply: vi.fn(),
      editReply: vi.fn(),
      lockAndArchiveThread: vi.fn(),
      createDM: vi.fn(),
      sendDM: vi.fn(),
    } as any;

    // 1. Non-opener clicks button -> refused with ephemeral message
    const nonOpenerInteraction = {
      guildId,
      customId: `nt:rate:${ticket.id}:5`,
      user: { id: nonOpenerId },
    };

    await handleRatingButton(mockPort, db, nonOpenerInteraction);

    expect(mockPort.showModal).not.toHaveBeenCalled();
    expect(mockPort.replyEphemeral).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();

    // 2. Opener clicks button -> modal is shown
    const openerInteraction = {
      guildId,
      customId: `nt:rate:${ticket.id}:5`,
      user: { id: openerId },
    };

    await handleRatingButton(mockPort, db, openerInteraction);

    expect(mockPort.showModal).toHaveBeenCalledTimes(1);
    const modalCall = (mockPort.showModal as any).mock.calls[0][1];
    expect(modalCall.customId).toBe(`nt:ratefb:${ticket.id}:5`);
    expect(modalCall.components).toBeDefined();

    vi.clearAllMocks();

    // 3. Opener submits modal -> feedback stored, staff_id = claimer
    const modalSubmitInteraction = {
      guildId,
      customId: `nt:ratefb:${ticket.id}:5`,
      user: { id: openerId },
      fields: {
        getTextInputValue: (id: string) => {
          if (id === 'feedback' || id === 'nt:feedback') return 'Wonderful help, thanks!';
          return '';
        },
      },
    };

    await handleRatingModal(mockPort, db, modalSubmitInteraction);

    expect(mockPort.replyEphemeral).toHaveBeenCalledTimes(1);

    // Verify database record
    const storedRatings = await db
      .select()
      .from(ratings)
      .where(eq(ratings.ticket_id, ticket.id));

    expect(storedRatings).toHaveLength(1);
    expect(storedRatings[0].user_id).toBe(openerId);
    expect(storedRatings[0].staff_id).toBe(claimerId);
    expect(storedRatings[0].score).toBe(5);
    expect(storedRatings[0].feedback).toBe('Wonderful help, thanks!');

    vi.clearAllMocks();

    // 4. Second rating attempt by opener -> refused
    await handleRatingButton(mockPort, db, openerInteraction);

    expect(mockPort.showModal).not.toHaveBeenCalled();
    expect(mockPort.replyEphemeral).toHaveBeenCalledTimes(1);

    // Attempt second modal submission -> refused, no second rating inserted
    await handleRatingModal(mockPort, db, modalSubmitInteraction);

    const ratingsAfter = await db
      .select()
      .from(ratings)
      .where(eq(ratings.ticket_id, ticket.id));
    expect(ratingsAfter).toHaveLength(1);
  });

  it('s4: ratingOnClose with rating_dm: DM 50007 swallowed, channel message still posted; rating_dm false → no DM', async () => {
    const db = testDb.db;
    const guildId = 'guild-dm-test';

    await db.insert(guilds).values({ guild_id: guildId, name: 'DM Test Guild' });
    const [cat] = await db
      .insert(categories)
      .values({
        guild_id: guildId,
        name: 'General',
        parent_channel_id: 'chan-general',
        mode: 'thread',
      })
      .returning();

    const [ticket] = await db
      .insert(tickets)
      .values({
        guild_id: guildId,
        number: 201,
        category_id: cat.id,
        opener_id: 'opener-dm-user',
        claimer_id: 'staff-1',
        channel_id: 'chan-201',
        status: 'closed',
      })
      .returning();

    // Case 1: rating_dm = true, DM throws Discord 50007 (Cannot send messages to this user)
    const err50007 = new Error('Cannot send messages to this user');
    (err50007 as any).code = 50007;

    const sendDM = vi.fn().mockRejectedValue(err50007);
    const sendMessage = vi.fn().mockResolvedValue({ id: 'msg-channel' });

    const mockPort: DiscordPort & { sendDM: any } = {
      createPrivateThread: vi.fn(),
      addMember: vi.fn(),
      sendMessage,
      sendDM,
      editMessage: vi.fn(),
      showModal: vi.fn(),
      replyEphemeral: vi.fn(),
      deferReply: vi.fn(),
      editReply: vi.fn(),
      lockAndArchiveThread: vi.fn(),
    };

    const ctx: CloseHookContext = {
      port: mockPort,
      db,
      dataKey: Buffer.alloc(32),
      ticket,
      category: cat,
      guildSettings: { rating_dm: true, locale: 'en' },
      actorId: 'staff-1',
      log: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      },
    };

    // ratingOnClose should NOT throw when 50007 happens
    await expect(ratingOnClose(ctx)).resolves.not.toThrow();

    // Verify channel message posted with 5 buttons
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith(
      ticket.channel_id,
      expect.objectContaining({
        components: expect.arrayContaining([
          expect.objectContaining({
            components: expect.arrayContaining([
              expect.objectContaining({ customId: `nt:rate:${ticket.id}:1` }),
              expect.objectContaining({ customId: `nt:rate:${ticket.id}:5` }),
            ]),
          }),
        ]),
      })
    );

    // Verify DM was attempted
    expect(sendDM).toHaveBeenCalledTimes(1);
    expect(sendDM).toHaveBeenCalledWith(
      ticket.opener_id,
      expect.objectContaining({
        components: expect.anything(),
      })
    );

    // Verify 50007 error was swallowed silently (not logged as error)
    expect(ctx.log.error).not.toHaveBeenCalled();

    vi.clearAllMocks();

    // Case 2: rating_dm = false -> channel message posted, NO DM sent
    ctx.guildSettings.rating_dm = false;

    await ratingOnClose(ctx);

    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendDM).not.toHaveBeenCalled();

    vi.clearAllMocks();

    // Case 3: A rating already exists -> send nothing (no channel message, no DM)
    await db.insert(ratings).values({
      guild_id: guildId,
      ticket_id: ticket.id,
      user_id: ticket.opener_id,
      score: 5,
    });

    await ratingOnClose(ctx);
    expect(sendMessage).not.toHaveBeenCalled();
    expect(sendDM).not.toHaveBeenCalled();
  });

  it('s4b: rating DM names the ticket and guild in the guild locale, and falls back without a guild name', async () => {
    const db = testDb.db;
    const guildId = 'guild-dm-context-test';
    const openerId = 'opener-dm-context';

    await db.insert(guilds).values({ guild_id: guildId, name: 'Stored Guild Name' });
    const [cat] = await db
      .insert(categories)
      .values({
        guild_id: guildId,
        name: 'DM Context',
        parent_channel_id: 'chan-dm-context',
        mode: 'thread',
      })
      .returning();

    const [ticket] = await db
      .insert(tickets)
      .values({
        guild_id: guildId,
        number: 202,
        category_id: cat.id,
        opener_id: openerId,
        claimer_id: 'staff-dm-context',
        channel_id: 'chan-202',
        status: 'closed',
      })
      .returning();

    const sendMessage = vi.fn().mockResolvedValue({ id: 'msg-channel' });
    const sendDM = vi.fn().mockResolvedValue({ id: 'msg-dm' });
    const mockPort: DiscordPort & { sendDM: any } = {
      createPrivateThread: vi.fn(),
      addMember: vi.fn(),
      sendMessage,
      sendDM,
      editMessage: vi.fn(),
      showModal: vi.fn(),
      replyEphemeral: vi.fn(),
      deferReply: vi.fn(),
      editReply: vi.fn(),
      lockAndArchiveThread: vi.fn(),
    };

    const ctx: CloseHookContext = {
      port: mockPort,
      db,
      dataKey: Buffer.alloc(32),
      ticket,
      category: cat,
      guildSettings: { rating_dm: true, locale: 'en' },
      actorId: 'staff-dm-context',
      log: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      },
    };
    (ctx as any).guild = { name: 'Aeterna Support' };

    await ratingOnClose(ctx);

    const expectedEn = t('en', 'rating_dm_prompt', {
      ticket: String(ticket.number),
      guild: 'Aeterna Support',
    });
    expect(sendDM).toHaveBeenCalledTimes(1);
    const enDmContent = sendDM.mock.calls[0][1].content;
    expect(enDmContent).toBe(expectedEn);
    expect(enDmContent).toContain('202');
    expect(enDmContent).toContain('Aeterna Support');

    // The in-channel prompt is unchanged and does not name the guild.
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0][1].content).toBe(t('en', 'rating_prompt'));
    expect(sendMessage.mock.calls[0][1].content).not.toContain('Aeterna Support');

    vi.clearAllMocks();

    // Thai guild locale uses the Thai DM prompt with the same placeholders.
    ctx.guildSettings.locale = 'th';
    await ratingOnClose(ctx);

    const expectedTh = t('th', 'rating_dm_prompt', {
      ticket: String(ticket.number),
      guild: 'Aeterna Support',
    });
    expect(expectedTh).not.toBe(expectedEn);
    expect(sendDM).toHaveBeenCalledTimes(1);
    const thDmContent = sendDM.mock.calls[0][1].content;
    expect(thDmContent).toBe(expectedTh);
    expect(thDmContent).toContain('202');
    expect(thDmContent).toContain('Aeterna Support');

    vi.clearAllMocks();

    // A plain guild-name field on the context is also accepted.
    delete (ctx as any).guild;
    (ctx as any).guildName = 'Guild Name Field';
    await ratingOnClose(ctx);

    expect(sendDM).toHaveBeenCalledTimes(1);
    expect(sendDM.mock.calls[0][1].content).toBe(
      t('th', 'rating_dm_prompt', {
        ticket: String(ticket.number),
        guild: 'Guild Name Field',
      })
    );

    vi.clearAllMocks();

    // No guild name available in the context -> the DM names the guild from the database.
    delete (ctx as any).guildName;
    await ratingOnClose(ctx);

    expect(sendDM).toHaveBeenCalledTimes(1);
    const dbNamedContent = sendDM.mock.calls[0][1].content;
    expect(dbNamedContent).toBe(
      t('th', 'rating_dm_prompt', {
        ticket: String(ticket.number),
        guild: 'Stored Guild Name',
      })
    );
    expect(dbNamedContent).toContain('Stored Guild Name');
  });

  it('s4c: rating DM uses the DB guild name, then falls back when the guilds row is missing', async () => {
    const db = testDb.db;
    const guildId = 'guild-dm-no-row';
    const openerId = 'opener-dm-no-row';

    await db.insert(guilds).values({ guild_id: guildId, name: 'DB Only Guild' });
    const [cat] = await db
      .insert(categories)
      .values({
        guild_id: guildId,
        name: 'DM No Row',
        parent_channel_id: 'chan-dm-no-row',
        mode: 'thread',
      })
      .returning();

    const [ticket] = await db
      .insert(tickets)
      .values({
        guild_id: guildId,
        number: 203,
        category_id: cat.id,
        opener_id: openerId,
        claimer_id: 'staff-dm-no-row',
        channel_id: 'chan-203',
        status: 'closed',
      })
      .returning();

    const sendMessage = vi.fn().mockResolvedValue({ id: 'msg-channel' });
    const sendDM = vi.fn().mockResolvedValue({ id: 'msg-dm' });
    const mockPort: DiscordPort & { sendDM: any } = {
      createPrivateThread: vi.fn(),
      addMember: vi.fn(),
      sendMessage,
      sendDM,
      editMessage: vi.fn(),
      showModal: vi.fn(),
      replyEphemeral: vi.fn(),
      deferReply: vi.fn(),
      editReply: vi.fn(),
      lockAndArchiveThread: vi.fn(),
    };

    const ctx: CloseHookContext = {
      port: mockPort,
      db,
      dataKey: Buffer.alloc(32),
      ticket,
      category: cat,
      guildSettings: { rating_dm: true, locale: 'en' },
      actorId: 'staff-dm-no-row',
      log: {
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
      },
    };

    // With a guilds row and no context name, the DM names the guild from the DB.
    await ratingOnClose(ctx);

    expect(sendDM).toHaveBeenCalledTimes(1);
    const dbContent = sendDM.mock.calls[0][1].content;
    expect(dbContent).toBe(
      t('en', 'rating_dm_prompt', {
        ticket: String(ticket.number),
        guild: 'DB Only Guild',
      })
    );
    expect(dbContent).toContain('DB Only Guild');

    vi.clearAllMocks();

    // With no guilds row and no context name, fall back to the generic prompt.
    await db.delete(guilds).where(eq(guilds.guild_id, guildId));
    await ratingOnClose(ctx);

    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0][1].content).toBe(t('en', 'rating_prompt'));
    expect(sendDM).toHaveBeenCalledTimes(1);
    const fallbackContent = sendDM.mock.calls[0][1].content;
    expect(fallbackContent).toBe(t('en', 'rating_prompt'));
    expect(fallbackContent).not.toContain('203');
  });

  it('s5: a rating submit writes exactly one ticket.rate audit row with score only; a refused repeat writes none', async () => {
    const db = testDb.db;
    const guildId = 'guild-rating-audit';
    const openerId = 'opener-rating-audit';
    const comment = 'This comment must not reach the audit detail';

    await db.insert(guilds).values({ guild_id: guildId, name: 'Audit Guild' });
    const [cat] = await db
      .insert(categories)
      .values({
        guild_id: guildId,
        name: 'Audit',
        parent_channel_id: 'chan-audit',
        mode: 'thread',
      })
      .returning();

    const [ticket] = await db
      .insert(tickets)
      .values({
        guild_id: guildId,
        number: 401,
        category_id: cat.id,
        opener_id: openerId,
        channel_id: 'chan-401',
        status: 'closed',
      })
      .returning();

    const mockPort: any = {
      showModal: vi.fn(),
      replyEphemeral: vi.fn(),
    };

    const submitInteraction = {
      guildId,
      customId: `nt:ratefb:${ticket.id}:3`,
      user: { id: openerId },
      fields: {
        getTextInputValue: (id: string) => (id === 'feedback' ? comment : ''),
      },
    };

    await handleRatingModal(mockPort, db, submitInteraction);

    const auditRows = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.guild_id, guildId), eq(auditLog.kind, 'ticket.rate')));

    expect(auditRows).toHaveLength(1);
    expect(auditRows[0].actor_id).toBe(openerId);
    expect(auditRows[0].target).toBe(ticket.id);
    expect(auditRows[0].detail).toEqual({ score: 3 });
    expect(JSON.stringify(auditRows[0].detail)).not.toContain(comment);

    // A repeat submission is refused and must not add another audit row.
    await handleRatingModal(mockPort, db, submitInteraction);

    const auditRowsAfter = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.guild_id, guildId), eq(auditLog.kind, 'ticket.rate')));

    expect(auditRowsAfter).toHaveLength(1);
  });

  it('ratings by DM: allows interaction without guildId, resolves guild from ticket row, opener only', async () => {
    const db = testDb.db;
    const guildId = 'guild-dm-rating-resolve';
    const openerId = 'opener-user-dm';
    const nonOpenerId = 'other-user-dm';

    await db.insert(guilds).values({ guild_id: guildId, name: 'DM Resolve Guild' });
    const [cat] = await db
      .insert(categories)
      .values({
        guild_id: guildId,
        name: 'DM Category',
        parent_channel_id: 'chan-cat-dm',
        mode: 'thread',
      })
      .returning();

    const [ticket] = await db
      .insert(tickets)
      .values({
        guild_id: guildId,
        number: 301,
        category_id: cat.id,
        opener_id: openerId,
        channel_id: 'thread-301',
        status: 'closed',
      })
      .returning();

    const mockPort: any = {
      showModal: vi.fn(),
      replyEphemeral: vi.fn(),
    };

    // 1. Non-opener tries to rate in DM (no guildId on interaction)
    const nonOpenerDmInteraction = {
      guildId: undefined, // DM interaction has no guildId
      customId: `nt:rate:${ticket.id}:4`,
      user: { id: nonOpenerId },
    };

    await handleRatingButton(mockPort, db, nonOpenerDmInteraction);

    expect(mockPort.showModal).not.toHaveBeenCalled();
    expect(mockPort.replyEphemeral).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();

    // 2. Opener clicks rate in DM (no guildId on interaction) -> resolves guild and shows modal
    const openerDmInteraction = {
      guildId: undefined,
      customId: `nt:rate:${ticket.id}:4`,
      user: { id: openerId },
    };

    await handleRatingButton(mockPort, db, openerDmInteraction);

    expect(mockPort.showModal).toHaveBeenCalledTimes(1);
    const modalPayload = mockPort.showModal.mock.calls[0][1];
    expect(modalPayload.customId).toBe(`nt:ratefb:${ticket.id}:4`);

    vi.clearAllMocks();

    // 3. Opener submits modal in DM (no guildId on interaction) -> rating inserted with ticket's guild_id
    const modalDmInteraction = {
      guildId: undefined,
      customId: `nt:ratefb:${ticket.id}:4`,
      user: { id: openerId },
      fields: {
        getTextInputValue: (field: string) => (field === 'feedback' ? 'Great via DM!' : ''),
      },
    };

    await handleRatingModal(mockPort, db, modalDmInteraction);

    expect(mockPort.replyEphemeral).toHaveBeenCalledTimes(1);

    const stored = await db
      .select()
      .from(ratings)
      .where(eq(ratings.ticket_id, ticket.id));

    expect(stored).toHaveLength(1);
    expect(stored[0].guild_id).toBe(guildId);
    expect(stored[0].score).toBe(4);
    expect(stored[0].feedback).toBe('Great via DM!');
  });
});

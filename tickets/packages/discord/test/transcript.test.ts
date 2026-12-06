import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { openTestDb, type TestDbHandle } from '@nakara-tickets/db/test-support';
import {
  guilds,
  guildSettings,
  categories,
  tickets,
  attachments,
  appendMessage,
} from '@nakara-tickets/db';
import { postTranscriptOnClose } from '../src/handlers/transcript.js';
import { runCloseHooks } from '../src/handlers/close-hooks.js';
import type { CloseHookContext } from '../src/types.js';

const GUILD_ID = '123456789012345678';
const LOG_CHANNEL_ID = '999999999999999999';
const DATA_KEY = Buffer.alloc(32, 7);

describe('postTranscriptOnClose (KE)', () => {
  let testEnv: TestDbHandle;
  let db: any;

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

  async function seed(opts: {
    locale?: string;
    logChannelId?: string | null;
    number?: number;
    content?: string;
    authorName?: string;
    withAttachment?: boolean;
  }) {
    const locale = opts.locale ?? 'en';
    const number = opts.number ?? 42;

    await db.insert(guilds).values({ guild_id: GUILD_ID, name: 'Transcript Guild' });
    await db.insert(guildSettings).values({
      guild_id: GUILD_ID,
      locale,
      log_channel_id:
        opts.logChannelId === undefined ? LOG_CHANNEL_ID : opts.logChannelId,
    });

    const [cat] = await db
      .insert(categories)
      .values({
        guild_id: GUILD_ID,
        name: 'Support',
        mode: 'thread',
        parent_channel_id: '888888888888888888',
      })
      .returning();

    const [ticket] = await db
      .insert(tickets)
      .values({
        guild_id: GUILD_ID,
        category_id: cat.id,
        number,
        status: 'closed',
        opener_id: '111111111111111111',
        channel_id: '777777777777777777',
        closed_at: new Date('2026-02-03T04:05:06.000Z'),
        close_reason: 'resolved',
      })
      .returning();

    await appendMessage(db, DATA_KEY, {
      guildId: GUILD_ID,
      ticketId: ticket.id,
      id: `msg-${number}`,
      authorId: '222222222222222222',
      authorName: opts.authorName ?? 'Alice',
      isStaff: false,
      isSystem: false,
      content: opts.content ?? 'Hello from the opener',
    });

    if (opts.withAttachment) {
      await db.insert(attachments).values({
        guild_id: GUILD_ID,
        ticket_id: ticket.id,
        message_id: `msg-${number}`,
        filename: 'screenshot.png',
        content_type: 'image/png',
        size: 1234,
        sha256: 'deadbeef',
        stored: true,
        storage_key: `${GUILD_ID}/${ticket.id}/att`,
      });
    }

    return { ticket, cat };
  }

  function makeCtx(
    ticket: any,
    settings: any,
    sendMessage: any,
    publicOrigin?: string
  ): CloseHookContext {
    return {
      port: { sendMessage } as any,
      db,
      dataKey: DATA_KEY,
      ticket,
      category: {},
      guildSettings: settings,
      actorId: '111111111111111111',
      publicOrigin,
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    };
  }

  it('posts once to the log channel with a transcript-<number>.html file when log_channel_id is set', async () => {
    const { ticket } = await seed({ withAttachment: true });
    const sendMessage = vi.fn().mockResolvedValue({ id: 'sent' });
    const ctx = makeCtx(
      ticket,
      { locale: 'en', log_channel_id: LOG_CHANNEL_ID },
      sendMessage
    );

    await postTranscriptOnClose(ctx, ticket);

    expect(sendMessage).toHaveBeenCalledTimes(1);
    const [channelId, payload] = sendMessage.mock.calls[0];
    expect(channelId).toBe(LOG_CHANNEL_ID);
    expect(payload.content).toBe('Transcript for ticket #42');
    expect(payload.content).not.toContain('\n');
    expect(payload.files).toHaveLength(1);
    expect(payload.files[0].name).toBe('transcript-42.html');

    const html = payload.files[0].attachment.toString('utf8');
    expect(html).toContain('Ticket #42 Transcript');
    expect(html).toContain('111111111111111111');
    expect(html).toContain('Hello from the opener');
    expect(html).toContain('screenshot.png');
    expect(html).toContain(`/api/v1/guilds/${GUILD_ID}/attachments/`);
  });

  it('prefixes attachment links with publicOrigin when it is a valid http(s) origin', async () => {
    const { ticket } = await seed({ withAttachment: true });
    const sendMessage = vi.fn().mockResolvedValue({ id: 'sent' });
    const ctx = makeCtx(
      ticket,
      { locale: 'en', log_channel_id: LOG_CHANNEL_ID },
      sendMessage,
      'https://tickets.example.com/'
    );

    await postTranscriptOnClose(ctx, ticket);

    const html = sendMessage.mock.calls[0][1].files[0].attachment.toString('utf8');
    expect(html).toContain(
      `href="https://tickets.example.com/api/v1/guilds/${GUILD_ID}/attachments/`
    );
    expect(html).not.toContain(`href="/api/v1/guilds/${GUILD_ID}/attachments/`);
  });

  it('keeps attachment links relative when publicOrigin is not set', async () => {
    const { ticket } = await seed({ withAttachment: true });
    const sendMessage = vi.fn().mockResolvedValue({ id: 'sent' });
    const ctx = makeCtx(
      ticket,
      { locale: 'en', log_channel_id: LOG_CHANNEL_ID },
      sendMessage
    );

    await postTranscriptOnClose(ctx, ticket);

    const html = sendMessage.mock.calls[0][1].files[0].attachment.toString('utf8');
    expect(html).toContain(`href="/api/v1/guilds/${GUILD_ID}/attachments/`);
    expect(html).not.toContain('https://tickets.example.com');
  });

  it('ignores a non-http(s) publicOrigin and keeps attachment links relative', async () => {
    const { ticket } = await seed({ withAttachment: true });
    const sendMessage = vi.fn().mockResolvedValue({ id: 'sent' });
    const ctx = makeCtx(
      ticket,
      { locale: 'en', log_channel_id: LOG_CHANNEL_ID },
      sendMessage,
      'ftp://tickets.example.com/'
    );

    await postTranscriptOnClose(ctx, ticket);

    const html = sendMessage.mock.calls[0][1].files[0].attachment.toString('utf8');
    expect(html).toContain(`href="/api/v1/guilds/${GUILD_ID}/attachments/`);
    expect(html).not.toContain('tickets.example.com');
  });

  it('does nothing when log_channel_id is unset', async () => {
    const { ticket } = await seed({ logChannelId: null });
    const sendMessage = vi.fn().mockResolvedValue({ id: 'sent' });
    const ctx = makeCtx(
      ticket,
      { locale: 'en', log_channel_id: null },
      sendMessage
    );

    await postTranscriptOnClose(ctx, ticket);

    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('HTML-escapes a message containing <script>', async () => {
    const { ticket } = await seed({ content: '<script>alert("xss")</script>' });
    const sendMessage = vi.fn().mockResolvedValue({ id: 'sent' });
    const ctx = makeCtx(
      ticket,
      { locale: 'en', log_channel_id: LOG_CHANNEL_ID },
      sendMessage
    );

    await postTranscriptOnClose(ctx, ticket);

    const html = sendMessage.mock.calls[0][1].files[0].attachment.toString('utf8');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('alert(&quot;xss&quot;)');
  });

  it('uses Thai labels for a Thai guild', async () => {
    const { ticket } = await seed({ locale: 'th' });
    const sendMessage = vi.fn().mockResolvedValue({ id: 'sent' });
    const ctx = makeCtx(
      ticket,
      { locale: 'th', log_channel_id: LOG_CHANNEL_ID },
      sendMessage
    );

    await postTranscriptOnClose(ctx, ticket);

    const [, payload] = sendMessage.mock.calls[0];
    expect(payload.content).toBe('Transcript สำหรับตั๋ว #42');

    const html = payload.files[0].attachment.toString('utf8');
    expect(html).toContain('<html lang="th">');
    expect(html).toContain('เปิดโดย');
    expect(html).toContain('สถานะ');
    expect(html).not.toContain('Opened by');
  });

  it('swallows a Discord 50001 error and the close flow still completes', async () => {
    const { ticket } = await seed({});
    const sendMessage = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('Missing Access'), { code: 50001 }));
    const ctx = makeCtx(
      ticket,
      { locale: 'en', log_channel_id: LOG_CHANNEL_ID },
      sendMessage
    );

    let afterHookRan = false;
    const results = await runCloseHooks(ctx, [
      (hookCtx) => postTranscriptOnClose(hookCtx, ticket),
      async () => {
        afterHookRan = true;
      },
    ]);

    expect(results.every((res) => res.status === 'fulfilled')).toBe(true);
    expect(afterHookRan).toBe(true);
    expect(ctx.log.error).toHaveBeenCalled();
  });
});

import { and, eq } from 'drizzle-orm';
import { attachments, inGuild, readMessages } from '@nakara-tickets/db';
import type { CloseHookContext } from '../types.js';
import { t } from '../i18n.js';

const MAX_TRANSCRIPT_BYTES = 8 * 1024 * 1024;

function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatTime(value: unknown): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value as any);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toISOString();
}

function absoluteUrl(publicOrigin: string | undefined, path: string): string {
  if (!publicOrigin) return path;
  let origin: URL;
  try {
    origin = new URL(publicOrigin);
  } catch {
    return path;
  }
  if (origin.protocol !== 'http:' && origin.protocol !== 'https:') return path;
  try {
    return new URL(path, origin.origin).toString();
  } catch {
    return path;
  }
}

function renderTranscript(
  ticket: any,
  messages: any[],
  attsByMsg: Map<string, any[]>,
  locale: string,
  publicOrigin?: string
): string {
  const title = t(locale, 'transcript_title', { number: String(ticket.number) });
  const statusLabel = t(locale, 'transcript_status');
  const openerLabel = t(locale, 'transcript_opener');
  const createdLabel = t(locale, 'transcript_created');
  const closedLabel = t(locale, 'transcript_closed');
  const closeReasonLabel = t(locale, 'transcript_close_reason');
  const attachmentsLabel = t(locale, 'transcript_attachments');
  const staffLabel = t(locale, 'transcript_staff');
  const systemLabel = t(locale, 'transcript_system');

  let messagesHtml = '';
  for (const m of messages) {
    const msgAtts = attsByMsg.get(m.id) ?? [];
    let attLinksHtml = '';
    if (msgAtts.length > 0) {
      const links = msgAtts
        .map((att) => {
          const url = absoluteUrl(
            publicOrigin,
            `/api/v1/guilds/${encodeURIComponent(ticket.guild_id)}/attachments/${encodeURIComponent(att.id)}`
          );
          return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(att.filename)}</a> (${escapeHtml(att.size)} bytes)`;
        })
        .join(', ');
      attLinksHtml = `<div class="attachments">${escapeHtml(attachmentsLabel)}: ${links}</div>`;
    }

    const staffBadge = m.is_staff
      ? `<span class="badge staff">${escapeHtml(staffLabel)}</span> `
      : '';
    const systemBadge = m.is_system
      ? `<span class="badge system">${escapeHtml(systemLabel)}</span> `
      : '';
    const timeStr = escapeHtml(formatTime(m.created_at));

    messagesHtml += `
        <div class="message">
          <div class="header">
            ${staffBadge}${systemBadge}<strong>${escapeHtml(m.author_name)}</strong>
            <span class="timestamp">${timeStr}</span>
          </div>
          <div class="content">${escapeHtml(m.content)}</div>
          ${attLinksHtml}
        </div>`;
  }

  const closedHtml = ticket.closed_at
    ? `<div>${escapeHtml(closedLabel)}: ${escapeHtml(formatTime(ticket.closed_at))}</div>`
    : '';
  const reasonHtml = ticket.close_reason
    ? `<div>${escapeHtml(closeReasonLabel)}: ${escapeHtml(ticket.close_reason)}</div>`
    : '';

  return `<!DOCTYPE html>
<html lang="${locale === 'th' ? 'th' : 'en'}">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #0f172a; color: #f8fafc; margin: 0; padding: 2rem; }
    .container { max-width: 800px; margin: 0 auto; background: #1e293b; border-radius: 8px; padding: 1.5rem; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.3); }
    h1 { margin-top: 0; font-size: 1.5rem; border-bottom: 1px solid #334155; padding-bottom: 0.75rem; color: #38bdf8; }
    .meta { color: #94a3b8; font-size: 0.875rem; margin-bottom: 1.5rem; }
    .message { border-bottom: 1px solid #334155; padding: 0.75rem 0; }
    .message:last-child { border-bottom: none; }
    .header { margin-bottom: 0.25rem; font-size: 0.875rem; }
    .timestamp { color: #64748b; margin-left: 0.5rem; font-size: 0.75rem; }
    .badge { font-size: 0.65rem; padding: 2px 6px; border-radius: 4px; font-weight: bold; }
    .badge.staff { background: #0284c7; color: white; }
    .badge.system { background: #475569; color: white; }
    .content { white-space: pre-wrap; word-break: break-word; line-height: 1.5; color: #e2e8f0; }
    .attachments { margin-top: 0.5rem; font-size: 0.8125rem; color: #38bdf8; }
    .attachments a { color: #38bdf8; text-decoration: underline; }
  </style>
</head>
<body>
  <div class="container">
    <h1>${escapeHtml(title)}</h1>
    <div class="meta">
      <div>${escapeHtml(statusLabel)}: ${escapeHtml(ticket.status)}</div>
      <div>${escapeHtml(openerLabel)}: ${escapeHtml(ticket.opener_id)}</div>
      <div>${escapeHtml(createdLabel)}: ${escapeHtml(formatTime(ticket.created_at))}</div>
      ${closedHtml}
      ${reasonHtml}
    </div>
    <div class="messages">
      ${messagesHtml}
    </div>
  </div>
</body>
</html>`;
}

export async function postTranscriptOnClose(
  ctx: CloseHookContext,
  ticket: any = ctx.ticket
): Promise<void> {
  try {
    const logChannelId = ctx.guildSettings?.log_channel_id;
    // No log channel configured: nothing to post.
    if (!logChannelId) return;
    if (!ticket) return;

    const locale = ctx.guildSettings?.locale ?? 'th';
    const guildId = ticket.guild_id;

    const msgs = await readMessages(ctx.db, ctx.dataKey, guildId, ticket.id);

    const attRows = await ctx.db
      .select()
      .from(attachments)
      .where(and(eq(attachments.ticket_id, ticket.id), inGuild(attachments, guildId)));

    const attsByMsg = new Map<string, any[]>();
    for (const att of attRows) {
      const messageId = att.message_id || '';
      const list = attsByMsg.get(messageId);
      if (list) {
        list.push(att);
      } else {
        attsByMsg.set(messageId, [att]);
      }
    }

    const html = renderTranscript(ticket, msgs, attsByMsg, locale, ctx.publicOrigin);
    const number = String(ticket.number);

    if (Buffer.byteLength(html, 'utf8') > MAX_TRANSCRIPT_BYTES) {
      await ctx.port.sendMessage(logChannelId, {
        content: t(locale, 'transcript_too_large', { number }),
      });
      return;
    }

    await ctx.port.sendMessage(logChannelId, {
      content: t(locale, 'transcript_message', { number }),
      files: [{ attachment: Buffer.from(html, 'utf8'), name: `transcript-${number}.html` }],
    } as any);
  } catch (err) {
    // Transcripts are best-effort: log and let the close flow continue.
    if (typeof ctx.log?.error === 'function') {
      ctx.log.error('Failed to post transcript on close', err);
    } else {
      console.error('Failed to post transcript on close', err);
    }
  }
}

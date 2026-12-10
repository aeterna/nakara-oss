import { and, asc, eq, isNotNull } from 'drizzle-orm';
import {
  formatRongroiCaseNotice,
  guildSettings,
  purgeExpiredRongroiCases,
  rongroiCases,
} from '@nakara-tickets/db';
import type { Job, JobContext } from '../worker.js';

export const rongroiNoticesJob: Job = {
  name: 'rongroi-notices',
  intervalMs: 15 * 1000,
  async run(ctx: JobContext): Promise<void> {
    if (ctx.discord) {
      const pendingRows = await ctx.db
        .select({
          caseRow: rongroiCases,
          channelId: guildSettings.rongroi_channel_id,
          locale: guildSettings.locale,
        })
        .from(rongroiCases)
        .innerJoin(guildSettings, eq(rongroiCases.guild_id, guildSettings.guild_id))
        .where(
          and(
            eq(rongroiCases.notice_state, 'pending'),
            isNotNull(guildSettings.rongroi_channel_id),
          ),
        )
        .orderBy(asc(rongroiCases.last_event_at));

      for (const { caseRow, channelId, locale } of pendingRows) {
        if (!channelId) continue;
        const body = {
          content: formatRongroiCaseNotice(caseRow, locale),
          allowed_mentions: { parse: [] },
        };

        try {
          if (caseRow.notice_message_id) {
            await ctx.discord.editMessage(channelId, caseRow.notice_message_id, body);
            await ctx.db
              .update(rongroiCases)
              .set({ notice_state: 'posted' })
              .where(
                and(
                  eq(rongroiCases.game_server_id, caseRow.game_server_id),
                  eq(rongroiCases.case_id, caseRow.case_id),
                ),
              );
          } else {
            const sent = await ctx.discord.sendMessage(channelId, body);
            await ctx.db
              .update(rongroiCases)
              .set({
                notice_state: 'posted',
                notice_message_id: sent?.id ?? null,
              })
              .where(
                and(
                  eq(rongroiCases.game_server_id, caseRow.game_server_id),
                  eq(rongroiCases.case_id, caseRow.case_id),
                ),
              );
          }
        } catch (err) {
          ctx.log.warn(
            `Rongroi notice failed for guild ${caseRow.guild_id} case ${caseRow.short_code}:`,
            err,
          );
        }
      }
    }

    await purgeExpiredRongroiCases(ctx.db, new Date());
  },
};

export default rongroiNoticesJob;

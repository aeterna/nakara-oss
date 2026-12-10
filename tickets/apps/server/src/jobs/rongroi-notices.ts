import { and, eq, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import {
  formatRongroiCaseNotice,
  guildSettings,
  purgeExpiredRongroiCases,
  rongroiCases,
} from '@nakara-tickets/db';
import type { Job, JobContext } from '../worker.js';

const STALE_POSTING_MS = 5 * 60 * 1000;
const MAX_NOTICE_FAILURES = 10;

function getHttpStatus(err: unknown): number | undefined {
  if (
    err &&
    typeof err === 'object' &&
    'status' in err &&
    typeof (err as { status: unknown }).status === 'number'
  ) {
    return (err as { status: number }).status;
  }
  return undefined;
}

export const rongroiNoticesJob: Job = {
  name: 'rongroi-notices',
  intervalMs: 15 * 1000,
  async run(ctx: JobContext): Promise<void> {
    const now = new Date();
    if (ctx.discord) {
      const staleBefore = new Date(now.getTime() - STALE_POSTING_MS);
      const claimed = await ctx.db
        .update(rongroiCases)
        .set({
          notice_state: 'posting',
          notice_claimed_at: now,
        })
        .where(
          and(
            or(
              and(
                eq(rongroiCases.notice_state, 'pending'),
                or(
                  isNull(rongroiCases.notice_next_attempt_at),
                  lte(rongroiCases.notice_next_attempt_at, now),
                ),
              ),
              and(
                eq(rongroiCases.notice_state, 'posting'),
                or(
                  isNull(rongroiCases.notice_claimed_at),
                  lt(rongroiCases.notice_claimed_at, staleBefore),
                ),
              ),
            ),
            sql`exists (select 1 from ${guildSettings} where ${guildSettings.guild_id} = ${rongroiCases.guild_id} and ${guildSettings.rongroi_channel_id} is not null)`,
          ),
        )
        .returning();

      claimed.sort((a, b) => a.last_event_at.getTime() - b.last_event_at.getTime());

      if (claimed.length > 0) {
        const guildIds = Array.from(new Set(claimed.map((r) => r.guild_id)));
        const settingsRows = await ctx.db
          .select({
            guild_id: guildSettings.guild_id,
            rongroi_channel_id: guildSettings.rongroi_channel_id,
            locale: guildSettings.locale,
          })
          .from(guildSettings)
          .where(inArray(guildSettings.guild_id, guildIds));
        const settingsByGuild = new Map(settingsRows.map((s) => [s.guild_id, s]));

        for (const caseRow of claimed) {
          const settings = settingsByGuild.get(caseRow.guild_id);
          const channelId = settings?.rongroi_channel_id;
          if (!channelId) {
            await ctx.db
              .update(rongroiCases)
              .set({ notice_state: 'pending', notice_claimed_at: null })
              .where(
                and(
                  eq(rongroiCases.game_server_id, caseRow.game_server_id),
                  eq(rongroiCases.case_id, caseRow.case_id),
                ),
              );
            continue;
          }

          const body = {
            content: formatRongroiCaseNotice(caseRow, settings.locale),
            allowed_mentions: { parse: [] },
          };

          let clearedMessageId = false;
          const messageId = caseRow.notice_message_id;
          const channelChanged =
            messageId !== null &&
            caseRow.notice_channel_id !== null &&
            caseRow.notice_channel_id !== channelId;

          try {
            let finalMessageId = messageId;
            if (messageId && !channelChanged) {
              try {
                await ctx.discord.editMessage(channelId, messageId, body);
              } catch (editErr) {
                const status = getHttpStatus(editErr);
                if (status === 404 || status === 403) {
                  clearedMessageId = true;
                  await ctx.db
                    .update(rongroiCases)
                    .set({ notice_message_id: null, notice_channel_id: null })
                    .where(
                      and(
                        eq(rongroiCases.game_server_id, caseRow.game_server_id),
                        eq(rongroiCases.case_id, caseRow.case_id),
                      ),
                    );
                  const sent = await ctx.discord.sendMessage(channelId, body);
                  finalMessageId = sent?.id ?? null;
                } else {
                  throw editErr;
                }
              }
            } else {
              const sent = await ctx.discord.sendMessage(channelId, body);
              finalMessageId = sent?.id ?? null;
            }

            await ctx.db
              .update(rongroiCases)
              .set({
                notice_message_id: finalMessageId,
                notice_channel_id: channelId,
                notice_failures: 0,
                notice_claimed_at: null,
                notice_next_attempt_at: null,
                notice_state: sql`case when ${rongroiCases.last_event_at} = ${caseRow.last_event_at} and ${rongroiCases.notice_state} = 'posting' then 'posted' else 'pending' end`,
              })
              .where(
                and(
                  eq(rongroiCases.game_server_id, caseRow.game_server_id),
                  eq(rongroiCases.case_id, caseRow.case_id),
                ),
              );
          } catch (err) {
            ctx.log.warn(
              `Rongroi notice failed for guild ${caseRow.guild_id} case ${caseRow.short_code}:`,
              err,
            );
            const failedAt = new Date();
            await ctx.db
              .update(rongroiCases)
              .set({
                ...(clearedMessageId ? { notice_message_id: null, notice_channel_id: null } : {}),
                notice_failures: sql`case when ${rongroiCases.notice_state} = 'posting' then ${rongroiCases.notice_failures} + 1 else 0 end`,
                notice_claimed_at: null,
                notice_next_attempt_at: sql`case when ${rongroiCases.notice_state} = 'posting' and ${rongroiCases.notice_failures} + 1 < ${MAX_NOTICE_FAILURES} then ${failedAt}::timestamptz + (least(15 * power(2, least(${rongroiCases.notice_failures}, 10)), 3600) * interval '1 second') else null end`,
                notice_state: sql`case when ${rongroiCases.notice_state} = 'posting' and ${rongroiCases.notice_failures} + 1 >= ${MAX_NOTICE_FAILURES} then 'failed' else 'pending' end`,
              })
              .where(
                and(
                  eq(rongroiCases.game_server_id, caseRow.game_server_id),
                  eq(rongroiCases.case_id, caseRow.case_id),
                ),
              );
          }
        }
      }
    }

    await purgeExpiredRongroiCases(ctx.db, now);
  },
};

export default rongroiNoticesJob;

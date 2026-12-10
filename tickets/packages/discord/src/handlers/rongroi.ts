import type { DiscordPort } from '../types.js';
import type { TicketsDb } from '@nakara-tickets/db';
import { findRongroiCasesByPrefix, formatRongroiCaseNotice, getSettings } from '@nakara-tickets/db';
import { isStaff } from '@nakara-tickets/core';
import { t } from '../i18n.js';

const CODE_RE = /^[0-9a-f]{8,32}$/;

function extractMemberInfo(interaction: any): { permissions: bigint; roleIds: string[] } {
  const rawPerm = interaction.memberPermissions ?? interaction.member?.permissions?.bitfield;
  let permissions = 0n;
  if (typeof rawPerm === 'bigint') permissions = rawPerm;
  else if (rawPerm != null) {
    try { permissions = BigInt(rawPerm); } catch { permissions = 0n; }
  }

  let roleIds: string[] = [];
  if (Array.isArray(interaction.memberRoleIds)) roleIds = interaction.memberRoleIds;
  else if (Array.isArray(interaction.member?.roles)) roleIds = interaction.member.roles;
  else if (interaction.member?.roles?.cache) roleIds = Array.from(interaction.member.roles.cache.keys()) as string[];

  return { permissions, roleIds };
}

async function sendEphemeral(port: DiscordPort, interaction: any, content: string): Promise<void> {
  if (typeof interaction?.editReply === 'function' && interaction.deferred) await interaction.editReply({ content });
  else if (typeof interaction?.reply === 'function' && !interaction.replied) await interaction.reply({ content, ephemeral: true });
  else if (port?.replyEphemeral) await port.replyEphemeral(interaction, content);
  else if (port?.editReply) await port.editReply(interaction, { content });
}

export async function handleRongroiCaseCommand(port: DiscordPort, db: TicketsDb, interaction: any): Promise<void> {
  if (typeof interaction?.deferReply === 'function' && !interaction.deferred) {
    await interaction.deferReply({ ephemeral: true });
  } else if (port?.deferReply) {
    try { await port.deferReply(interaction, { ephemeral: true }); } catch {}
  }

  const guildId = interaction.guildId;
  let locale = 'th';
  let viewerRoleIds: string[] = [];
  try {
    const settings = await getSettings(db, guildId);
    if (settings?.locale) locale = settings.locale;
    if (Array.isArray(settings?.rongroi_viewer_role_ids)) viewerRoleIds = settings.rongroi_viewer_role_ids;
  } catch {}

  const { permissions, roleIds } = extractMemberInfo(interaction);
  if (!isStaff({ permissions, roleIds, staffRoleIds: viewerRoleIds })) {
    await sendEphemeral(port, interaction, t(locale, 'rongroi_no_permission'));
    return;
  }

  const rawCode = typeof interaction.options?.getString === 'function'
    ? interaction.options.getString('code')
    : interaction.options?.get?.('code')?.value ?? interaction.options?.code;
  const code = typeof rawCode === 'string' ? rawCode.trim().toLowerCase() : '';
  if (!CODE_RE.test(code)) {
    await sendEphemeral(port, interaction, t(locale, 'rongroi_invalid_code'));
    return;
  }

  const matches = await findRongroiCasesByPrefix(db, guildId, code);
  if (matches.length === 0) return sendEphemeral(port, interaction, t(locale, 'rongroi_not_found'));
  if (matches.length > 1) return sendEphemeral(port, interaction, t(locale, 'rongroi_ambiguous'));
  await sendEphemeral(port, interaction, formatRongroiCaseNotice(matches[0], locale));
}

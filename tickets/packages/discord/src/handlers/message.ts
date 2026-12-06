import type { TicketsDb } from '@nakara-tickets/db';
import { getCategory, getSettings, getTicketByChannel, appendMessage } from '@nakara-tickets/db';
import { isStaff } from '@nakara-tickets/core';
import { t } from '../i18n.js';

function extractMemberInfo(member: any): { permissions: bigint; roleIds: string[] } {
  let permissions = 0n;
  if (typeof member?.permissions === 'bigint') {
    permissions = member.permissions;
  } else if (member?.permissions != null) {
    try {
      permissions = BigInt(member.permissions);
    } catch {
      permissions = 0n;
    }
  } else if (member?.permissions?.bitfield != null) {
    try {
      permissions = BigInt(member.permissions.bitfield);
    } catch {
      permissions = 0n;
    }
  }

  let roleIds: string[] = [];
  if (Array.isArray(member?.roleIds)) {
    roleIds = member.roleIds;
  } else if (Array.isArray(member?.roles)) {
    roleIds = member.roles;
  } else if (member?.roles?.cache) {
    roleIds = Array.from(member.roles.cache.keys()) as string[];
  }

  return { permissions, roleIds };
}

export async function handleMessageCreate(
  db: TicketsDb,
  dataKey: Buffer,
  message: {
    id: string;
    guildId?: string;
    channelId?: string;
    content?: string;
    author?: { id: string; username?: string; bot?: boolean };
    member?: any;
    guild?: { id: string };
    channel?: { id: string };
  }
): Promise<void> {
  if (message.author?.bot) {
    return;
  }

  const guildId = message.guildId ?? message.guild?.id;
  const channelId = message.channelId ?? message.channel?.id;
  if (!guildId || !channelId) {
    return;
  }

  let ticket: any;
  try {
    ticket = await getTicketByChannel(db, guildId, channelId);
  } catch {
    return;
  }
  if (!ticket) {
    return;
  }

  let staffRoleIds: string[] = [];
  try {
    const category = await getCategory(db, guildId, ticket.category_id);
    staffRoleIds = (category?.staff_role_ids ?? []) as string[];
  } catch {}

  const memberInfo = extractMemberInfo(message.member);
  const userIsStaff = isStaff({
    permissions: memberInfo.permissions,
    roleIds: memberInfo.roleIds,
    staffRoleIds,
  });

  let locale = 'th';
  try {
    const settings = await getSettings(db, guildId);
    if (settings?.locale) locale = settings.locale;
  } catch {}

  await appendMessage(db, dataKey, {
    guildId,
    ticketId: ticket.id,
    id: message.id,
    authorId: message.author?.id ?? 'unknown',
    authorName: message.author?.username ?? t(locale, 'unknown_user_fallback'),
    isStaff: userIsStaff,
    isSystem: false,
    content: message.content ?? '',
  });
}

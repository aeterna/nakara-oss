import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { openTestDb } from '@nakara-tickets/db/test-support';
import { guilds, guildSettings, gameServers, rongroiCases } from '@nakara-tickets/db';
import { ADMINISTRATOR, MANAGE_GUILD } from '@nakara-tickets/core';
import { getSlashCommands, handleInteraction } from '../src/gateway.js';
import type { DiscordPort, StartGatewayDeps } from '../src/types.js';

const GUILD_ID = '111111111111111111';
const VIEWER_ROLE = '555555555555555555';
const CASE_A = 'abcd1234000000000000000000000001';
const CASE_B = 'abcd1234000000000000000000000002';

describe('/rongroi case slash command', () => {
  let env: Awaited<ReturnType<typeof openTestDb>>;
  let db: any;
  let serverId: string;

  beforeAll(async () => { env = await openTestDb(); db = env.db; });
  afterAll(async () => { await env.close(); });
  beforeEach(async () => {
    await env.reset();
    await db.insert(guilds).values({ guild_id: GUILD_ID, name: 'Test Guild' });
    await db.insert(guildSettings).values({ guild_id: GUILD_ID, locale: 'en', rongroi_viewer_role_ids: [VIEWER_ROLE] });
    const [srv] = await db.insert(gameServers).values({ guild_id: GUILD_ID, name: 'Main', secret_enc: Buffer.from([1]), confirmed: true }).returning();
    serverId = srv.id;
  });

  function makeInteraction(opts: { guildId?: string; permissions?: bigint; roleIds?: string[]; code: string }) {
    const editReply = vi.fn().mockResolvedValue(undefined);
    const interaction: any = {
      guildId: opts.guildId ?? GUILD_ID, commandName: 'rongroi', isChatInputCommand: () => true,
      memberPermissions: opts.permissions ?? 0n, memberRoleIds: opts.roleIds ?? [],
      options: { getSubcommand: () => 'case', getString: (n: string) => (n === 'code' ? opts.code : null) },
      deferred: true, deferReply: vi.fn().mockResolvedValue(undefined), editReply,
    };
    return { interaction, editReply };
  }

  const makeDeps = (allowedGuildIds: string[] = [GUILD_ID]): StartGatewayDeps => ({
    db, pool: {} as any, dataKey: Buffer.alloc(32, 1), appId: 'app-1', token: 'tok',
    allowedGuildIds, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  });

  it('registers /rongroi case command', () => {
    const cmd = getSlashCommands().find((c) => c.name === 'rongroi');
    expect(cmd?.options?.[0]?.name).toBe('case');
    expect(cmd?.options?.[0]?.options?.[0]?.name).toBe('code');
  });

  it('enforces permission for admin, manage server, viewer role, or neither', async () => {
    await db.insert(rongroiCases).values({
      guild_id: GUILD_ID, game_server_id: serverId, case_id: CASE_A, short_code: CASE_A.slice(0, 8),
      opened_by: 'staff:1', opened_at: new Date(), last_event_at: new Date(), notice_state: 'posted',
    });
    const deps = makeDeps();

    const denied = makeInteraction({ permissions: 0n, roleIds: [], code: 'abcd1234' });
    await handleInteraction({} as DiscordPort, deps, denied.interaction);
    expect(denied.editReply.mock.calls[0][0].content).toContain('permission');

    const byRole = makeInteraction({ permissions: 0n, roleIds: [VIEWER_ROLE], code: 'abcd1234' });
    await handleInteraction({} as DiscordPort, deps, byRole.interaction);
    expect(byRole.editReply.mock.calls[0][0].content).toContain('abcd1234');

    const byManage = makeInteraction({ permissions: MANAGE_GUILD, roleIds: [], code: 'abcd1234' });
    await handleInteraction({} as DiscordPort, deps, byManage.interaction);
    expect(byManage.editReply.mock.calls[0][0].content).toContain('abcd1234');

    const byAdmin = makeInteraction({ permissions: ADMINISTRATOR, roleIds: [], code: 'abcd1234' });
    await handleInteraction({} as DiscordPort, deps, byAdmin.interaction);
    expect(byAdmin.editReply.mock.calls[0][0].content).toContain('abcd1234');
  });

  it('does not leak cases across guilds', async () => {
    const GUILD_B = '222222222222222222';
    await db.insert(guilds).values({ guild_id: GUILD_B, name: 'Other Guild' });
    await db.insert(guildSettings).values({ guild_id: GUILD_B, locale: 'en' });
    await db.insert(rongroiCases).values({
      guild_id: GUILD_ID, game_server_id: serverId, case_id: CASE_A, short_code: CASE_A.slice(0, 8),
      opened_by: 'staff:1', opened_at: new Date(), last_event_at: new Date(), notice_state: 'posted',
    });

    const otherLookup = makeInteraction({ guildId: GUILD_B, permissions: ADMINISTRATOR, code: 'abcd1234' });
    await handleInteraction({} as DiscordPort, makeDeps([GUILD_ID, GUILD_B]), otherLookup.interaction);
    expect(otherLookup.editReply.mock.calls[0][0].content).toContain('not found');
  });

  it('handles prefix lookup: none, many (ambiguous), and one', async () => {
    await db.insert(rongroiCases).values([
      { guild_id: GUILD_ID, game_server_id: serverId, case_id: CASE_A, short_code: CASE_A.slice(0, 8), opened_by: 'staff:1', opened_at: new Date(), last_event_at: new Date(), notice_state: 'posted' },
      { guild_id: GUILD_ID, game_server_id: serverId, case_id: CASE_B, short_code: CASE_B.slice(0, 8), opened_by: 'staff:2', opened_at: new Date(), last_event_at: new Date(), notice_state: 'posted' },
    ]);
    const deps = makeDeps();

    const none = makeInteraction({ permissions: ADMINISTRATOR, code: '99999999' });
    await handleInteraction({} as DiscordPort, deps, none.interaction);
    expect(none.editReply.mock.calls[0][0].content).toContain('not found');

    const many = makeInteraction({ permissions: ADMINISTRATOR, code: 'abcd1234' });
    await handleInteraction({} as DiscordPort, deps, many.interaction);
    expect(many.editReply.mock.calls[0][0].content).toContain('Ambiguous');

    const one = makeInteraction({ permissions: ADMINISTRATOR, code: CASE_B });
    await handleInteraction({} as DiscordPort, deps, one.interaction);
    expect(one.editReply.mock.calls[0][0].content).toContain('staff:2');
  });
});

import { eq, type SQL } from 'drizzle-orm';
import type { AnyPgTable, AnyPgColumn, PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema.js';

export * from './schema.js';

export type TicketsDb = PgDatabase<PgQueryResultHKT, typeof schema>;

export function inGuild<T extends AnyPgTable & { guild_id: AnyPgColumn }>(table: T, guildId: string): SQL {
  return eq(table.guild_id, guildId);
}

export * from './queries/audit.js';
export * from './queries/errors.js';
export * from './queries/guilds.js';
export * from './queries/categories.js';
export * from './queries/tickets.js';
export * from './queries/messages.js';
export * from './queries/privacy.js';
export * from './queries/gate.js';
export * from './queries/pulse.js';
export * from './queries/rongroi.js';
export * from './queries/sla.js';

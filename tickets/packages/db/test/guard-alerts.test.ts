import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';

const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));
const GUILD = 'guild-guard-alerts';

let client: PGlite;

beforeAll(async () => {
  client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder });
}, 60_000);

afterAll(async () => {
  await client.close();
});

describe('0003_guard_alerts migration', () => {
  it('creates guard_alerts with expected columns, defaults, and guild cascade FK', async () => {
    const cols = await client.query<{ column_name: string; is_nullable: string }>(
      "SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'guard_alerts';"
    );
    const byName = new Map(cols.rows.map((r) => [r.column_name, r.is_nullable]));
    expect(Array.from(byName.keys()).sort()).toEqual([
      'checks',
      'enabled',
      'guild_id',
      'interval_minutes',
      'last_sent_at',
      'updated_at',
      'webhook_enc',
    ]);
    expect(byName.get('webhook_enc')).toBe('YES');
    expect(byName.get('last_sent_at')).toBe('YES');
    expect(byName.get('enabled')).toBe('NO');
    expect(byName.get('checks')).toBe('NO');
    expect(byName.get('interval_minutes')).toBe('NO');

    await client.query('INSERT INTO "guilds" ("guild_id", "name") VALUES ($1, $2);', [GUILD, 'Guard Guild']);
    const inserted = await client.query<{
      enabled: boolean;
      webhook_enc: string | null;
      checks: string[];
      interval_minutes: number;
      last_sent_at: Date | null;
      updated_at: Date;
    }>('INSERT INTO "guard_alerts" ("guild_id") VALUES ($1) RETURNING *;', [GUILD]);

    expect(inserted.rows[0]).toMatchObject({
      enabled: false,
      webhook_enc: null,
      checks: [],
      interval_minutes: 15,
      last_sent_at: null,
    });
    expect(inserted.rows[0]?.updated_at).toBeTruthy();

    await client.query('DELETE FROM "guilds" WHERE "guild_id" = $1;', [GUILD]);
    const afterDelete = await client.query('SELECT * FROM "guard_alerts" WHERE "guild_id" = $1;', [GUILD]);
    expect(afterDelete.rows).toHaveLength(0);
  });
});

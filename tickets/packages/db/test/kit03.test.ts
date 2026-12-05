import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';

const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));

const GUILD = 'guild-kit03';
const SERVER = '11111111-1111-1111-1111-111111111111';
const CATEGORY = '22222222-2222-2222-2222-222222222222';
const TICKET = '33333333-3333-3333-3333-333333333333';
const APPLICATION = '44444444-4444-4444-4444-444444444444';

let client: PGlite;

beforeAll(async () => {
  client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder });
}, 60_000);

afterAll(async () => {
  await client.close();
});

async function seedIds() {
  await client.query(
    'INSERT INTO "guilds" ("guild_id", "name") VALUES ($1, $2) ON CONFLICT DO NOTHING;',
    [GUILD, 'Kit 0.3']
  );
  await client.query(
    'INSERT INTO "game_servers" ("id", "guild_id", "name", "secret_enc") VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING;',
    [SERVER, GUILD, 'Test server', Buffer.from([0])]
  );
  await client.query(
    'INSERT INTO "categories" ("id", "guild_id", "name", "parent_channel_id") VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING;',
    [CATEGORY, GUILD, 'Support', 'channel-1']
  );
  await client.query(
    'INSERT INTO "tickets" ("id", "guild_id", "number", "category_id", "opener_id", "channel_id") VALUES ($1, $2, 1, $3, $4, $5) ON CONFLICT DO NOTHING;',
    [TICKET, GUILD, CATEGORY, 'user-1', 'channel-2']
  );
  await client.query(
    'INSERT INTO "gate_applications" ("id", "guild_id", "user_id", "answers_enc", "consent_version", "consent_at", "under_20") VALUES ($1, $2, $3, $4, 1, now(), false) ON CONFLICT DO NOTHING;',
    [APPLICATION, GUILD, 'user-1', Buffer.from([1])]
  );
}

function insertAction(values: {
  ticketId: string | null;
  applicationId: string | null;
  action: string;
}) {
  return client.query(
    'INSERT INTO "game_actions" ("guild_id", "ticket_id", "application_id", "server_id", "action", "requested_by", "expires_at") VALUES ($1, $2, $3, $4, $5, $6, now() + interval \'1 minute\') RETURNING "id";',
    [GUILD, values.ticketId, values.applicationId, SERVER, values.action, 'staff-1']
  );
}

describe('Kit 0.3 schema acceptance tests', () => {
  it('0002_kit03 applies on pglite and creates the Gate, Pulse and SLA tables', async () => {
    const { rows } = await client.query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public';"
    );
    const tables = rows.map((r) => r.table_name);

    for (const table of [
      'gate_settings',
      'gate_applications',
      'gate_link_codes',
      'gate_consents',
      'pulse_settings',
      'pulse_events',
      'pulse_players',
      'sla_settings',
    ]) {
      expect(tables, `table ${table} must exist after 0002_kit03`).toContain(table);
    }

    const enumRows = await client.query<{ enumlabel: string }>(
      "SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'gate_status';"
    );
    expect(enumRows.rows.map((r) => r.enumlabel).sort()).toEqual(
      ['approved', 'pending', 'rejected', 'revoked', 'withdrawn']
    );
  });

  it('game_actions.ticket_id is nullable, application_id is an FK to gate_applications, and SLA columns exist', async () => {
    const actionCols = await client.query<{ column_name: string; is_nullable: string }>(
      "SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'game_actions';"
    );
    const byName = new Map(actionCols.rows.map((r) => [r.column_name, r]));
    expect(byName.get('ticket_id')?.is_nullable).toBe('YES');
    expect(byName.get('application_id')?.is_nullable).toBe('YES');

    const fk = await client.query<{ confdeltype: string }>(
      `SELECT confdeltype FROM pg_constraint
       WHERE conrelid = 'game_actions'::regclass AND contype = 'f'
         AND conname = 'game_actions_application_id_gate_applications_id_fk';`
    );
    expect(fk.rows[0]?.confdeltype).toBe('n');

    const slaCols = await client.query<{ column_name: string; is_nullable: string }>(
      "SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'sla_settings';"
    );
    const sla = new Map(slaCols.rows.map((r) => [r.column_name, r]));
    expect(sla.get('first_response_minutes')?.is_nullable).toBe('YES');
    expect(sla.get('resolve_hours')?.is_nullable).toBe('YES');

    const ticketCols = await client.query<{ column_name: string; is_nullable: string }>(
      "SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'tickets' AND column_name = 'first_response_at';"
    );
    expect(ticketCols.rows[0]?.is_nullable).toBe('YES');
  });

  it('game_actions CHECK accepts a ticket action and a gate action with neither id', async () => {
    await seedIds();

    await expect(
      insertAction({ ticketId: TICKET, applicationId: null, action: 'player.info' })
    ).resolves.toBeDefined();

    await expect(
      insertAction({ ticketId: null, applicationId: null, action: 'gate.revoke' })
    ).resolves.toBeDefined();

    await expect(
      insertAction({ ticketId: null, applicationId: APPLICATION, action: 'gate.approve' })
    ).resolves.toBeDefined();
  });

  it('game_actions CHECK refuses a ticket-less non-gate action and refuses both ids set', async () => {
    await seedIds();

    await expect(
      insertAction({ ticketId: null, applicationId: null, action: 'player.info' })
    ).rejects.toThrow();

    await expect(
      insertAction({ ticketId: TICKET, applicationId: APPLICATION, action: 'gate.approve' })
    ).rejects.toThrow();
  });
});

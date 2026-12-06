import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { and, eq } from 'drizzle-orm';
import * as schema from '../src/schema.js';
import {
  guilds,
  guildSettings,
  gameServers,
  blocks,
  gateApplications,
  gateConsents,
  gateLinkCodes,
  gateSettings,
  gameActions,
  getGateSettings,
  putGateSettings,
  createGateApplication,
  getGateApplication,
  listGateApplications,
  listUserGateApplications,
  withdrawGateApplication,
  approveGateApplication,
  rejectGateApplication,
  revokeGateApplication,
  recordGateConsent,
  recordGateActionResult,
  createGateLinkCode,
  linkGateCode,
  expireGateLinkCodes,
  hashGateLinkCode,
  deleteUserData,
  exportGuild,
  purgeExpired,
  type TicketsDb,
} from '../src/index.js';

const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));

const GUILD = 'guild-gate';
const GUILD_2 = 'guild-gate-2';
const SERVER = '11111111-1111-1111-1111-111111111111';
const SERVER_2 = '22222222-2222-2222-2222-222222222222';
const USER = 'user-gate-1';
const USER_2 = 'user-gate-2';
const STAFF = 'staff-gate';
const KEY = Buffer.alloc(32, 9);

const ALL_TABLES = [
  'attachments',
  'audit_log',
  'blocks',
  'bridge_nonces',
  'categories',
  'data_requests',
  'game_actions',
  'game_servers',
  'gate_applications',
  'gate_consents',
  'gate_link_codes',
  'gate_settings',
  'guild_settings',
  'guilds',
  'messages',
  'pair_codes',
  'panels',
  'pulse_events',
  'pulse_players',
  'pulse_settings',
  'ratings',
  'sessions',
  'sla_settings',
  'tags',
  'ticket_members',
  'tickets',
];

let client: PGlite;
let db: TicketsDb;

beforeAll(async () => {
  client = new PGlite();
  await migrate(drizzle(client), { migrationsFolder });
  db = drizzle(client, { schema }) as TicketsDb;
}, 60_000);

afterAll(async () => {
  await client.close();
});

beforeEach(async () => {
  await client.exec(`TRUNCATE ${ALL_TABLES.join(', ')} RESTART IDENTITY CASCADE;`);

  await db.insert(guilds).values([
    { guild_id: GUILD, name: 'Gate Guild' },
    { guild_id: GUILD_2, name: 'Gate Guild 2' },
  ]);
  await db.insert(gameServers).values([
    { id: SERVER, guild_id: GUILD, name: 'Server 1', secret_enc: Buffer.from([0]) },
    { id: SERVER_2, guild_id: GUILD_2, name: 'Server 2', secret_enc: Buffer.from([1]) },
  ]);
  await db.insert(guildSettings).values([
    { guild_id: GUILD, retention_days: 90 },
    { guild_id: GUILD_2, retention_days: 30 },
  ]);
});

async function enableGate(
  guildId: string = GUILD,
  serverId: string | null = SERVER,
  consentText: string = 'Consent v1',
) {
  return await putGateSettings(db, guildId, {
    enabled: true,
    serverId,
    consentText,
    questions: [{ id: 'q1', label: 'Why?', kind: 'short', required: true }],
  });
}

function createApplication(
  overrides: Partial<Parameters<typeof createGateApplication>[2]> = {},
) {
  return createGateApplication(db, KEY, {
    guildId: GUILD,
    userId: USER,
    answers: { q1: 'Because' },
    consent: true,
    consentVersion: 1,
    under20: false,
    ...overrides,
  });
}

async function actionsFor(applicationId: string) {
  return await db
    .select()
    .from(gameActions)
    .where(eq(gameActions.application_id, applicationId));
}

describe('Gate settings', () => {
  it('creates, reads and bumps consent_version only when consent_text changes', async () => {
    expect(await getGateSettings(db, GUILD)).toBeNull();

    const created = await putGateSettings(db, GUILD, {
      enabled: true,
      serverId: SERVER,
      consentText: 'First text',
      questions: [{ id: 'q1', label: 'Why?', kind: 'short', required: true }],
    });

    expect(created.guild_id).toBe(GUILD);
    expect(created.enabled).toBe(true);
    expect(created.server_id).toBe(SERVER);
    expect(created.consent_text).toBe('First text');
    expect(created.consent_version).toBe(1);
    expect(created.apply_open).toBe(true);

    const unchanged = await putGateSettings(db, GUILD, {
      enabled: false,
      consentText: 'First text',
    });
    expect(unchanged.enabled).toBe(false);
    expect(unchanged.consent_version).toBe(1);

    const bumped = await putGateSettings(db, GUILD, { consentText: 'Second text' });
    expect(bumped.consent_version).toBe(2);
    expect(bumped.enabled).toBe(false);

    const fetched = await getGateSettings(db, GUILD);
    expect(fetched?.consent_text).toBe('Second text');
    expect(fetched?.consent_version).toBe(2);
  });

  it('requires consent_text to create settings', async () => {
    await expect(putGateSettings(db, GUILD, { enabled: true })).rejects.toMatchObject({
      code: 'invalid_transition',
    });
  });

  it('refuses a server_id that is missing or belongs to another guild', async () => {
    await expect(
      putGateSettings(db, GUILD, {
        consentText: 'Cross guild',
        serverId: SERVER_2,
      }),
    ).rejects.toMatchObject({ code: 'not_found' });

    await expect(
      putGateSettings(db, GUILD, {
        consentText: 'Missing server',
        serverId: '00000000-0000-0000-0000-000000000000',
      }),
    ).rejects.toMatchObject({ code: 'not_found' });

    expect(await getGateSettings(db, GUILD)).toBeNull();

    await enableGate();
    await expect(
      putGateSettings(db, GUILD, {
        consentText: 'Still cross guild',
        serverId: SERVER_2,
      }),
    ).rejects.toMatchObject({ code: 'not_found' });

    const settings = await getGateSettings(db, GUILD);
    expect(settings?.server_id).toBe(SERVER);
    expect(settings?.consent_text).toBe('Consent v1');
  });

  it('never lowers consent_version', async () => {
    await enableGate();
    const before = await getGateSettings(db, GUILD);

    await expect(
      putGateSettings(db, GUILD, { consentVersion: 0 }),
    ).rejects.toMatchObject({ code: 'invalid_transition' });
    await expect(
      putGateSettings(db, GUILD, { consentVersion: 0, consentText: 'Text v0' }),
    ).rejects.toMatchObject({ code: 'invalid_transition' });

    const after = await getGateSettings(db, GUILD);
    expect(after?.consent_version).toBe(before?.consent_version);
    expect(after?.consent_text).toBe(before?.consent_text);
  });

  it('creates settings safely when two writers race on the same guild', async () => {
    const seeded = await enableGate();
    let firstGateSettingsSelect = true;

    // Pretend the first SELECT saw no row even though another writer committed one.
    const tx = new Proxy(db, {
      get(target, prop) {
        if (prop === 'select') {
          return (...args: any[]) => {
            const query = (target.select as any).call(target, ...args);
            return new Proxy(query, {
              get(builder, key) {
                if (key === 'from') {
                  return (table: unknown) => {
                    if (table === gateSettings && firstGateSettingsSelect) {
                      firstGateSettingsSelect = false;
                      return {
                        where: () => ({
                          limit: async () => [],
                        }),
                      };
                    }
                    return (builder.from as any).call(builder, table);
                  };
                }
                const value = Reflect.get(builder, key, builder);
                return typeof value === 'function' ? value.bind(builder) : value;
              },
            });
          };
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const racingDb = {
      transaction: async (callback: any) => await callback(tx),
    } as unknown as TicketsDb;

    const updated = await putGateSettings(racingDb, GUILD, {
      consentText: 'Raced win',
      serverId: SERVER,
    });

    expect(updated.consent_text).toBe('Raced win');
    expect(updated.consent_version).toBe(seeded.consent_version + 1);
    const rows = await db
      .select()
      .from(gateSettings)
      .where(eq(gateSettings.guild_id, GUILD));
    expect(rows).toHaveLength(1);
  });
});

describe('Gate applications', () => {
  beforeEach(async () => {
    await enableGate();
  });

  it('creates a pending application with sealed answers and a consent record', async () => {
    const application = await createApplication();

    expect(application.status).toBe('pending');
    expect(Buffer.isBuffer(application.answers_enc)).toBe(true);
    expect(application.answers_enc.toString('utf8')).not.toContain('Because');

    const view = await getGateApplication(db, KEY, GUILD, application.id);
    expect(view.answers).toEqual({ q1: 'Because' });
    expect(view.guardian).toBeNull();
    expect(view.review_note).toBeNull();

    const consents = await db
      .select()
      .from(gateConsents)
      .where(eq(gateConsents.application_id, application.id));
    expect(consents).toHaveLength(1);
    expect(consents[0]).toMatchObject({ consent_version: 1, guardian: false });
  });

  it('seals and returns guardian data for an under-20 application', async () => {
    const application = await createApplication({
      userId: USER_2,
      under20: true,
      guardian: { name: 'Guardian', relation: 'parent', consent: true },
    });

    expect(application.guardian_consent_at).toBeTruthy();
    expect(application.guardian_enc?.toString('utf8')).not.toContain('Guardian');

    const view = await getGateApplication(db, KEY, GUILD, application.id);
    expect(view.guardian).toEqual({ name: 'Guardian', relation: 'parent' });

    const consents = await db
      .select()
      .from(gateConsents)
      .where(eq(gateConsents.application_id, application.id));
    expect(consents).toHaveLength(1);
    expect(consents[0].guardian).toBe(true);
  });

  it('refuses missing consent, stale consent, under-20 without guardian, blocks, and duplicates', async () => {
    await expect(createApplication({ consent: false })).rejects.toMatchObject({
      code: 'consent_required',
    });
    await expect(createApplication({ consentVersion: 99 })).rejects.toMatchObject({
      code: 'consent_outdated',
    });
    await expect(createApplication({ under20: true })).rejects.toMatchObject({
      code: 'guardian_required',
    });

    await db.insert(blocks).values({
      guild_id: GUILD,
      user_id: USER,
      reason: 'spam',
      created_by: STAFF,
    });
    await expect(createApplication()).rejects.toMatchObject({ code: 'blocked' });

    await createApplication({ userId: USER_2 });
    await expect(createApplication({ userId: USER_2 })).rejects.toMatchObject({
      code: 'already_pending',
    });
  });

  it('refuses creation as closed when settings are missing, disabled or not accepting applications', async () => {
    await expect(
      createApplication({ guildId: GUILD_2, userId: USER }),
    ).rejects.toMatchObject({ code: 'closed' });

    await putGateSettings(db, GUILD, { enabled: false });
    await expect(createApplication({ userId: USER })).rejects.toMatchObject({
      code: 'closed',
    });

    await putGateSettings(db, GUILD, { enabled: true, applyOpen: false });
    await expect(createApplication({ userId: USER })).rejects.toMatchObject({
      code: 'closed',
    });
  });

  it('maps a pending-unique-index race to already_pending', async () => {
    const duplicate = Object.assign(new Error('duplicate key value violates unique constraint'), {
      code: '23505',
    });
    const tx = new Proxy(db, {
      get(target, prop) {
        if (prop === 'insert') {
          return (table: unknown) => {
            if (table === gateApplications) {
              return {
                values: () => ({
                  returning: async () => {
                    throw duplicate;
                  },
                }),
              };
            }
            return (target.insert as any).call(target, table);
          };
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const racingDb = {
      transaction: async (callback: any) => await callback(tx),
    } as unknown as TicketsDb;

    await expect(
      createGateApplication(racingDb, KEY, {
        guildId: GUILD,
        userId: USER,
        answers: { q1: 'race' },
        consent: true,
        consentVersion: 1,
        under20: false,
      }),
    ).rejects.toMatchObject({ code: 'already_pending' });
  });

  it('lists applications for staff without answers and for one user', async () => {
    await createApplication({ userId: USER, answers: { q1: 'first' } });
    await createApplication({ userId: USER_2, answers: { q1: 'second' } });

    const all = await listGateApplications(db, GUILD);
    expect(all).toHaveLength(2);
    expect(Object.keys(all[0])).not.toContain('answers_enc');

    const mine = await listUserGateApplications(db, GUILD, USER);
    expect(mine).toHaveLength(1);
    expect(mine[0].user_id).toBe(USER);
    expect(mine[0].status).toBe('pending');
  });

  it('withdraws only the applicant own pending application and clears answers and guardian data', async () => {
    const application = await createApplication({
      under20: true,
      guardian: { name: 'Guardian', relation: 'parent', consent: true },
    });

    await expect(
      withdrawGateApplication(db, KEY, GUILD, application.id, USER_2),
    ).rejects.toMatchObject({ code: 'not_found' });

    const withdrawn = await withdrawGateApplication(db, KEY, GUILD, application.id, USER);
    expect(withdrawn.status).toBe('withdrawn');

    const view = await getGateApplication(db, KEY, GUILD, application.id);
    expect(view.answers).toEqual({});
    expect(view.guardian).toBeNull();
    expect(view.guardian_consent_at).toBeNull();

    await expect(
      withdrawGateApplication(db, KEY, GUILD, application.id, USER),
    ).rejects.toMatchObject({ code: 'invalid_transition' });
  });

  it('approves a pending application, seals the note and queues one gate.approve action', async () => {
    const application = await createApplication();
    const now = new Date('2026-12-05T10:00:00Z');

    const approved = await approveGateApplication(db, KEY, GUILD, application.id, STAFF, {
      note: 'welcome',
      now,
    });

    expect(approved.status).toBe('approved');
    expect(approved.reviewed_by).toBe(STAFF);
    expect(approved.reviewed_at?.toISOString()).toBe(now.toISOString());

    const view = await getGateApplication(db, KEY, GUILD, application.id);
    expect(view.review_note).toBe('welcome');

    const actions = await actionsFor(application.id);
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      action: 'gate.approve',
      status: 'queued',
    });
    expect(actions[0].params).toEqual({ identifier: `discord:${USER}` });
    expect(actions[0].expires_at.getTime()).toBe(
      now.getTime() + 7 * 24 * 60 * 60 * 1000,
    );

    await expect(
      approveGateApplication(db, KEY, GUILD, application.id, STAFF),
    ).rejects.toMatchObject({ code: 'invalid_transition' });
  });

  it('refuses approval while the pending consent version is outdated, then accepts a re-consent', async () => {
    const application = await createApplication();

    await putGateSettings(db, GUILD, { consentText: 'Consent v2' });
    await expect(
      approveGateApplication(db, KEY, GUILD, application.id, STAFF),
    ).rejects.toMatchObject({ code: 'consent_outdated' });

    await recordGateConsent(db, GUILD, application.id, 2);
    const approved = await approveGateApplication(db, KEY, GUILD, application.id, STAFF);
    expect(approved.status).toBe('approved');
  });

  it('refuses approval without guardian consent and without a target server', async () => {
    const application = await createApplication({
      under20: true,
      guardian: { name: 'Guardian', relation: 'parent', consent: true },
    });
    await db
      .update(gateApplications)
      .set({ guardian_consent_at: null })
      .where(eq(gateApplications.id, application.id));

    await expect(
      approveGateApplication(db, KEY, GUILD, application.id, STAFF),
    ).rejects.toMatchObject({ code: 'guardian_consent_required' });

    await db
      .update(gateApplications)
      .set({ guardian_consent_at: new Date() })
      .where(eq(gateApplications.id, application.id));
    await enableGate(GUILD, null);

    await expect(
      approveGateApplication(db, KEY, GUILD, application.id, STAFF),
    ).rejects.toMatchObject({ code: 'no_server' });
  });

  it('rejects a pending application and refuses later transitions', async () => {
    const application = await createApplication();

    const rejected = await rejectGateApplication(db, KEY, GUILD, application.id, STAFF, {
      note: 'not this time',
    });
    expect(rejected.status).toBe('rejected');
    expect(rejected.reviewed_by).toBe(STAFF);

    const view = await getGateApplication(db, KEY, GUILD, application.id);
    expect(view.review_note).toBe('not this time');

    await expect(
      approveGateApplication(db, KEY, GUILD, application.id, STAFF),
    ).rejects.toMatchObject({ code: 'invalid_transition' });
    await expect(
      revokeGateApplication(db, KEY, GUILD, application.id, STAFF),
    ).rejects.toMatchObject({ code: 'invalid_transition' });
  });

  it('revokes an approved application and queues gate.revoke for every approved identifier', async () => {
    const application = await createApplication();
    await approveGateApplication(db, KEY, GUILD, application.id, STAFF);
    await db.delete(gameActions).where(eq(gameActions.application_id, application.id));

    const identifiers = [`discord:${USER}`, 'license:abc123'];
    await db
      .update(gateApplications)
      .set({ approved_identifiers: identifiers })
      .where(eq(gateApplications.id, application.id));

    const now = new Date('2026-12-05T12:00:00Z');
    const revoked = await revokeGateApplication(db, KEY, GUILD, application.id, STAFF, {
      note: 'rules changed',
      now,
    });
    expect(revoked.status).toBe('revoked');

    const actions = await actionsFor(application.id);
    expect(actions).toHaveLength(2);
    expect(actions.every((a) => a.action === 'gate.revoke')).toBe(true);
    expect(actions.map((a) => (a.params as any).identifier).sort()).toEqual(
      [...identifiers].sort(),
    );
    expect(
      actions.every(
        (a) => a.expires_at.getTime() === now.getTime() + 7 * 24 * 60 * 60 * 1000,
      ),
    ).toBe(true);

    await expect(
      revokeGateApplication(db, KEY, GUILD, application.id, STAFF),
    ).rejects.toMatchObject({ code: 'invalid_transition' });
  });

  it('expires queued approvals on revoke even with no identifiers and no server', async () => {
    const application = await createApplication();
    await approveGateApplication(db, KEY, GUILD, application.id, STAFF, {
      now: new Date('2026-12-05T10:00:00Z'),
    });

    const [queued] = await actionsFor(application.id);
    expect(queued).toMatchObject({ action: 'gate.approve', status: 'queued' });

    await enableGate(GUILD, null);
    const revoked = await revokeGateApplication(db, KEY, GUILD, application.id, STAFF, {
      now: new Date('2026-12-05T11:00:00Z'),
    });
    expect(revoked.status).toBe('revoked');

    const actions = await actionsFor(application.id);
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ action: 'gate.approve', status: 'expired' });
  });

  it('records a re-consent and keeps the earlier consent record', async () => {
    const application = await createApplication();
    const now = new Date('2026-12-05T11:00:00Z');

    await expect(
      recordGateConsent(db, GUILD, application.id, 2, true, now),
    ).rejects.toMatchObject({ code: 'consent_outdated' });

    await putGateSettings(db, GUILD, { consentText: 'Consent v2' });

    // The caller says "guardian", but the stored application is not under 20.
    const consent = await recordGateConsent(db, GUILD, application.id, 2, true, now);
    expect(consent.consent_version).toBe(2);
    expect(consent.guardian).toBe(false);
    expect(consent.consented_at?.toISOString()).toBe(now.toISOString());

    const [updated] = await db
      .select()
      .from(gateApplications)
      .where(eq(gateApplications.id, application.id));
    expect(updated.consent_version).toBe(2);
    expect(updated.consent_at.toISOString()).toBe(now.toISOString());

    const consents = await db
      .select()
      .from(gateConsents)
      .where(eq(gateConsents.application_id, application.id));
    expect(consents.map((c) => c.consent_version).sort()).toEqual([1, 2]);

    await approveGateApplication(db, KEY, GUILD, application.id, STAFF);
    await expect(
      recordGateConsent(db, GUILD, application.id, 3),
    ).rejects.toMatchObject({ code: 'invalid_transition' });
    await expect(
      recordGateConsent(db, GUILD, '00000000-0000-0000-0000-000000000000', 3),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('takes the guardian flag from a stored under-20 application, not the caller', async () => {
    const application = await createApplication({
      userId: USER_2,
      under20: true,
      guardian: { name: 'Guardian', relation: 'parent', consent: true },
    });
    await putGateSettings(db, GUILD, { consentText: 'Consent v2' });

    const consent = await recordGateConsent(db, GUILD, application.id, 2, false);
    expect(consent.guardian).toBe(true);

    const [stored] = await db
      .select()
      .from(gateApplications)
      .where(eq(gateApplications.id, application.id));
    expect(stored.under_20).toBe(true);
  });
});

describe('Gate link codes', () => {
  beforeEach(async () => {
    await enableGate();
  });

  it('stores the hash plus a sealed code, links a pending application and consumes the code once', async () => {
    const now = new Date('2026-12-05T00:00:00Z');
    const created = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'ABCD2345',
      playerHash: 'a'.repeat(64),
      name: 'Player One',
      now,
    });

    expect(created.code_hash).toBe(hashGateLinkCode('ABCD2345'));
    expect(created.code_hash).not.toBe('ABCD2345');
    expect(created.code_hash).toBe(
      createHash('sha256').update('ABCD2345').digest('hex'),
    );
    expect(created.expires_at.getTime()).toBe(now.getTime() + 30 * 60 * 1000);

    const application = await createApplication();
    const linked = await linkGateCode(db, KEY, GUILD, USER, 'ABCD2345', now);
    expect(linked.id).toBe(application.id);
    expect(linked.link_code_id).toBe(created.id);

    const [consumed] = await db
      .select()
      .from(gateLinkCodes)
      .where(eq(gateLinkCodes.id, created.id));
    expect(consumed.used_by).toBe(USER);
    expect(consumed.used_at?.toISOString()).toBe(now.toISOString());

    await expect(
      linkGateCode(db, KEY, GUILD, USER, 'ABCD2345', now),
    ).rejects.toMatchObject({ code: 'code_not_found' });
    await expect(
      linkGateCode(db, KEY, GUILD, USER, 'WRONG234', now),
    ).rejects.toMatchObject({ code: 'code_not_found' });
  });

  it('keeps a code usable when the user has no pending or approved application', async () => {
    const now = new Date('2026-12-05T00:00:00Z');
    const created = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'NOLINK23',
      playerHash: 'b'.repeat(64),
      name: 'No application',
      now,
    });

    await expect(
      linkGateCode(db, KEY, GUILD, USER, 'NOLINK23', now),
    ).rejects.toMatchObject({ code: 'no_application' });

    const [unused] = await db
      .select()
      .from(gateLinkCodes)
      .where(eq(gateLinkCodes.id, created.id));
    expect(unused.used_at).toBeNull();
    expect(unused.used_by).toBeNull();

    const application = await createApplication();
    const linked = await linkGateCode(db, KEY, GUILD, USER, 'NOLINK23', now);
    expect(linked.id).toBe(application.id);
    expect(linked.link_code_id).toBe(created.id);
  });

  it('queues a gate.approve link action when linking an already-approved application', async () => {
    const now = new Date('2026-12-05T00:00:00Z');
    const application = await createApplication();
    await approveGateApplication(db, KEY, GUILD, application.id, STAFF, { now });
    await db.delete(gameActions).where(eq(gameActions.application_id, application.id));

    const created = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'APPROVED',
      playerHash: 'c'.repeat(64),
      name: 'Approved',
      now,
    });

    const linked = await linkGateCode(db, KEY, GUILD, USER, 'APPROVED', now);
    expect(linked.link_code_id).toBe(created.id);

    const actions = await actionsFor(application.id);
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      action: 'gate.approve',
      status: 'queued',
      server_id: SERVER,
    });
    expect(actions[0].params).toEqual({ identifier: 'link:APPROVED' });

    const [stored] = await db
      .select()
      .from(gateLinkCodes)
      .where(eq(gateLinkCodes.id, created.id));
    expect(stored.code_enc).toBeNull();
  });

  it('queues exactly one link action at approval time and clears the sealed code', async () => {
    const now = new Date('2026-12-05T00:00:00Z');
    const application = await createApplication();
    const created = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'LINKED23',
      playerHash: 'd'.repeat(64),
      name: 'Linked',
      now,
    });
    await linkGateCode(db, KEY, GUILD, USER, 'LINKED23', now);

    expect(await actionsFor(application.id)).toHaveLength(0);

    const [sealed] = await db
      .select()
      .from(gateLinkCodes)
      .where(eq(gateLinkCodes.id, created.id));
    expect(sealed.code_enc).not.toBeNull();

    await approveGateApplication(db, KEY, GUILD, application.id, STAFF, { now });

    const actions = await actionsFor(application.id);
    const linkActions = actions.filter((action) =>
      ((action.params as any).identifier as string).startsWith('link:'),
    );
    expect(linkActions).toHaveLength(1);
    expect(linkActions[0].params).toEqual({ identifier: 'link:LINKED23' });
    expect(actions.map((a) => (a.params as any).identifier).sort()).toEqual(
      [`discord:${USER}`, 'link:LINKED23'].sort(),
    );

    const [cleared] = await db
      .select()
      .from(gateLinkCodes)
      .where(eq(gateLinkCodes.id, created.id));
    expect(cleared.code_enc).toBeNull();
  });

  it('stores a pending link code sealed, never as the plain code bytes', async () => {
    const now = new Date('2026-12-05T00:00:00Z');
    await createApplication();
    const created = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'SECRET23',
      playerHash: 'd'.repeat(64),
      name: 'Sealed',
      now,
    });

    await linkGateCode(db, KEY, GUILD, USER, 'SECRET23', now);

    const [row] = await db
      .select()
      .from(gateLinkCodes)
      .where(eq(gateLinkCodes.id, created.id));
    expect(row.code_enc).not.toBeNull();
    expect(row.code_enc?.equals(Buffer.from('SECRET23', 'utf8'))).toBe(false);
    expect(row.code_enc?.toString('utf8')).not.toContain('SECRET23');
  });

  it('approves an application without a link and queues no link action', async () => {
    const now = new Date('2026-12-05T00:00:00Z');
    const application = await createApplication();

    await approveGateApplication(db, KEY, GUILD, application.id, STAFF, { now });

    const actions = await actionsFor(application.id);
    expect(actions).toHaveLength(1);
    expect(actions[0].params).toEqual({ identifier: `discord:${USER}` });
  });

  it('refuses a server that does not belong to the guild', async () => {
    await expect(
      createGateLinkCode(db, {
        guildId: GUILD,
        serverId: SERVER_2,
        code: 'CROSS234',
        playerHash: 'f'.repeat(64),
        name: 'Cross guild',
      }),
    ).rejects.toMatchObject({ code: 'not_found' });

    await expect(
      createGateLinkCode(db, {
        guildId: GUILD,
        serverId: '00000000-0000-0000-0000-000000000000',
        code: 'MISSING2',
        playerHash: '0'.repeat(64),
        name: 'Missing server',
      }),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('returns a live fallback row and revives only an expired unused one', async () => {
    const now = new Date('2026-12-05T00:00:00Z');
    const first = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'RENEW234',
      playerHash: '1'.repeat(64),
      name: 'First',
      now,
    });

    const live = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'RENEW234',
      playerHash: '2'.repeat(64),
      name: 'Live conflict',
      now,
    });
    expect(live.id).toBe(first.id);
    expect(live.player_hash).toBe('1'.repeat(64));
    expect(live.name).toBe('First');

    await db
      .update(gateLinkCodes)
      .set({
        expires_at: new Date(now.getTime() - 1000),
        code_enc: Buffer.from([1, 2, 3]),
      })
      .where(eq(gateLinkCodes.id, first.id));

    const revived = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'RENEW234',
      playerHash: '3'.repeat(64),
      name: 'Revived',
      now,
      expiresAt: new Date(now.getTime() + 60_000),
    });
    expect(revived.id).toBe(first.id);
    expect(revived.player_hash).toBe('3'.repeat(64));
    expect(revived.name).toBe('Revived');
    expect(revived.expires_at.getTime()).toBe(now.getTime() + 60_000);
    expect(revived.used_at).toBeNull();
    expect(revived.code_enc).toBeNull();
  });

  it('refuses a used row with code_taken and leaves it unchanged', async () => {
    const now = new Date('2026-12-05T00:00:00Z');
    const used = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'TAKEN234',
      playerHash: '4'.repeat(64),
      name: 'Used',
      now,
    });
    await db
      .update(gateLinkCodes)
      .set({ used_by: USER, used_at: now })
      .where(eq(gateLinkCodes.id, used.id));

    const [before] = await db
      .select()
      .from(gateLinkCodes)
      .where(eq(gateLinkCodes.id, used.id));

    await expect(
      createGateLinkCode(db, {
        guildId: GUILD,
        serverId: SERVER,
        code: 'TAKEN234',
        playerHash: '5'.repeat(64),
        name: 'Replacement',
        now,
        expiresAt: new Date(now.getTime() + 120_000),
      }),
    ).rejects.toMatchObject({ code: 'code_taken' });

    const [after] = await db
      .select()
      .from(gateLinkCodes)
      .where(eq(gateLinkCodes.id, used.id));
    expect(after).toEqual(before);
  });

  it('does not link an expired code or a code from another guild', async () => {
    const now = new Date('2026-12-05T00:00:00Z');
    await createApplication();

    await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'EXPIRED2',
      playerHash: '5'.repeat(64),
      name: 'Expired',
      now,
      expiresAt: new Date(now.getTime() - 1000),
    });
    await expect(
      linkGateCode(db, KEY, GUILD, USER, 'EXPIRED2', now),
    ).rejects.toMatchObject({ code: 'code_not_found' });

    await enableGate(GUILD_2, SERVER_2);
    await createGateLinkCode(db, {
      guildId: GUILD_2,
      serverId: SERVER_2,
      code: 'OTHER234',
      playerHash: '6'.repeat(64),
      name: 'Other guild',
      now,
    });
    await expect(
      linkGateCode(db, KEY, GUILD, USER, 'OTHER234', now),
    ).rejects.toMatchObject({ code: 'code_not_found' });
  });

  it('expires unused codes past expiry and used codes older than seven days', async () => {
    const now = new Date('2026-12-05T00:00:00Z');
    const day = 24 * 60 * 60 * 1000;

    const unusedExpired = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'UNUSED22',
      playerHash: 'd'.repeat(64),
      name: 'Unused expired',
      now,
      expiresAt: new Date(now.getTime() - day),
    });
    const unusedLive = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'UNUSED33',
      playerHash: 'e'.repeat(64),
      name: 'Unused live',
      now,
      expiresAt: new Date(now.getTime() + day),
    });
    const usedOld = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'USEDOLD2',
      playerHash: 'f'.repeat(64),
      name: 'Used old',
      now,
    });
    const usedRecent = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'USEDNEW2',
      playerHash: '1'.repeat(64),
      name: 'Used recent',
      now,
    });

    await db
      .update(gateLinkCodes)
      .set({ used_by: USER, used_at: new Date(now.getTime() - 8 * day) })
      .where(eq(gateLinkCodes.id, usedOld.id));
    await db
      .update(gateLinkCodes)
      .set({ used_by: USER_2, used_at: new Date(now.getTime() - 6 * day) })
      .where(eq(gateLinkCodes.id, usedRecent.id));

    const deleted = await expireGateLinkCodes(db, now);
    expect(deleted).toBe(2);

    const remaining = await db.select().from(gateLinkCodes);
    const ids = remaining.map((row) => row.id).sort();
    expect(ids).toEqual([unusedLive.id, usedRecent.id].sort());
    expect(ids).not.toContain(unusedExpired.id);
    expect(ids).not.toContain(usedOld.id);
  });
});

describe('Gate privacy', () => {
  it('exports gate_settings, decrypted applications and their consent records', async () => {
    await enableGate(GUILD, SERVER, 'Privacy consent');
    const application = await createApplication({
      under20: true,
      guardian: { name: 'Guardian', relation: 'parent', consent: true },
    });
    await approveGateApplication(db, KEY, GUILD, application.id, STAFF, {
      note: 'approved note',
    });

    const exported = await exportGuild(db, KEY, GUILD);

    expect(exported.gate_settings?.consent_text).toBe('Privacy consent');
    expect(exported.gate_applications).toHaveLength(1);
    expect(exported.gate_consents).toHaveLength(1);

    const exportedApplication = exported.gate_applications![0];
    expect(exportedApplication.answers).toEqual({ q1: 'Because' });
    expect(exportedApplication.guardian).toEqual({ name: 'Guardian', relation: 'parent' });
    expect(exportedApplication.review_note).toBe('approved note');
    expect(exportedApplication.status).toBe('approved');
    expect(exportedApplication.answers_enc).toBeUndefined();
    expect(exportedApplication.guardian_enc).toBeUndefined();
    expect(exportedApplication.review_note_enc).toBeUndefined();
    expect(exportedApplication.consents).toHaveLength(1);
    expect(exportedApplication.consents[0].consent_version).toBe(1);
    expect(exportedApplication.consents[0].guardian).toBe(true);
  });

  it('deletes applications and consent records, clears link owners and queues revokes', async () => {
    await enableGate();
    await enableGate(GUILD_2, SERVER_2);

    const appOne = await createApplication();
    await db
      .update(gateApplications)
      .set({ approved_identifiers: [`discord:${USER}`] })
      .where(eq(gateApplications.id, appOne.id));

    const appTwo = await createApplication({
      guildId: GUILD_2,
      userId: USER,
      answers: { q1: 'guild two' },
    });
    await db
      .update(gateApplications)
      .set({
        status: 'approved',
        approved_identifiers: [`discord:${USER}`, 'license:abc123'],
        reviewed_by: STAFF,
        reviewed_at: new Date(),
      })
      .where(eq(gateApplications.id, appTwo.id));

    const otherApplication = await createApplication({ userId: USER_2 });

    const linkOne = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'LINKONE2',
      playerHash: '2'.repeat(64),
      name: 'One',
    });
    const linkOther = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'LINKOTH2',
      playerHash: '3'.repeat(64),
      name: 'Other',
    });
    const linkTwo = await createGateLinkCode(db, {
      guildId: GUILD_2,
      serverId: SERVER_2,
      code: 'LINKTWO2',
      playerHash: '4'.repeat(64),
      name: 'Two',
    });
    await db
      .update(gateLinkCodes)
      .set({ used_by: USER, used_at: new Date() })
      .where(eq(gateLinkCodes.id, linkOne.id));
    await db
      .update(gateLinkCodes)
      .set({ used_by: USER_2, used_at: new Date() })
      .where(eq(gateLinkCodes.id, linkOther.id));
    await db
      .update(gateLinkCodes)
      .set({ used_by: USER, used_at: new Date() })
      .where(eq(gateLinkCodes.id, linkTwo.id));

    const counts = await deleteUserData(db, GUILD, USER);
    expect(counts.gateApplications).toBe(1);

    const remainingApps = await db.select().from(gateApplications);
    expect(remainingApps.map((row) => row.id).sort()).toEqual(
      [appTwo.id, otherApplication.id].sort(),
    );
    const remainingConsents = await db.select().from(gateConsents);
    expect(
      remainingConsents.some((row) => row.application_id === appOne.id),
    ).toBe(false);

    const [updatedLinkOne] = await db
      .select()
      .from(gateLinkCodes)
      .where(eq(gateLinkCodes.id, linkOne.id));
    const [updatedLinkOther] = await db
      .select()
      .from(gateLinkCodes)
      .where(eq(gateLinkCodes.id, linkOther.id));
    expect(updatedLinkOne.used_by).toBeNull();
    expect(updatedLinkOther.used_by).toBe(USER_2);

    const revokes = await db
      .select()
      .from(gameActions)
      .where(and(eq(gameActions.action, 'gate.revoke'), eq(gameActions.guild_id, GUILD)));
    expect(revokes).toHaveLength(1);
    expect(revokes[0].params).toEqual({ identifier: `discord:${USER}` });
    // The FK sets application_id to null when the application row is deleted.
    expect(revokes[0].application_id).toBeNull();

    const allCounts = await deleteUserData(db, null, USER);
    expect(allCounts.gateApplications).toBe(1);

    const appsAfterAll = await db.select().from(gateApplications);
    expect(appsAfterAll.map((row) => row.id)).toEqual([otherApplication.id]);

    const [updatedLinkTwo] = await db
      .select()
      .from(gateLinkCodes)
      .where(eq(gateLinkCodes.id, linkTwo.id));
    expect(updatedLinkTwo.used_by).toBeNull();

    const allRevokes = await db
      .select()
      .from(gameActions)
      .where(eq(gameActions.action, 'gate.revoke'));
    expect(allRevokes).toHaveLength(3);
    expect(allRevokes.map((row) => row.application_id)).toEqual([null, null, null]);
    expect(
      allRevokes.map((row) => (row.params as any).identifier).sort(),
    ).toEqual([`discord:${USER}`, `discord:${USER}`, 'license:abc123'].sort());
  });

  it('scrubs the personal payload of a deleted user link code', async () => {
    await enableGate();
    const link = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'SCRUB234',
      playerHash: 'a'.repeat(64),
      name: 'Scrubbable',
    });
    await db
      .update(gateLinkCodes)
      .set({
        used_by: USER,
        used_at: new Date(),
        code_enc: Buffer.from([1, 2, 3]),
      })
      .where(eq(gateLinkCodes.id, link.id));

    await deleteUserData(db, GUILD, USER);

    const [scrubbed] = await db
      .select()
      .from(gateLinkCodes)
      .where(eq(gateLinkCodes.id, link.id));
    expect(scrubbed.used_by).toBeNull();
    expect(scrubbed.code_enc).toBeNull();
    expect(scrubbed.name).toBe('');
    expect(scrubbed.player_hash).toBe('');
  });

  it('marks approved applications revoked when deleting a user without a Gate server', async () => {
    await enableGate(GUILD, null);
    const approved = await createApplication();
    await db
      .update(gateApplications)
      .set({
        status: 'approved',
        approved_identifiers: [`discord:${USER}`],
        reviewed_by: STAFF,
        reviewed_at: new Date(),
      })
      .where(eq(gateApplications.id, approved.id));
    const pending = await createApplication({ userId: USER_2 });

    // Keep the application rows so the revoked status can be asserted after the call.
    const tx = new Proxy(db, {
      get(target, prop) {
        if (prop === 'delete') {
          return (table: unknown) => {
            if (table === gateApplications) {
              return {
                where: () => ({
                  returning: async () => [{ id: approved.id }],
                }),
              };
            }
            return (target.delete as any).call(target, table);
          };
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const keepingDb = new Proxy(db, {
      get(target, prop) {
        if (prop === 'transaction') {
          return async (callback: any) => await callback(tx);
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }) as TicketsDb;

    const counts = await deleteUserData(keepingDb, GUILD, USER);
    expect(counts.gateApplications).toBe(1);

    const [storedApproved] = await db
      .select()
      .from(gateApplications)
      .where(eq(gateApplications.id, approved.id));
    const [storedPending] = await db
      .select()
      .from(gateApplications)
      .where(eq(gateApplications.id, pending.id));
    expect(storedApproved.status).toBe('revoked');
    expect(storedPending.status).toBe('pending');

    const revokes = await db
      .select()
      .from(gameActions)
      .where(eq(gameActions.action, 'gate.revoke'));
    expect(revokes).toHaveLength(0);
  });

  it('purges expired link codes and rejected applications by retention', async () => {
    await enableGate();
    await enableGate(GUILD_2, SERVER_2);

    const now = new Date('2026-12-05T00:00:00Z');
    const day = 24 * 60 * 60 * 1000;

    const unusedExpired = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'PURGE012',
      playerHash: '5'.repeat(64),
      name: 'Unused expired',
      now,
      expiresAt: new Date(now.getTime() - day),
    });
    const unusedLive = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'PURGE034',
      playerHash: '6'.repeat(64),
      name: 'Unused live',
      now,
      expiresAt: new Date(now.getTime() + day),
    });
    const usedOld = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'PURGE056',
      playerHash: '7'.repeat(64),
      name: 'Used old',
      now,
    });
    const usedRecent = await createGateLinkCode(db, {
      guildId: GUILD,
      serverId: SERVER,
      code: 'PURGE078',
      playerHash: '8'.repeat(64),
      name: 'Used recent',
      now,
    });
    await db
      .update(gateLinkCodes)
      .set({ used_by: USER, used_at: new Date(now.getTime() - 8 * day) })
      .where(eq(gateLinkCodes.id, usedOld.id));
    await db
      .update(gateLinkCodes)
      .set({ used_by: USER_2, used_at: new Date(now.getTime() - 6 * day) })
      .where(eq(gateLinkCodes.id, usedRecent.id));

    const rejectedOld = await createApplication({ under20: false });
    await db
      .update(gateApplications)
      .set({
        status: 'rejected',
        reviewed_at: new Date(now.getTime() - 91 * day),
        reviewed_by: STAFF,
      })
      .where(eq(gateApplications.id, rejectedOld.id));

    const rejectedRecent = await createApplication({ userId: USER_2 });
    await db
      .update(gateApplications)
      .set({
        status: 'rejected',
        reviewed_at: new Date(now.getTime() - 89 * day),
        reviewed_by: STAFF,
      })
      .where(eq(gateApplications.id, rejectedRecent.id));

    const approvedOld = await createApplication({ userId: 'user-gate-3' });
    await db
      .update(gateApplications)
      .set({
        status: 'approved',
        reviewed_at: new Date(now.getTime() - 200 * day),
        reviewed_by: STAFF,
      })
      .where(eq(gateApplications.id, approvedOld.id));

    const rejectedOldGuild2 = await createApplication({
      guildId: GUILD_2,
      userId: USER,
    });
    await db
      .update(gateApplications)
      .set({
        status: 'rejected',
        reviewed_at: new Date(now.getTime() - 31 * day),
        reviewed_by: STAFF,
      })
      .where(eq(gateApplications.id, rejectedOldGuild2.id));

    const counts = await purgeExpired(db, now);
    expect(counts.gateLinkCodes).toBe(2);
    expect(counts.gateApplications).toBe(2);

    const remainingCodes = await db.select().from(gateLinkCodes);
    expect(remainingCodes.map((row) => row.id).sort()).toEqual(
      [unusedLive.id, usedRecent.id].sort(),
    );
    expect(remainingCodes.map((row) => row.id)).not.toContain(unusedExpired.id);
    expect(remainingCodes.map((row) => row.id)).not.toContain(usedOld.id);

    const remainingApplications = await db.select().from(gateApplications);
    const remainingIds = remainingApplications.map((row) => row.id).sort();
    expect(remainingIds).toEqual([rejectedRecent.id, approvedOld.id].sort());
    expect(remainingIds).not.toContain(rejectedOld.id);
    expect(remainingIds).not.toContain(rejectedOldGuild2.id);

    const remainingConsents = await db.select().from(gateConsents);
    expect(
      remainingConsents.some((row) => row.application_id === rejectedOld.id),
    ).toBe(false);
    expect(
      remainingConsents.some((row) => row.application_id === rejectedOldGuild2.id),
    ).toBe(false);
  });
});

describe('Gate action results', () => {
  const DISCORD_ID = '123456789012345678';
  const DISCORD_IDENTIFIER = `discord:${DISCORD_ID}`;
  const LICENSE_IDENTIFIER = `license:${'a'.repeat(40)}`;

  beforeEach(async () => {
    await enableGate();
  });

  async function approvedApplication() {
    const application = await createApplication();
    await approveGateApplication(db, KEY, GUILD, application.id, STAFF);
    await db.delete(gameActions).where(eq(gameActions.application_id, application.id));
    return application;
  }

  function actionFor(application: { id: string }, action: string = 'gate.approve') {
    return {
      id: '00000000-0000-4000-8000-000000000001',
      guild_id: GUILD,
      application_id: application.id,
      action,
      server_id: SERVER,
    };
  }

  it('appends the stored identifier once for an approved application', async () => {
    const application = await approvedApplication();

    const first = await recordGateActionResult(db, actionFor(application), {
      ok: true,
      data: { identifier: DISCORD_IDENTIFIER },
    });
    expect(first).toEqual({ appended: true, revokeQueued: false });

    const second = await recordGateActionResult(db, actionFor(application), {
      ok: true,
      data: { identifier: DISCORD_IDENTIFIER },
    });
    expect(second).toEqual({ appended: false, revokeQueued: false });

    const [stored] = await db
      .select()
      .from(gateApplications)
      .where(eq(gateApplications.id, application.id));
    expect(stored.approved_identifiers).toEqual([DISCORD_IDENTIFIER]);
    expect(await actionsFor(application.id)).toHaveLength(0);
  });

  it('queues a gate.revoke on the same server for a late approve after revoke', async () => {
    const application = await createApplication();
    await approveGateApplication(db, KEY, GUILD, application.id, STAFF);
    await revokeGateApplication(db, KEY, GUILD, application.id, STAFF);

    const record = await recordGateActionResult(db, actionFor(application), {
      ok: true,
      data: { identifier: LICENSE_IDENTIFIER },
    });
    expect(record).toEqual({ appended: false, revokeQueued: true });

    const [stored] = await db
      .select()
      .from(gateApplications)
      .where(eq(gateApplications.id, application.id));
    expect(stored.status).toBe('revoked');
    expect(stored.approved_identifiers).toEqual([]);

    const revokes = (await actionsFor(application.id)).filter(
      (action) => action.action === 'gate.revoke',
    );
    expect(revokes).toHaveLength(1);
    expect(revokes[0]).toMatchObject({ requested_by: 'system', server_id: SERVER });
    expect(revokes[0].params).toEqual({ identifier: LICENSE_IDENTIFIER });
  });

  it('queues a revoke when the application row no longer exists', async () => {
    const record = await recordGateActionResult(
      db,
      {
        id: '00000000-0000-4000-8000-000000000002',
        guild_id: GUILD,
        application_id: null,
        action: 'gate.approve',
        server_id: SERVER,
      },
      { ok: true, data: { identifier: DISCORD_IDENTIFIER } },
    );
    expect(record).toEqual({ appended: false, revokeQueued: true });

    const revokes = await db
      .select()
      .from(gameActions)
      .where(eq(gameActions.action, 'gate.revoke'));
    expect(revokes).toHaveLength(1);
    expect(revokes[0]).toMatchObject({
      application_id: null,
      requested_by: 'system',
      server_id: SERVER,
    });
    expect(revokes[0].params).toEqual({ identifier: DISCORD_IDENTIFIER });
  });

  it('ignores link codes, malformed identifiers and non-string identifiers', async () => {
    const application = await approvedApplication();

    const rejected: unknown[] = [
      'link:ABCD2345',
      'license:abc123',
      `license:${'a'.repeat(39)}`,
      `discord:${DISCORD_ID.slice(0, 10)}`,
      'discord:abcdefghijklmnopq',
      42,
      undefined,
    ];
    for (const identifier of rejected) {
      const record = await recordGateActionResult(db, actionFor(application), {
        ok: true,
        data: { identifier },
      });
      expect(record).toEqual({ appended: false, revokeQueued: false });
    }

    const [stored] = await db
      .select()
      .from(gateApplications)
      .where(eq(gateApplications.id, application.id));
    expect(stored.approved_identifiers).toEqual([]);
    expect(await actionsFor(application.id)).toHaveLength(0);
  });

  it('ignores a failed gate.approve result', async () => {
    const application = await approvedApplication();

    const record = await recordGateActionResult(db, actionFor(application), {
      ok: false,
      data: { identifier: DISCORD_IDENTIFIER },
    });
    expect(record).toEqual({ appended: false, revokeQueued: false });

    const [stored] = await db
      .select()
      .from(gateApplications)
      .where(eq(gateApplications.id, application.id));
    expect(stored.approved_identifiers).toEqual([]);
    expect(await actionsFor(application.id)).toHaveLength(0);
  });

  it('ignores results for non-gate actions', async () => {
    const application = await approvedApplication();

    const record = await recordGateActionResult(
      db,
      actionFor(application, 'player.revive'),
      { ok: true, data: { identifier: DISCORD_IDENTIFIER } },
    );
    expect(record).toEqual({ appended: false, revokeQueued: false });

    const [stored] = await db
      .select()
      .from(gateApplications)
      .where(eq(gateApplications.id, application.id));
    expect(stored.approved_identifiers).toEqual([]);
    expect(await actionsFor(application.id)).toHaveLength(0);
  });
});

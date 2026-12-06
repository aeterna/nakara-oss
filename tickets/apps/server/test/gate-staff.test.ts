import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import Fastify from 'fastify';
import { openTestDb } from '@nakara-tickets/db/test-support';
import {
  auditLog,
  gameActions,
  gameServers,
  gateApplications,
  gateSettings,
  guilds,
} from '@nakara-tickets/db';
import { sealBytes } from '@nakara-tickets/core';
import { installSession } from '../src/session.js';
import { clearStaffCache } from '../src/staff.js';
import routes from '../src/routes/index.js';
import type { TicketsConfig } from '../src/config.js';
import { createTestSession } from './helpers/session.js';

describe('g3c gate staff route acceptance tests', () => {
  const GUILD_A = '111111111111111111';
  const GUILD_B = '222222222222222222';
  const USER_STAFF = '333333333333333333';
  const ROLE_STAFF = '444444444444444444';
  const APPLICANT = '555555555555555555';
  const USER_OTHER = '666666666666666666';
  const LICENSE = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';

  const mockConfig: TicketsConfig = {
    ROLE: 'all',
    PORT: 8080,
    DATABASE_URL: 'postgres://localhost:5432/mock',
    TICKETS_DATA_KEY: Buffer.alloc(32, 2),
    DISCORD_TOKEN: 'mock-bot-token',
    DISCORD_APP_ID: '123456789012345678',
    DISCORD_CLIENT_SECRET: 'mock-client-secret',
    PUBLIC_ORIGIN: 'http://localhost:8080',
    ALLOWED_GUILD_IDS: [GUILD_A, GUILD_B],
    STORAGE_DIR: '/tmp/tickets',
  };
  const dataKey = mockConfig.TICKETS_DATA_KEY;

  let testEnv: Awaited<ReturnType<typeof openTestDb>>;
  let testDb: any;
  let app: ReturnType<typeof Fastify>;
  let cookie: string;
  let csrf: string;

  beforeAll(async () => {
    testEnv = await openTestDb();
    testDb = testEnv.db;
  });

  afterAll(async () => {
    await testEnv.close();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  beforeEach(async () => {
    await testEnv.reset();
    clearStaffCache();

    await testDb.insert(guilds).values([
      { guild_id: GUILD_A, name: 'Guild A' },
      { guild_id: GUILD_B, name: 'Guild B' },
    ]);

    ({ cookie, csrf } = await createTestSession(testDb, mockConfig, {
      userId: USER_STAFF,
      username: 'staffuser',
    }));

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string) => {
        const urlStr = String(url);
        if (urlStr.includes(`/members/${USER_STAFF}`)) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              roles: [ROLE_STAFF],
              user: { id: USER_STAFF, username: 'staffuser', avatar: null },
            }),
          };
        }
        if (urlStr.includes('/members/')) {
          return { ok: false, status: 404, json: async () => ({ message: 'Unknown Member' }) };
        }
        if (urlStr.includes('/roles')) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              { id: ROLE_STAFF, name: 'Staff', permissions: String(1n << 3n) },
            ],
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    app = Fastify();
    app.decorate('config', mockConfig);
    app.decorate('db', testDb);
    await installSession(app, { config: mockConfig, db: testDb });
    await app.register(routes);
    await app.ready();
  });

  function sealJson(value: unknown): Buffer {
    return sealBytes(dataKey, Buffer.from(JSON.stringify(value), 'utf8'));
  }

  async function seedServer(guildId = GUILD_A): Promise<string> {
    const [row] = await testDb
      .insert(gameServers)
      .values({
        guild_id: guildId,
        name: 'Server',
        secret_enc: Buffer.from([0]),
        confirmed: true,
      })
      .returning();
    return row.id as string;
  }

  async function seedSettings(
    overrides: Partial<typeof gateSettings.$inferInsert> = {}
  ) {
    const hasServer = Object.prototype.hasOwnProperty.call(overrides, 'server_id');
    const serverId = hasServer ? overrides.server_id! : await seedServer();

    const [row] = await testDb
      .insert(gateSettings)
      .values({
        guild_id: GUILD_A,
        enabled: true,
        server_id: serverId,
        consent_text: 'Consent v1',
        consent_version: 1,
        questions: [{ id: 'q1', label: 'Why?', kind: 'short', required: true }],
        apply_open: true,
        updated_at: new Date(),
        ...overrides,
      })
      .returning();
    return row;
  }

  async function seedApplication(
    overrides: Partial<typeof gateApplications.$inferInsert> = {}
  ) {
    const [row] = await testDb
      .insert(gateApplications)
      .values({
        guild_id: GUILD_A,
        user_id: APPLICANT,
        status: 'pending',
        answers_enc: sealJson({ q1: 'Because' }),
        consent_version: 1,
        consent_at: new Date(),
        under_20: false,
        approved_identifiers: [],
        ...overrides,
      })
      .returning();
    return row;
  }

  async function auditRows(kind: string, target: string) {
    return await testDb
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.kind, kind), eq(auditLog.target, target)));
  }

  const applicationsUrl = `/api/v1/guilds/${GUILD_A}/gate/applications`;
  const settingsUrl = `/api/v1/guilds/${GUILD_A}/gate/settings`;

  it('g3c-1: every staff route returns 401 without a session', async () => {
    const requests: Array<{
      method: 'GET' | 'PUT' | 'POST';
      url: string;
      payload?: Record<string, unknown>;
    }> = [
      { method: 'GET', url: applicationsUrl },
      { method: 'GET', url: `${applicationsUrl}/${randomUUID()}` },
      { method: 'GET', url: settingsUrl },
      { method: 'PUT', url: settingsUrl, payload: { consentText: 'Nope' } },
      { method: 'POST', url: `${applicationsUrl}/${randomUUID()}/approve`, payload: {} },
      { method: 'POST', url: `${applicationsUrl}/${randomUUID()}/reject`, payload: {} },
      { method: 'POST', url: `${applicationsUrl}/${randomUUID()}/revoke`, payload: {} },
    ];

    for (const request of requests) {
      const res = await app.inject(request);
      expect(res.statusCode).toBe(401);
      expect(res.json().code).toBe('unauthorized');
    }
  });

  it('g3c-2: a non-staff user is refused with 403', async () => {
    const other = await createTestSession(testDb, mockConfig, {
      userId: USER_OTHER,
      username: 'otheruser',
    });

    const res = await app.inject({
      method: 'GET',
      url: applicationsUrl,
      headers: { cookie: other.cookie },
    });

    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('forbidden');
  });

  it('g3c-3: lists applications with a status filter and never includes answers', async () => {
    await seedApplication({ user_id: APPLICANT, status: 'pending' });
    await seedApplication({
      user_id: USER_OTHER,
      status: 'approved',
      reviewed_at: new Date(),
      reviewed_by: USER_STAFF,
    });

    const all = await app.inject({
      method: 'GET',
      url: applicationsUrl,
      headers: { cookie },
    });
    expect(all.statusCode).toBe(200);
    const allBody = all.json();
    expect(allBody.items).toHaveLength(2);
    expect(allBody.nextCursor).toBeNull();
    for (const item of allBody.items) {
      expect(item).not.toHaveProperty('answers');
      expect(item.userId).toBeTruthy();
    }

    const pending = await app.inject({
      method: 'GET',
      url: `${applicationsUrl}?status=pending`,
      headers: { cookie },
    });
    expect(pending.statusCode).toBe(200);
    const pendingBody = pending.json();
    expect(pendingBody.items).toHaveLength(1);
    expect(pendingBody.items[0].status).toBe('pending');

    const invalid = await app.inject({
      method: 'GET',
      url: `${applicationsUrl}?status=bogus`,
      headers: { cookie },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json().code).toBe('invalid');
  });

  it('g3c-3b: lists applications before a cursor', async () => {
    const older = await seedApplication({
      user_id: APPLICANT,
      status: 'rejected',
      created_at: new Date('2020-01-01T00:00:00.000Z'),
      reviewed_at: new Date('2020-01-02T00:00:00.000Z'),
    });
    const newer = await seedApplication({
      user_id: USER_OTHER,
      status: 'withdrawn',
      created_at: new Date('2021-01-01T00:00:00.000Z'),
    });

    const res = await app.inject({
      method: 'GET',
      url: `${applicationsUrl}?cursor=${newer.id}`,
      headers: { cookie },
    });

    expect(res.statusCode).toBe(200);
    const ids = res.json().items.map((item: any) => item.id);
    expect(ids).toContain(older.id);
    expect(ids).not.toContain(newer.id);
  });

  it('g3c-4: detail decrypts answers and guardian data, masks licenses, and audits gate.view', async () => {
    const application = await seedApplication({
      status: 'approved',
      under_20: true,
      guardian_enc: sealJson({ name: 'Guardian', relation: 'Parent' }),
      guardian_consent_at: new Date(),
      reviewed_by: USER_STAFF,
      reviewed_at: new Date(),
      review_note_enc: sealBytes(dataKey, Buffer.from('Looks good', 'utf8')),
      approved_identifiers: [`discord:${APPLICANT}`, `license:${LICENSE}`],
    });

    const res = await app.inject({
      method: 'GET',
      url: `${applicationsUrl}/${application.id}`,
      headers: { cookie },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.answers).toEqual({ q1: 'Because' });
    expect(body.guardian).toEqual({ name: 'Guardian', relation: 'Parent' });
    expect(body.guardianConsentAt).toBeTruthy();
    expect(body.reviewNote).toBe('Looks good');
    expect(body.approvedIdentifiers).toContain(`discord:${APPLICANT}`);
    expect(body.approvedIdentifiers).toContain('license:a1b2…5678');
    expect(body.approvedIdentifiers).not.toContain(`license:${LICENSE}`);

    const audits = await auditRows('gate.view', application.id);
    expect(audits).toHaveLength(1);
    expect(audits[0].actor_id).toBe(USER_STAFF);
    expect(audits[0].guild_id).toBe(GUILD_A);
  });

  it('g3c-5: detail returns 404 for an unknown or other-guild application', async () => {
    const otherGuildApplication = await seedApplication({
      guild_id: GUILD_B,
      user_id: APPLICANT,
    });

    const crossGuild = await app.inject({
      method: 'GET',
      url: `${applicationsUrl}/${otherGuildApplication.id}`,
      headers: { cookie },
    });
    expect(crossGuild.statusCode).toBe(404);
    expect(crossGuild.json().code).toBe('not_found');

    const missing = await app.inject({
      method: 'GET',
      url: `${applicationsUrl}/${randomUUID()}`,
      headers: { cookie },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe('not_found');
  });

  it('g3c-6: approve updates the application, queues gate.approve, and audits gate.approve', async () => {
    await seedSettings();
    const application = await seedApplication();

    const res = await app.inject({
      method: 'POST',
      url: `${applicationsUrl}/${application.id}/approve`,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { note: 'Welcome' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('approved');
    expect(body.reviewNote).toBe('Welcome');
    expect(body.reviewedBy).toBe(USER_STAFF);

    const actions = await testDb
      .select()
      .from(gameActions)
      .where(eq(gameActions.application_id, application.id));
    expect(actions).toHaveLength(1);
    expect(actions[0].action).toBe('gate.approve');
    expect(actions[0].params).toEqual({ identifier: `discord:${APPLICANT}` });

    const audits = await auditRows('gate.approve', application.id);
    expect(audits).toHaveLength(1);
    expect(audits[0].actor_id).toBe(USER_STAFF);
  });

  it('g3c-7: approve maps guardian_consent_required to 409 without writing an audit row', async () => {
    await seedSettings();
    const application = await seedApplication({
      under_20: true,
      guardian_enc: sealJson({ name: 'Guardian', relation: 'Parent' }),
      guardian_consent_at: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: `${applicationsUrl}/${application.id}/approve`,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: {},
    });

    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('guardian_consent_required');
    expect(await auditRows('gate.approve', application.id)).toHaveLength(0);
  });

  it('g3c-8: approve maps no_server to 409', async () => {
    await seedSettings({ server_id: null });
    const application = await seedApplication();

    const res = await app.inject({
      method: 'POST',
      url: `${applicationsUrl}/${application.id}/approve`,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: {},
    });

    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('no_server');
  });

  it('g3c-8b: approve maps consent_outdated to 409', async () => {
    await seedSettings({ consent_version: 2 });
    const application = await seedApplication({ consent_version: 1 });

    const res = await app.inject({
      method: 'POST',
      url: `${applicationsUrl}/${application.id}/approve`,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: {},
    });

    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('consent_outdated');
  });

  it('g3c-9: review notes longer than 500 characters are rejected as invalid', async () => {
    const application = await seedApplication();

    const res = await app.inject({
      method: 'POST',
      url: `${applicationsUrl}/${application.id}/approve`,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { note: 'x'.repeat(501) },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('invalid');
  });

  it('g3c-10: reject updates the application, audits gate.reject, and refuses a second reject', async () => {
    const application = await seedApplication();

    const res = await app.inject({
      method: 'POST',
      url: `${applicationsUrl}/${application.id}/reject`,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { note: 'No' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('rejected');
    expect(res.json().reviewNote).toBe('No');

    const audits = await auditRows('gate.reject', application.id);
    expect(audits).toHaveLength(1);

    const again = await app.inject({
      method: 'POST',
      url: `${applicationsUrl}/${application.id}/reject`,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: {},
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('invalid_transition');
  });

  it('g3c-11: revoke queues a gate.revoke per approved identifier and audits gate.revoke', async () => {
    await seedSettings();
    const application = await seedApplication({
      status: 'approved',
      approved_identifiers: [`discord:${APPLICANT}`, `license:${LICENSE}`],
      reviewed_by: USER_STAFF,
      reviewed_at: new Date(),
    });

    const res = await app.inject({
      method: 'POST',
      url: `${applicationsUrl}/${application.id}/revoke`,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { note: 'Revoked' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('revoked');

    const actions = await testDb
      .select()
      .from(gameActions)
      .where(
        and(
          eq(gameActions.application_id, application.id),
          eq(gameActions.action, 'gate.revoke')
        )
      );
    expect(actions).toHaveLength(2);
    expect(actions.map((action: any) => action.params.identifier).sort()).toEqual(
      [`discord:${APPLICANT}`, `license:${LICENSE}`].sort()
    );

    const audits = await auditRows('gate.revoke', application.id);
    expect(audits).toHaveLength(1);
  });

  it('g3c-12: settings GET is 200 with a JSON null body before configuration', async () => {
    const res = await app.inject({
      method: 'GET',
      url: settingsUrl,
      headers: { cookie },
    });

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('null');
    expect(res.json()).toBeNull();
  });

  it('g3c-13: settings PUT creates, reads back, bumps consent_version, and validates input', async () => {
    const serverId = await seedServer();

    const created = await app.inject({
      method: 'PUT',
      url: settingsUrl,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: {
        enabled: true,
        serverId,
        consentText: 'First consent',
        questions: [{ id: 'q1', label: 'Why?', kind: 'short', required: true }],
        applyOpen: true,
      },
    });

    expect(created.statusCode).toBe(200);
    const createdBody = created.json();
    expect(createdBody.enabled).toBe(true);
    expect(createdBody.serverId).toBe(serverId);
    expect(createdBody.consentText).toBe('First consent');
    expect(createdBody.consentVersion).toBe(1);
    expect(createdBody.applyOpen).toBe(true);
    expect(createdBody.questions).toHaveLength(1);
    expect(createdBody.updatedAt).toBeTruthy();

    const updated = await app.inject({
      method: 'PUT',
      url: settingsUrl,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { consentText: 'Second consent' },
    });

    expect(updated.statusCode).toBe(200);
    expect(updated.json().consentVersion).toBe(2);
    expect(updated.json().enabled).toBe(true);

    const readBack = await app.inject({
      method: 'GET',
      url: settingsUrl,
      headers: { cookie },
    });
    expect(readBack.statusCode).toBe(200);
    expect(readBack.json().consentText).toBe('Second consent');

    const tooManyQuestions = await app.inject({
      method: 'PUT',
      url: settingsUrl,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: {
        questions: Array.from({ length: 11 }, (_, index) => ({
          id: `q${index}`,
          label: 'Question',
          kind: 'short',
        })),
      },
    });
    expect(tooManyQuestions.statusCode).toBe(400);
    expect(tooManyQuestions.json().code).toBe('invalid');

    const missingServer = await app.inject({
      method: 'PUT',
      url: settingsUrl,
      headers: { cookie, 'x-csrf-token': csrf },
      payload: { serverId: randomUUID() },
    });
    expect(missingServer.statusCode).toBe(404);
    expect(missingServer.json().code).toBe('not_found');
  });
});

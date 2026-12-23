import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from 'vitest';
import Fastify from 'fastify';
import { eq } from 'drizzle-orm';
import { sealBytes } from '@nakara-tickets/core';
import { openTestDb } from '@nakara-tickets/db/test-support';
import {
  blocks,
  createGateApplication,
  gameServers,
  gateApplications,
  gateConsents,
  gateLinkCodes,
  gateSettings,
  getGateApplication,
  guilds,
  hashGateLinkCode,
} from '@nakara-tickets/db';
import { installSession } from '../src/session.js';
import routes from '../src/routes/index.js';
import type { TicketsConfig } from '../src/config.js';
import { createTestSession, type TestSession } from './helpers/session.js';

// The shared link query reports used rows as code_not_found. Keep a seam so the
// route's code_taken mapping is covered as well.
vi.mock('@nakara-tickets/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@nakara-tickets/db')>();
  const realLinkGateCode = actual.linkGateCode;
  return {
    ...actual,
    linkGateCode: (...args: Parameters<typeof realLinkGateCode>) => {
      if (args[4] === 'TAKEN001') {
        throw new actual.GateError('code_taken', 'Gate link code has already been used');
      }
      return realLinkGateCode(...args);
    },
  };
});

describe('gate applicant routes', () => {
  const GUILD_A = '111111111111111111';
  const GUILD_B = '222222222222222222';
  const USER = '333333333333333333';
  const OTHER_USER = '555555555555555555';
  const UNKNOWN_APPLICATION = '99999999-9999-4999-8999-999999999999';

  const config: TicketsConfig = {
    ROLE: 'all',
    PORT: 8080,
    DATABASE_URL: 'postgres://localhost:5432/mock',
    TICKETS_DATA_KEY: Buffer.alloc(32, 7),
    DISCORD_TOKEN: 'mock-bot-token',
    DISCORD_APP_ID: '123456789012345678',
    DISCORD_CLIENT_SECRET: 'mock-client-secret',
    PUBLIC_ORIGIN: 'http://localhost:8080',
    ALLOWED_GUILD_IDS: [GUILD_A, GUILD_B],
    STORAGE_DIR: '/tmp/tickets',
  };

  let testEnv: Awaited<ReturnType<typeof openTestDb>>;
  let testDb: any;
  let app: ReturnType<typeof Fastify>;
  let session: TestSession;
  let otherSession: TestSession;

  beforeAll(async () => {
    testEnv = await openTestDb();
    testDb = testEnv.db;
  });

  afterAll(async () => {
    await testEnv.close();
  });

  afterEach(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await testEnv.reset();

    // The shared test helper predates the Gate tables, so clear them here.
    await testDb.delete(gateConsents);
    await testDb.delete(gateApplications);
    await testDb.delete(gateLinkCodes);
    await testDb.delete(gateSettings);

    await testDb.insert(guilds).values([
      { guild_id: GUILD_A, name: 'Guild A' },
      { guild_id: GUILD_B, name: 'Guild B' },
    ]);

    session = await createTestSession(testDb, config, { userId: USER, username: 'applicant' });
    otherSession = await createTestSession(testDb, config, { userId: OTHER_USER, username: 'other' });

    app = Fastify();
    app.decorate('config', config);
    app.decorate('db', testDb);
    await installSession(app, { config, db: testDb });
    await app.register(routes);
    await app.ready();
  });

  async function seedSettings(overrides: Partial<typeof gateSettings.$inferInsert> = {}) {
    const [row] = await testDb
      .insert(gateSettings)
      .values({
        guild_id: GUILD_A,
        enabled: true,
        consent_text: 'Consent v1',
        consent_version: 1,
        questions: [{ id: 'why', label: 'Why?', kind: 'short', required: true }],
        apply_open: true,
        ...overrides,
      })
      .returning();
    return row;
  }

  async function seedServer() {
    const [row] = await testDb
      .insert(gameServers)
      .values({
        guild_id: GUILD_A,
        name: 'Gate server',
        secret_enc: Buffer.alloc(32, 1),
        confirmed: true,
      })
      .returning();
    return row;
  }

  async function createApplication(
    userId = USER,
    overrides: Partial<Parameters<typeof createGateApplication>[2]> = {}
  ) {
    return createGateApplication(testDb, config.TICKETS_DATA_KEY, {
      guildId: GUILD_A,
      userId,
      answers: { why: 'Because' },
      consent: true,
      consentVersion: 1,
      under20: false,
      ...overrides,
    });
  }

  function applicationPayload(overrides: Record<string, unknown> = {}) {
    return {
      answers: { why: 'Because' },
      consent: true,
      consentVersion: 1,
      under20: false,
      ...overrides,
    };
  }

  function authHeaders(testSession: TestSession = session) {
    return { cookie: testSession.cookie, 'x-csrf-token': testSession.csrf };
  }

  function formUrl(guildId = GUILD_A) {
    return `/api/v1/guilds/${guildId}/gate/form`;
  }

  function applicationsUrl(guildId = GUILD_A) {
    return `/api/v1/guilds/${guildId}/gate/applications`;
  }

  function myApplicationsUrl(guildId = GUILD_A) {
    return `${applicationsUrl(guildId)}/me`;
  }

  it('returns the applicant form and only the latest own application summary', async () => {
    await seedSettings();

    const empty = await app.inject({
      method: 'GET',
      url: formUrl(),
      headers: { cookie: session.cookie },
    });
    expect(empty.statusCode).toBe(200);
    expect(empty.json().mine).toBeNull();

    const own = await createApplication();
    await createApplication(OTHER_USER);

    const res = await app.inject({
      method: 'GET',
      url: formUrl(),
      headers: { cookie: session.cookie },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      open: true,
      consentText: 'Consent v1',
      consentVersion: 1,
      questions: [{ id: 'why', label: 'Why?', kind: 'short', required: true }],
      mine: { id: own.id, status: 'pending' },
    });
  });

  it('answers 404 when Gate is not enabled and 409 when the gate is closed', async () => {
    const missing = await app.inject({
      method: 'GET',
      url: formUrl(),
      headers: { cookie: session.cookie },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().code).toBe('not_found');

    await seedSettings({ enabled: false });

    const disabled = await app.inject({
      method: 'GET',
      url: formUrl(),
      headers: { cookie: session.cookie },
    });
    expect(disabled.statusCode).toBe(404);
    expect(disabled.json().code).toBe('not_found');

    const closed = await app.inject({
      method: 'POST',
      url: applicationsUrl(),
      headers: authHeaders(),
      payload: applicationPayload(),
    });
    expect(closed.statusCode).toBe(409);
    expect(closed.json().code).toBe('closed');
  });

  it('requires a session on every applicant route', async () => {
    const requests: Array<{ method: string; url: string; payload?: Record<string, unknown> }> = [
      { method: 'GET', url: formUrl() },
      { method: 'GET', url: myApplicationsUrl() },
      { method: 'POST', url: applicationsUrl(), payload: applicationPayload() },
      {
        method: 'DELETE',
        url: `${myApplicationsUrl()}/${UNKNOWN_APPLICATION}`,
      },
      { method: 'POST', url: `/api/v1/guilds/${GUILD_A}/gate/link`, payload: { code: 'ABCDEFGH' } },
      {
        method: 'POST',
        url: `${myApplicationsUrl()}/${UNKNOWN_APPLICATION}/consent`,
        payload: { consent: true, consentVersion: 1 },
      },
    ];

    for (const request of requests) {
      const res = await app.inject(request);
      expect(res.statusCode).toBe(401);
    }
  });

  it('creates a pending application and refuses a second pending one', async () => {
    await seedSettings();

    const res = await app.inject({
      method: 'POST',
      url: applicationsUrl(),
      headers: authHeaders(),
      payload: applicationPayload(),
    });

    expect(res.statusCode).toBe(201);
    const created = res.json();
    expect(created.status).toBe('pending');
    expect(typeof created.id).toBe('string');

    const stored = await getGateApplication(testDb, config.TICKETS_DATA_KEY, GUILD_A, created.id);
    expect(stored.user_id).toBe(USER);
    expect(stored.status).toBe('pending');
    expect(stored.answers).toEqual({ why: 'Because' });

    const duplicate = await app.inject({
      method: 'POST',
      url: applicationsUrl(),
      headers: authHeaders(),
      payload: applicationPayload(),
    });
    expect(duplicate.statusCode).toBe(409);
    expect(duplicate.json().code).toBe('already_pending');
  });

  it('maps application payload validation, consent and guardian errors', async () => {
    await seedSettings();

    const tooLong = await app.inject({
      method: 'POST',
      url: applicationsUrl(),
      headers: authHeaders(),
      payload: applicationPayload({ answers: { why: 'x'.repeat(1001) } }),
    });
    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.json().code).toBe('invalid');

    const noConsent = await app.inject({
      method: 'POST',
      url: applicationsUrl(),
      headers: authHeaders(),
      payload: applicationPayload({ consent: false }),
    });
    expect(noConsent.statusCode).toBe(400);
    expect(noConsent.json().code).toBe('consent_required');

    const noGuardian = await app.inject({
      method: 'POST',
      url: applicationsUrl(),
      headers: authHeaders(),
      payload: applicationPayload({ under20: true }),
    });
    expect(noGuardian.statusCode).toBe(400);
    expect(noGuardian.json().code).toBe('guardian_required');
  });

  it('maps consent version, block and closed Gate errors', async () => {
    await seedSettings();

    const stale = await app.inject({
      method: 'POST',
      url: applicationsUrl(),
      headers: authHeaders(),
      payload: applicationPayload({ consentVersion: 2 }),
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe('consent_outdated');

    await testDb.insert(blocks).values({
      guild_id: GUILD_A,
      user_id: USER,
      reason: 'Blocked from applying',
      created_by: OTHER_USER,
    });

    const blocked = await app.inject({
      method: 'POST',
      url: applicationsUrl(),
      headers: authHeaders(),
      payload: applicationPayload(),
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe('blocked');

    await testDb
      .update(gateSettings)
      .set({ enabled: false })
      .where(eq(gateSettings.guild_id, GUILD_A));

    const closed = await app.inject({
      method: 'POST',
      url: applicationsUrl(),
      headers: authHeaders(),
      payload: applicationPayload(),
    });
    expect(closed.statusCode).toBe(409);
    expect(closed.json().code).toBe('closed');
  });

  it('never returns answers or the staff review note from the applicant list', async () => {
    await seedSettings();
    const own = await createApplication();
    await createApplication(OTHER_USER);

    await testDb
      .update(gateApplications)
      .set({
        reviewed_by: 'staff-user',
        reviewed_at: new Date('2026-01-02T03:04:05.000Z'),
        review_note_enc: sealBytes(
          config.TICKETS_DATA_KEY,
          Buffer.from('staff-only secret note', 'utf8')
        ),
      })
      .where(eq(gateApplications.id, own.id));

    const res = await app.inject({
      method: 'GET',
      url: myApplicationsUrl(),
      headers: { cookie: session.cookie },
    });

    expect(res.statusCode).toBe(200);
    const list = res.json();
    expect(Array.isArray(list)).toBe(true);
    expect(list).toHaveLength(1);

    const item = list[0];
    expect(item.id).toBe(own.id);
    expect(item.status).toBe('pending');
    expect(item.createdAt).toEqual(expect.any(String));
    expect(item.reviewedAt).toBe('2026-01-02T03:04:05.000Z');
    expect(item).not.toHaveProperty('answers');
    expect(item).not.toHaveProperty('reviewNote');
    expect(item).not.toHaveProperty('review_note');
    expect(res.body).not.toContain('staff-only secret note');
  });

  it('withdraws only the user own pending application', async () => {
    await seedSettings();
    const own = await createApplication();
    const other = await createApplication(OTHER_USER);

    const res = await app.inject({
      method: 'DELETE',
      url: `${myApplicationsUrl()}/${own.id}`,
      headers: authHeaders(),
    });
    expect(res.statusCode).toBe(204);

    const stored = await getGateApplication(testDb, config.TICKETS_DATA_KEY, GUILD_A, own.id);
    expect(stored.status).toBe('withdrawn');
    expect(stored.answers).toEqual({});
    expect(stored.guardian).toBeNull();
    expect(stored.review_note).toBeNull();

    const foreign = await app.inject({
      method: 'DELETE',
      url: `${myApplicationsUrl()}/${other.id}`,
      headers: authHeaders(),
    });
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json().code).toBe('not_found');

    const again = await app.inject({
      method: 'DELETE',
      url: `${myApplicationsUrl()}/${own.id}`,
      headers: authHeaders(),
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('invalid_transition');
  });

  it('re-consents only the user own pending application', async () => {
    await seedSettings();
    const own = await createApplication();
    const other = await createApplication(OTHER_USER);

    await testDb
      .update(gateSettings)
      .set({ consent_text: 'Consent v2', consent_version: 2 })
      .where(eq(gateSettings.guild_id, GUILD_A));

    const stale = await app.inject({
      method: 'POST',
      url: `${myApplicationsUrl()}/${own.id}/consent`,
      headers: authHeaders(),
      payload: { consent: true, consentVersion: 1 },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe('consent_outdated');

    const foreign = await app.inject({
      method: 'POST',
      url: `${myApplicationsUrl()}/${other.id}/consent`,
      headers: authHeaders(),
      payload: { consent: true, consentVersion: 2 },
    });
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json().code).toBe('not_found');

    const withoutConsent = await app.inject({
      method: 'POST',
      url: `${myApplicationsUrl()}/${own.id}/consent`,
      headers: authHeaders(),
      payload: { consent: false, consentVersion: 2 },
    });
    expect(withoutConsent.statusCode).toBe(400);
    expect(withoutConsent.json().code).toBe('consent_required');

    const res = await app.inject({
      method: 'POST',
      url: `${myApplicationsUrl()}/${own.id}/consent`,
      headers: authHeaders(),
      payload: { consent: true, consentVersion: 2 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, id: own.id, consentVersion: 2 });

    const [updated] = await testDb
      .select()
      .from(gateApplications)
      .where(eq(gateApplications.id, own.id));
    expect(updated.consent_version).toBe(2);

    const consents = await testDb
      .select()
      .from(gateConsents)
      .where(eq(gateConsents.application_id, own.id));
    expect(consents.map((row: any) => row.consent_version).sort()).toEqual([1, 2]);

    await testDb
      .update(gateApplications)
      .set({ status: 'approved' })
      .where(eq(gateApplications.id, own.id));

    const notPending = await app.inject({
      method: 'POST',
      url: `${myApplicationsUrl()}/${own.id}/consent`,
      headers: authHeaders(),
      payload: { consent: true, consentVersion: 2 },
    });
    expect(notPending.statusCode).toBe(409);
    expect(notPending.json().code).toBe('invalid_transition');
  });

  it('links a valid code and treats unknown, expired and used codes the same', async () => {
    await seedSettings();
    const server = await seedServer();
    await testDb
      .update(gateSettings)
      .set({ server_id: server.id })
      .where(eq(gateSettings.guild_id, GUILD_A));

    const own = await createApplication();
    const [code] = await testDb
      .insert(gateLinkCodes)
      .values({
        guild_id: GUILD_A,
        server_id: server.id,
        code_hash: hashGateLinkCode('ABCDEFGH'),
        player_hash: 'a'.repeat(64),
        name: 'Player',
        expires_at: new Date(Date.now() + 60_000),
      })
      .returning();

    const ok = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/gate/link`,
      headers: authHeaders(),
      payload: { code: 'ABCDEFGH' },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ ok: true });

    const [storedApplication] = await testDb
      .select()
      .from(gateApplications)
      .where(eq(gateApplications.id, own.id));
    expect(storedApplication.link_code_id).toBe(code.id);

    const [storedCode] = await testDb
      .select()
      .from(gateLinkCodes)
      .where(eq(gateLinkCodes.id, code.id));
    expect(storedCode.used_by).toBe(USER);
    expect(storedCode.used_at).not.toBeNull();

    await testDb.insert(gateLinkCodes).values({
      guild_id: GUILD_A,
      server_id: server.id,
      code_hash: hashGateLinkCode('EXPIRED1'),
      player_hash: 'b'.repeat(64),
      name: 'Expired',
      expires_at: new Date(Date.now() - 60_000),
    });

    const expired = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/gate/link`,
      headers: authHeaders(),
      payload: { code: 'EXPIRED1' },
    });
    expect(expired.statusCode).toBe(404);

    await testDb.insert(gateLinkCodes).values({
      guild_id: GUILD_A,
      server_id: server.id,
      code_hash: hashGateLinkCode('USEDBYOT'),
      player_hash: 'c'.repeat(64),
      name: 'Other player',
      expires_at: new Date(Date.now() + 60_000),
      used_by: OTHER_USER,
      used_at: new Date(),
    });

    const usedByOther = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/gate/link`,
      headers: authHeaders(),
      payload: { code: 'USEDBYOT' },
    });
    expect(usedByOther.statusCode).toBe(404);

    // The shared query maps a used row to code_not_found; the mock at the top of
    // this file makes the route's code_taken mapping reachable too.
    const taken = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/gate/link`,
      headers: authHeaders(),
      payload: { code: 'TAKEN001' },
    });
    expect(taken.statusCode).toBe(404);

    const unknown = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/gate/link`,
      headers: authHeaders(),
      payload: { code: 'NOSUCH12' },
    });
    expect(unknown.statusCode).toBe(404);

    const genericNotFound = {
      code: 'code_not_found',
      message: 'code_not_found',
    };
    expect(unknown.json()).toEqual(genericNotFound);
    expect(expired.json()).toEqual(genericNotFound);
    expect(usedByOther.json()).toEqual(genericNotFound);
    expect(taken.json()).toEqual(genericNotFound);
    expect(expired.body).toBe(unknown.body);
    expect(usedByOther.body).toBe(unknown.body);
    expect(taken.body).toBe(unknown.body);

    const noApplication = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/gate/link`,
      headers: authHeaders(otherSession),
      payload: { code: 'NOSUCH12' },
    });
    expect(noApplication.statusCode).toBe(404);
    expect(noApplication.json().code).toBe('no_application');
  });

  it('rate limits link attempts after five tries per ten minutes per user', async () => {
    await seedSettings();
    await seedServer();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/guilds/${GUILD_A}/gate/link`,
        headers: authHeaders(),
        payload: { code: `MISSING${attempt}` },
      });
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe('no_application');
    }

    const limited = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/gate/link`,
      headers: authHeaders(),
      payload: { code: 'ABCDEFGH' },
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json().code).toBe('rate_limited');

    const otherUser = await app.inject({
      method: 'POST',
      url: `/api/v1/guilds/${GUILD_A}/gate/link`,
      headers: authHeaders(otherSession),
      payload: { code: 'ABCDEFGH' },
    });
    expect(otherUser.statusCode).toBe(404);
    expect(otherUser.json().code).toBe('no_application');
  });

  it('rate limits application creation after three per hour per user', async () => {
    await seedSettings();

    const first = await app.inject({
      method: 'POST',
      url: applicationsUrl(),
      headers: authHeaders(),
      payload: applicationPayload(),
    });
    expect(first.statusCode).toBe(201);

    const second = await app.inject({
      method: 'POST',
      url: applicationsUrl(),
      headers: authHeaders(),
      payload: applicationPayload(),
    });
    expect(second.statusCode).toBe(409);
    expect(second.json().code).toBe('already_pending');

    const third = await app.inject({
      method: 'POST',
      url: applicationsUrl(),
      headers: authHeaders(),
      payload: applicationPayload(),
    });
    expect(third.statusCode).toBe(409);
    expect(third.json().code).toBe('already_pending');

    const limited = await app.inject({
      method: 'POST',
      url: applicationsUrl(),
      headers: authHeaders(),
      payload: applicationPayload(),
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json().code).toBe('rate_limited');

    const otherUser = await app.inject({
      method: 'POST',
      url: applicationsUrl(),
      headers: authHeaders(otherSession),
      payload: applicationPayload(),
    });
    expect(otherUser.statusCode).toBe(201);
  });
});

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { randomBytes } from 'node:crypto';
import * as schema from '../src/schema.js';
import type { TicketsDb } from '../src/index.js';
import { openTestDb, type TestDbHandle } from '../test-support/pglite.js';
import {
  appendMessage,
  createCategory,
  ensureGuild,
  getSlaSettings,
  getTicket,
  openTicket,
  putSlaSettings,
  slaReport,
} from '../src/index.js';

const GUILD = 'guild-sla';
const GUILD_2 = 'guild-sla-2';

const FROM = new Date('2026-01-01T00:00:00Z');
const TO = new Date('2026-02-01T00:00:00Z');
const NOW = new Date('2026-01-10T00:00:00Z');
const BASE = Date.parse('2026-01-02T00:00:00Z');

const CATEGORY_1 = '11111111-1111-1111-1111-111111111111';
const CATEGORY_2 = '22222222-2222-2222-2222-222222222222';

const T_MET = '33333333-3333-3333-3333-333333333333';
const T_SLOW = '44444444-4444-4444-4444-444444444444';
const T_OPEN = '55555555-5555-5555-5555-555555555555';
const T_CLOSED_NO_RESPONSE = '66666666-6666-6666-6666-666666666666';
const T_WITHIN_TARGET = '77777777-7777-7777-7777-777777777777';
const T_BOUNDARY = '88888888-8888-8888-8888-888888888888';
const T_OTHER_CATEGORY = '99999999-9999-9999-9999-999999999999';
const T_OUTSIDE_WINDOW = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

function atMinutes(value: number): Date {
  return new Date(BASE + value * 60_000);
}

async function seedReportFixture(db: TicketsDb) {
  await ensureGuild(db, GUILD, 'SLA Guild');
  await db.insert(schema.categories).values([
    {
      id: CATEGORY_1,
      guild_id: GUILD,
      name: 'Support',
      parent_channel_id: 'channel-support',
    },
    {
      id: CATEGORY_2,
      guild_id: GUILD,
      name: 'Billing',
      parent_channel_id: 'channel-billing',
    },
  ]);

  const rows: (typeof schema.tickets.$inferInsert)[] = [
    {
      id: T_MET,
      guild_id: GUILD,
      number: 1,
      category_id: CATEGORY_1,
      status: 'closed',
      opener_id: 'opener-1',
      channel_id: 'channel-ticket-1',
      created_at: atMinutes(0),
      first_response_at: atMinutes(30),
      closed_at: atMinutes(12 * 60),
    },
    {
      id: T_SLOW,
      guild_id: GUILD,
      number: 2,
      category_id: CATEGORY_1,
      status: 'closed',
      opener_id: 'opener-1',
      channel_id: 'channel-ticket-2',
      created_at: atMinutes(0),
      first_response_at: atMinutes(120),
      closed_at: atMinutes(36 * 60),
    },
    {
      id: T_OPEN,
      guild_id: GUILD,
      number: 3,
      category_id: CATEGORY_1,
      status: 'open',
      opener_id: 'opener-1',
      channel_id: 'channel-ticket-3',
      created_at: atMinutes(0),
    },
    {
      id: T_CLOSED_NO_RESPONSE,
      guild_id: GUILD,
      number: 4,
      category_id: CATEGORY_1,
      status: 'closed',
      opener_id: 'opener-1',
      channel_id: 'channel-ticket-4',
      created_at: atMinutes(0),
      closed_at: atMinutes(72 * 60),
    },
    {
      id: T_WITHIN_TARGET,
      guild_id: GUILD,
      number: 5,
      category_id: CATEGORY_1,
      status: 'claimed',
      opener_id: 'opener-1',
      channel_id: 'channel-ticket-5',
      created_at: new Date('2026-01-09T23:30:00Z'),
    },
    {
      id: T_BOUNDARY,
      guild_id: GUILD,
      number: 6,
      category_id: CATEGORY_1,
      status: 'closed',
      opener_id: 'opener-1',
      channel_id: 'channel-ticket-6',
      created_at: atMinutes(0),
      first_response_at: atMinutes(60),
      closed_at: atMinutes(24 * 60),
    },
    {
      id: T_OTHER_CATEGORY,
      guild_id: GUILD,
      number: 7,
      category_id: CATEGORY_2,
      status: 'closed',
      opener_id: 'opener-1',
      channel_id: 'channel-ticket-7',
      created_at: atMinutes(0),
      first_response_at: atMinutes(10),
      closed_at: atMinutes(120),
    },
    {
      id: T_OUTSIDE_WINDOW,
      guild_id: GUILD,
      number: 8,
      category_id: CATEGORY_1,
      status: 'closed',
      opener_id: 'opener-1',
      channel_id: 'channel-ticket-8',
      created_at: new Date('2025-12-31T00:00:00Z'),
      first_response_at: new Date('2025-12-31T00:10:00Z'),
      closed_at: new Date('2025-12-31T01:00:00Z'),
    },
  ];

  await db.insert(schema.tickets).values(rows);
}

describe('SLA database queries', () => {
  let testDb: TestDbHandle;
  let db: TicketsDb;

  beforeAll(async () => {
    testDb = await openTestDb();
    db = testDb.db;
  });

  beforeEach(async () => {
    await testDb.reset();
    await db.insert(schema.guilds).values([
      { guild_id: GUILD, name: 'SLA Guild' },
      { guild_id: GUILD_2, name: 'SLA Guild 2' },
    ]);
  });

  afterAll(async () => {
    await testDb.close();
  });

  it('putSlaSettings upserts targets and null clears them', async () => {
    expect(await getSlaSettings(db, GUILD)).toBeNull();

    const created = await putSlaSettings(db, GUILD, {
      firstResponseMinutes: 60,
      resolveHours: 24,
    });
    expect(created).toMatchObject({
      guild_id: GUILD,
      first_response_minutes: 60,
      resolve_hours: 24,
    });
    expect(created.updated_at).toBeInstanceOf(Date);

    expect(await getSlaSettings(db, GUILD)).toMatchObject({
      first_response_minutes: 60,
      resolve_hours: 24,
    });

    const updated = await putSlaSettings(db, GUILD, {
      firstResponseMinutes: 120,
    });
    expect(updated).toMatchObject({
      guild_id: GUILD,
      first_response_minutes: 120,
      resolve_hours: 24,
    });

    const cleared = await putSlaSettings(db, GUILD, {
      firstResponseMinutes: null,
      resolveHours: null,
    });
    expect(cleared.first_response_minutes).toBeNull();
    expect(cleared.resolve_hours).toBeNull();

    // Settings are per guild, so another guild is still unset.
    expect(await getSlaSettings(db, GUILD_2)).toBeNull();
  });

  it('putSlaSettings enforces the target bounds and rejects fractions', async () => {
    const invalidPatches = [
      { firstResponseMinutes: 0 },
      { firstResponseMinutes: 10_081 },
      { firstResponseMinutes: 1.5 },
      { firstResponseMinutes: Number.NaN },
      { resolveHours: 0 },
      { resolveHours: 2_161 },
      { resolveHours: -1 },
      { resolveHours: 24.5 },
    ];

    for (const patch of invalidPatches) {
      await expect(putSlaSettings(db, GUILD, patch)).rejects.toThrow(RangeError);
    }

    const minimum = await putSlaSettings(db, GUILD, {
      firstResponseMinutes: 1,
      resolveHours: 1,
    });
    expect(minimum).toMatchObject({
      first_response_minutes: 1,
      resolve_hours: 1,
    });

    const maximum = await putSlaSettings(db, GUILD, {
      firstResponseMinutes: 10_080,
      resolveHours: 2_160,
    });
    expect(maximum).toMatchObject({
      first_response_minutes: 10_080,
      resolve_hours: 2_160,
    });
  });

  it('a staff message from the opener does not set first_response_at; another staff member does', async () => {
    const category = await createCategory(db, GUILD, {
      name: 'Support',
      parentChannelId: 'channel-support',
    });
    const ticket = await openTicket(db, {
      guildId: GUILD,
      categoryId: category.id,
      openerId: 'opener-1',
      channelId: 'channel-message',
    });
    const key = randomBytes(32);

    await appendMessage(db, key, {
      guildId: GUILD,
      ticketId: ticket.id,
      id: 'message-opener-staff',
      authorId: 'opener-1',
      authorName: 'Opener',
      isStaff: true,
      content: 'Trying to help myself',
    });

    const afterOpener = await getTicket(db, GUILD, ticket.id);
    expect(afterOpener.first_response_at).toBeNull();

    await appendMessage(db, key, {
      guildId: GUILD,
      ticketId: ticket.id,
      id: 'message-other-staff',
      authorId: 'staff-1',
      authorName: 'Staff Member',
      isStaff: true,
      content: 'Hello, how can we help?',
    });

    const afterStaff = await getTicket(db, GUILD, ticket.id);
    expect(afterStaff.first_response_at).not.toBeNull();
  });

  it('slaReport counts met, breached and open-breaching tickets per target', async () => {
    await seedReportFixture(db);
    await putSlaSettings(db, GUILD, {
      firstResponseMinutes: 60,
      resolveHours: 24,
    });

    const report = await slaReport(db, GUILD, {
      from: FROM,
      to: TO,
      now: NOW,
    });

    expect(report.tickets).toBe(7);
    expect(report.firstResponse).toEqual({
      target: 60,
      measured: 4,
      met: 3,
      breached: 2,
      open_breaching: 1,
    });
    expect(report.resolve).toEqual({
      target: 24,
      measured: 5,
      met: 3,
      breached: 2,
      open_breaching: 1,
    });
  });

  it('slaReport filters tickets by category', async () => {
    await seedReportFixture(db);
    await putSlaSettings(db, GUILD, {
      firstResponseMinutes: 60,
      resolveHours: 24,
    });

    const report = await slaReport(db, GUILD, {
      from: FROM,
      to: TO,
      now: NOW,
      categoryId: CATEGORY_1,
    });

    expect(report.tickets).toBe(6);
    expect(report.firstResponse).toEqual({
      target: 60,
      measured: 3,
      met: 2,
      breached: 2,
      open_breaching: 1,
    });
    expect(report.resolve).toEqual({
      target: 24,
      measured: 4,
      met: 2,
      breached: 2,
      open_breaching: 1,
    });

    const otherCategory = await slaReport(db, GUILD, {
      from: FROM,
      to: TO,
      now: NOW,
      categoryId: CATEGORY_2,
    });
    expect(otherCategory.tickets).toBe(1);
    expect(otherCategory.firstResponse.met).toBe(1);
    expect(otherCategory.resolve.met).toBe(1);
  });

  it('slaReport with null targets reports no met or breached tickets', async () => {
    await seedReportFixture(db);
    await putSlaSettings(db, GUILD, {
      firstResponseMinutes: null,
      resolveHours: null,
    });

    const report = await slaReport(db, GUILD, {
      from: FROM,
      to: TO,
      now: NOW,
    });

    expect(report.tickets).toBe(7);
    expect(report.firstResponse).toEqual({
      target: null,
      measured: 4,
      met: 0,
      breached: 0,
      open_breaching: 0,
    });
    expect(report.resolve).toEqual({
      target: null,
      measured: 5,
      met: 0,
      breached: 0,
      open_breaching: 0,
    });
  });
});

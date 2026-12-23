import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { createHash } from 'node:crypto';
import * as schema from '@nakara-tickets/db';
import { signBridge, sealBytes } from '@nakara-tickets/core';
import { openTestDb } from '@nakara-tickets/db/test-support';
import { buildApp } from '../src/app.js';
import { installBridgeAuth } from '../src/bridge/auth.js';
import { registerBridgeEventKind } from '../src/routes/bridge-events.js';
import { validateGateEvents } from '../src/routes/gate-events.js';
import type { TicketsConfig } from '../src/config.js';

const key = Buffer.alloc(32, 5);
const guild = '123456789012345678';
const player = 'a'.repeat(64);

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

describe('gate bridge events API', () => {
  let env: Awaited<ReturnType<typeof openTestDb>>;
  let db: any;
  let config: TicketsConfig;
  let seq = 0;

  beforeAll(async () => {
    env = await openTestDb();
    db = env.db;
  });
  afterAll(async () => {
    await env.close();
  });
  beforeEach(async () => {
    await env.reset();
    config = {
      ROLE: 'all',
      PORT: 8080,
      DATABASE_URL: 'postgres://test',
      TICKETS_DATA_KEY: key,
      DISCORD_TOKEN: 'test-token',
      DISCORD_APP_ID: '123456789012345678',
      DISCORD_CLIENT_SECRET: 'test-secret',
      PUBLIC_ORIGIN: 'http://localhost:8080',
      ALLOWED_GUILD_IDS: [guild],
      STORAGE_DIR: '/data/files',
    };
    await db.insert(schema.guilds).values({ guild_id: guild, name: 'Test Guild' });
  });

  function app() {
    const instance = buildApp({ db, config });
    installBridgeAuth(instance, { db, dataKey: key });
    return instance;
  }
  async function server(seed: number) {
    const secret = Buffer.alloc(32, seed);
    const [row] = await db
      .insert(schema.gameServers)
      .values({ guild_id: guild, name: 'Gate', secret_enc: sealBytes(key, secret), confirmed: true })
      .returning();
    return { id: row.id as string, secret };
  }
  function signed(id: string, secret: Buffer, kind: string, events: any[], nonce = 'nonce-gate-' + String(++seq).padStart(16, '0')) {
    const timestamp = Math.floor(Date.now() / 1000);
    const payload = JSON.stringify({ kind, events });
    const signature = signBridge(secret, { timestamp, nonce, method: 'POST', pathWithQuery: '/bridge/v1/events', body: payload });
    return {
      headers: {
        'content-type': 'application/json',
        'x-tickets-server': id,
        'x-tickets-timestamp': String(timestamp),
        'x-tickets-nonce': nonce,
        'x-tickets-signature': signature,
        'x-tickets-protocol': '1',
      },
      payload,
    };
  }
  function post(instance: any, id: string, secret: Buffer, kind: string, events: any[]) {
    const { headers, payload } = signed(id, secret, kind, events);
    return instance.inject({ method: 'POST', url: '/bridge/v1/events', headers, payload });
  }
  function linkEvent(code: string, overrides: Record<string, unknown> = {}) {
    return {
      type: 'link_code',
      code,
      player,
      name: 'Player',
      at: Math.floor(Date.now() / 1000),
      ...overrides,
    } as {
      type: string;
      code: string;
      player: string;
      name: string;
      at: number | string;
      [key: string]: unknown;
    };
  }

  it('stores one gate_link_codes row per event with a hashed code and no raw code', async () => {
    const instance = app();
    const srv = await server(1);
    const events = [
      linkEvent('ABCDEFGH', { name: 'Player One' }),
      linkEvent('JKLMNPQR', { name: 'Player Two' }),
      linkEvent('STUVWXYZ', { name: 'Player Three' }),
    ];

    const res = await post(instance, srv.id, srv.secret, 'gate', events);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });

    const rows = await db.select().from(schema.gateLinkCodes);
    expect(rows).toHaveLength(events.length);
    for (const event of events) {
      const row = rows.find((candidate: any) => candidate.code_hash === sha256(event.code));
      expect(row).toBeTruthy();
      expect(row.server_id).toBe(srv.id);
      expect(row.guild_id).toBe(guild);
      expect(row.player_hash).toBe(player);
      expect(row.name).toBe(event.name);
      expect(row.code_enc).toBeNull();
      expect(JSON.stringify(row)).not.toContain(event.code);
    }
  });

  it('refuses the whole batch and stores nothing when any event is invalid', async () => {
    const instance = app();
    const srv = await server(2);
    const valid = linkEvent('ABCDEFGH');
    const cases: Array<[any, string]> = [
      [linkEvent('ABCDEFG0'), 'code'],
      [linkEvent('23456789', { player: 'A'.repeat(64) }), 'player'],
      [linkEvent('23456789', { name: 'x'.repeat(33) }), 'name'],
      [linkEvent('23456789', { at: 1.5 }), 'at'],
      [linkEvent('23456789', { type: 'unknown' }), 'type'],
    ];

    for (const [invalid, field] of cases) {
      const res = await post(instance, srv.id, srv.secret, 'gate', [valid, invalid]);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid', field });
      expect(await db.select().from(schema.gateLinkCodes)).toHaveLength(0);
    }
  });

  it('skips a duplicate code in a second batch', async () => {
    const instance = app();
    const srv = await server(3);
    const first = linkEvent('ABCDEFGH');
    expect((await post(instance, srv.id, srv.secret, 'gate', [first])).statusCode).toBe(200);

    const duplicate = linkEvent('ABCDEFGH', { name: 'Other Player', player: 'b'.repeat(64) });
    const res = await post(instance, srv.id, srv.secret, 'gate', [duplicate]);
    expect(res.statusCode).toBe(200);

    const rows = await db.select().from(schema.gateLinkCodes);
    expect(rows).toHaveLength(1);
    expect(rows[0].code_hash).toBe(sha256('ABCDEFGH'));
    expect(rows[0].name).toBe(first.name);
  });

  it('answers 400 with the failing field and 500 handler_failed for other errors', async () => {
    const instance = app();
    const srv = await server(4);

    const invalid = await post(instance, srv.id, srv.secret, 'gate', [linkEvent('ABCDEFG0')]);
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({ error: 'invalid', field: 'code' });

    registerBridgeEventKind('test.boom', async () => {
      throw new Error('boom');
    });
    const boom = await post(instance, srv.id, srv.secret, 'test.boom', []);
    expect(boom.statusCode).toBe(500);
    expect(boom.json()).toEqual({ error: 'handler_failed' });
  });

  describe('validateGateEvents', () => {
    it('accepts a valid batch', () => {
      expect(validateGateEvents([linkEvent('ABCDEFGH'), linkEvent('23456789')])).toEqual({ ok: true });
    });

    it('reports the first failing field', () => {
      const cases: Array<[any, string]> = [
        ['not-an-array', 'events'],
        [[null], 'event'],
        [[{ ...linkEvent('ABCDEFGH'), type: 'other' }], 'type'],
        [[linkEvent('ABCDE')], 'code'],
        [[linkEvent('ABCDEFG0')], 'code'],
        [[linkEvent('ABCDEFGH', { player: 'A'.repeat(64) })], 'player'],
        [[linkEvent('ABCDEFGH', { name: '' })], 'name'],
        [[linkEvent('ABCDEFGH', { name: 'x'.repeat(33) })], 'name'],
        [[linkEvent('ABCDEFGH', { at: 1.5 })], 'at'],
        [[linkEvent('ABCDEFGH', { at: '1' })], 'at'],
        [[linkEvent('ABCDEFGH', { extra: true })], 'extra'],
      ];

      for (const [input, field] of cases) {
        expect(validateGateEvents(input)).toEqual({ ok: false, field });
      }
    });

    it('validates every event in the batch', () => {
      expect(validateGateEvents([linkEvent('ABCDEFGH'), linkEvent('bad')])).toEqual({
        ok: false,
        field: 'code',
      });
    });
  });
});

import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import * as schema from '@nakara-tickets/db';
import { signBridge, sealBytes } from '@nakara-tickets/core';
import { openTestDb } from '@nakara-tickets/db/test-support';
import { buildApp } from '../src/app.js';
import { installBridgeAuth } from '../src/bridge/auth.js';
import type { TicketsConfig } from '../src/config.js';

const key = Buffer.alloc(32, 5);
const guild = '123456789012345678';
const player = 'a'.repeat(64);
const otherPlayer = 'b'.repeat(64);

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

describe('pulse bridge events API', () => {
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
      .values({ guild_id: guild, name: 'Pulse', secret_enc: sealBytes(key, secret), confirmed: true })
      .returning();
    return { id: row.id as string, secret };
  }
  async function setPulseEnabled(enabled: boolean) {
    await db.insert(schema.pulseSettings).values({ guild_id: guild, enabled });
  }
  function signed(id: string, secret: Buffer, kind: string, events: any[], nonce = 'nonce-pulse-' + String(++seq).padStart(16, '0')) {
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
  function pulseEvent(type: string, overrides: Record<string, unknown> = {}) {
    return {
      type,
      player,
      at: nowSeconds(),
      ...overrides,
    } as {
      type: string;
      player: string;
      at: number;
      [key: string]: unknown;
    };
  }
  function guardCount(overrides: Record<string, unknown> = {}) {
    return {
      type: 'guard_count',
      at: nowSeconds(),
      data: { check: 'speed', n: 2 },
      ...overrides,
    } as {
      type: string;
      at: number;
      data: Record<string, unknown>;
      [key: string]: unknown;
    };
  }

  it('stores a valid batch when pulse settings are enabled', async () => {
    const instance = app();
    const srv = await server(1);
    await setPulseEnabled(true);
    const at = nowSeconds();
    const events = [
      { type: 'join', player, at, data: { fw: 'qbx' } },
      { type: 'leave', player, at, data: { seconds: 120 } },
      { type: 'firsthour_step', player, at, data: { step: 'name', index: 1, total: 3 } },
      { type: 'firsthour_done', player, at, data: { seconds: 3600 } },
      { type: 'gate_approved', player, at },
      { type: 'guard_count', at, data: { check: 'speed', n: 4 } },
    ];

    const res = await post(instance, srv.id, srv.secret, 'pulse', events);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });

    const rows = await db.select().from(schema.pulseEvents);
    expect(rows).toHaveLength(events.length);
    for (const event of events) {
      const row = rows.find((candidate: any) => candidate.type === event.type);
      expect(row).toBeTruthy();
      expect(row.guild_id).toBe(guild);
      expect(row.server_id).toBe(srv.id);
      expect(row.at.getTime()).toBe(event.at * 1000);
    }

    const join = rows.find((row: any) => row.type === 'join');
    expect(join.player_hash).toBe(player);
    const guard = rows.find((row: any) => row.type === 'guard_count');
    expect(guard.player_hash).toBeNull();
    expect(guard.data).toEqual({ check: 'speed', n: 4 });
  });

  it('accepts and drops the batch when pulse settings are missing or disabled', async () => {
    const instance = app();
    const srv = await server(2);
    const events = [pulseEvent('join'), pulseEvent('leave', { data: { seconds: 60 } })];

    const missing = await post(instance, srv.id, srv.secret, 'pulse', events);
    expect(missing.statusCode).toBe(200);
    expect(missing.json()).toEqual({ ok: true });
    expect(await db.select().from(schema.pulseEvents)).toHaveLength(0);

    await setPulseEnabled(false);
    const disabled = await post(instance, srv.id, srv.secret, 'pulse', events);
    expect(disabled.statusCode).toBe(200);
    expect(disabled.json()).toEqual({ ok: true });
    expect(await db.select().from(schema.pulseEvents)).toHaveLength(0);
    expect(await db.select().from(schema.pulsePlayers)).toHaveLength(0);
  });

  it('refuses the whole batch with 400 and stores nothing when any event is invalid', async () => {
    const instance = app();
    const srv = await server(3);
    await setPulseEnabled(true);
    const at = nowSeconds();
    const valid = { type: 'join', player, at };
    const cases: Array<[any, string]> = [
      [pulseEvent('join', { player: 'A'.repeat(64) }), 'player'],
      [pulseEvent('join', { player: 'abc' }), 'player'],
      [guardCount({ player }), 'player'],
      [pulseEvent('join', { at: at - 8 * 24 * 60 * 60 }), 'at'],
      [pulseEvent('join', { at: at + 10 * 60 }), 'at'],
      [pulseEvent('join', { data: { blob: 'x'.repeat(1100) } }), 'data'],
    ];

    for (const [invalid, field] of cases) {
      const res = await post(instance, srv.id, srv.secret, 'pulse', [valid, invalid]);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ error: 'invalid', field });
      expect(await db.select().from(schema.pulseEvents)).toHaveLength(0);
      expect(await db.select().from(schema.pulsePlayers)).toHaveLength(0);
    }
  });

  it('stores guard_count with a null player hash', async () => {
    const instance = app();
    const srv = await server(4);
    await setPulseEnabled(true);

    const res = await post(instance, srv.id, srv.secret, 'pulse', [guardCount()]);
    expect(res.statusCode).toBe(200);

    const rows = await db.select().from(schema.pulseEvents);
    expect(rows).toHaveLength(1);
    expect(rows[0].type).toBe('guard_count');
    expect(rows[0].player_hash).toBeNull();
    expect(rows[0].data).toEqual({ check: 'speed', n: 2 });
    expect(await db.select().from(schema.pulsePlayers)).toHaveLength(0);
  });

  it('upserts pulse_players on joins and keeps the first and last seen times', async () => {
    const instance = app();
    const srv = await server(5);
    await setPulseEnabled(true);
    const first = nowSeconds() - 120;
    const last = nowSeconds();

    const firstRes = await post(instance, srv.id, srv.secret, 'pulse', [{ type: 'join', player, at: first }]);
    expect(firstRes.statusCode).toBe(200);
    const secondRes = await post(instance, srv.id, srv.secret, 'pulse', [
      { type: 'join', player: otherPlayer, at: last },
      { type: 'join', player, at: last },
    ]);
    expect(secondRes.statusCode).toBe(200);

    const players = await db.select().from(schema.pulsePlayers);
    expect(players).toHaveLength(2);

    const row = players.find((candidate: any) => candidate.player_hash === player);
    expect(row).toBeTruthy();
    expect(row.server_id).toBe(srv.id);
    expect(row.first_seen_at.getTime()).toBe(first * 1000);
    expect(row.last_seen_at.getTime()).toBe(last * 1000);
  });
});

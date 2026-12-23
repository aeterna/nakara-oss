import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import * as schema from '@nakara-tickets/db';
import { signBridge, sealBytes } from '@nakara-tickets/core';
import { openTestDb } from '@nakara-tickets/db/test-support';
import { buildApp } from '../src/app.js';
import { installBridgeAuth } from '../src/bridge/auth.js';
import { registerBridgeEventKind } from '../src/routes/bridge-events.js';
import type { TicketsConfig } from '../src/config.js';
const key = Buffer.alloc(32, 5);
const guild = '123456789012345678';
describe('bridge events API', () => {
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
      .values({ guild_id: guild, name: 'Events', secret_enc: sealBytes(key, secret), confirmed: true })
      .returning();
    return { id: row.id as string, secret };
  }
  function signed(id: string, secret: Buffer, kind: string, events: any[], nonce = 'nonce-events-' + String(++seq).padStart(16, '0')) {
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
  it('rejects a bad signature and a replayed nonce with 401', async () => {
    const instance = app();
    registerBridgeEventKind('test.auth', async () => {});
    const srv = await server(1);
    const first = signed(srv.id, srv.secret, 'test.auth', [], 'nonce-events-replay-0001');
    expect((await instance.inject({ method: 'POST', url: '/bridge/v1/events', ...first })).statusCode).toBe(200);
    expect((await instance.inject({ method: 'POST', url: '/bridge/v1/events', ...first })).statusCode).toBe(401);
    const bad = signed(srv.id, srv.secret, 'test.auth', [], 'nonce-events-replay-0002');
    bad.headers['x-tickets-signature'] = '0'.repeat(64);
    const badRes = await instance.inject({ method: 'POST', url: '/bridge/v1/events', ...bad });
    expect(badRes.statusCode).toBe(401);
    expect(badRes.json().code).toBe('unauthorized');
  });
  it('rejects more than 200 events and bodies over 64 KB', async () => {
    const instance = app();
    registerBridgeEventKind('test.cap', async () => {});
    const srv = await server(2);
    const many = await post(instance, srv.id, srv.secret, 'test.cap', Array.from({ length: 201 }, (_, i) => ({ type: 'join', at: i })));
    expect(many.statusCode).toBe(400);
    expect(many.json()).toEqual({ error: 'too_many_events' });
    const big = await post(instance, srv.id, srv.secret, 'test.cap', [{ type: 'join', at: 1, data: 'a'.repeat(70 * 1024) }]);
    expect(big.statusCode).toBe(400);
    expect(big.json()).toEqual({ error: 'body_too_large' });
  });
  it('returns unknown_kind and dispatches a registered kind with the server id and events', async () => {
    const instance = app();
    const calls: any[] = [];
    registerBridgeEventKind('test.dispatch', async (id, events) => {
      calls.push([id, events]);
    });
    const srv = await server(3);
    const unknown = await post(instance, srv.id, srv.secret, 'not.registered', []);
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toEqual({ error: 'unknown_kind' });
    const events = [{ type: 'join', at: 1 }, { type: 'leave', at: 2 }];
    const res = await post(instance, srv.id, srv.secret, 'test.dispatch', events);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(calls).toEqual([[srv.id, events]]);
  });
  it('rate limits per game server', async () => {
    const instance = app();
    registerBridgeEventKind('test.rate', async () => {});
    const srv = await server(4);
    let last: any;
    for (let i = 0; i < 61; i++) {
      last = await post(instance, srv.id, srv.secret, 'test.rate', []);
    }
    expect(last.statusCode).toBe(429);
    expect(last.json()).toEqual({ error: 'rate_limited' });
    const other = await server(5);
    expect((await post(instance, other.id, other.secret, 'test.rate', [])).statusCode).toBe(200);
  });
});

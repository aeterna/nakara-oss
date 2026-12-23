const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const https = require('https');
const signer = require('../server/js/signer.js');

const BASE = 'https://tickets.example.com';
const SECRET = 'dGVzdC1zZWNyZXQtMzItYnl0ZXMtc3RyaW5nLWJhc2U2NA';
const kvp = new Map();
const saved = { request: https.request };
for (const name of ['GetConvar', 'GetInvokingResource', 'GetResourceKvpString', 'SetResourceKvp', 'DeleteResourceKvp']) {
  saved[name] = globalThis[name];
}
// Replaces https.request: records the call and answers 200 { ok: true }.
function stubRequest() {
  const calls = [];
  https.request = (url, options, onResponse) => {
    const call = { url, method: options.method, headers: options.headers, body: null };
    calls.push(call);
    const req = new EventEmitter();
    req.end = (data) => {
      call.body = data === undefined ? null : data.toString('utf8');
      setImmediate(() => {
        const res = new EventEmitter();
        res.statusCode = 200;
        onResponse(res);
        res.emit('data', Buffer.from('{"ok":true}'));
        res.emit('end');
      });
    };
    return req;
  };
  return calls;
}

// events.js reads nakara_tickets_api once at load, so each case loads it fresh.
function load(resource) {
  globalThis.GetConvar = (name, def) => (name === 'nakara_tickets_api' ? BASE : def);
  globalThis.GetResourceKvpString = (key) => kvp.get(key) ?? null;
  globalThis.SetResourceKvp = (key, value) => kvp.set(key, String(value));
  globalThis.DeleteResourceKvp = (key) => kvp.delete(key);
  globalThis.GetInvokingResource = () => resource;
  delete require.cache[require.resolve('../server/js/events.js')];
  return require('../server/js/events.js');
}

describe('nakara_tickets sendEvents', () => {
  beforeEach(() => {
    kvp.clear();
    kvp.set('nakara_tickets_server_id', 'srv-1');
    kvp.set('nakara_tickets_secret', SECRET);
  });

  afterEach(() => {
    https.request = saved.request;
    for (const name of Object.keys(saved)) {
      if (name === 'request') continue;
      if (saved[name] === undefined) delete globalThis[name];
      else globalThis[name] = saved[name];
    }
    delete require.cache[require.resolve('../server/js/events.js')];
  });

  it('refuses a resource that is not in eventsAllowlist', async () => {
    const calls = stubRequest();
    assert.deepEqual(await load('other_resource').sendEvents('pulse', []), { ok: false, error: 'not_allowed' });
    assert.equal(calls.length, 0, 'no request may be made for a refused resource');
    assert.equal((await load('aeterna_pulse').sendEvents('pulse', [])).ok, true);
    assert.equal(calls.length, 1);
  });

  it('rejects more than 200 events locally', async () => {
    const calls = stubRequest();
    const events = load('aeterna_pulse');
    const many = Array.from({ length: 201 }, (_, i) => ({ type: 'join', at: i }));
    assert.deepEqual(await events.sendEvents('pulse', many), { ok: false, error: 'too_many_events' });
    assert.equal(calls.length, 0, 'no request may be made above the cap');
    assert.equal((await events.sendEvents('pulse', many.slice(0, 200))).ok, true);
    assert.equal(calls.length, 1);
  });

  it('signs and posts the batch to /bridge/v1/events', async () => {
    const calls = stubRequest();
    const batch = [{ type: 'link_code', code: 'ABC123', player: 'a'.repeat(64), name: 'Player', at: 1700000000 }];
    assert.equal((await load('aeterna_gate').sendEvents('gate', batch)).ok, true);
    assert.equal(calls.length, 1);

    const call = calls[0];
    const body = JSON.stringify({ kind: 'gate', events: batch });
    assert.deepEqual(
      [call.url, call.method, call.body, call.headers['Content-Length'], call.headers['X-Tickets-Server'], call.headers['X-Tickets-Protocol']],
      [BASE + '/bridge/v1/events', 'POST', body, Buffer.byteLength(body), 'srv-1', '1']
    );
    const expected = signer.signBridge(SECRET, {
      timestamp: Number(call.headers['X-Tickets-Timestamp']),
      nonce: call.headers['X-Tickets-Nonce'],
      method: 'POST',
      pathWithQuery: '/bridge/v1/events',
      body,
    });
    assert.equal(call.headers['X-Tickets-Signature'], expected);
  });
});

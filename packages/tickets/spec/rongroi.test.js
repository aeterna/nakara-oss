const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const https = require('https');

const BASE = 'https://tickets.example.com';
const SECRET = 'dGVzdC1zZWNyZXQtMzItYnl0ZXMtc3RyaW5nLWJhc2U2NA';
const CASE_ID = '0123456789abcdef0123456789abcdef';
const kvp = new Map();
const handlers = new Map();
const warnings = [];
const saved = { request: https.request, now: Date.now, warn: console.warn };
const globalNames = [
  'GetConvar',
  'GetResourceKvpString',
  'SetResourceKvp',
  'DeleteResourceKvp',
  'GetResourceState',
  'LoadResourceFile',
  'GetCurrentResourceName',
  'on',
];
for (const name of globalNames) saved[name] = globalThis[name];

let calls = [];
let currentConfig = null;
let currentState = 'started';
let currentRetention = '30';

function stubRequest() {
  const captured = [];
  https.request = (url, options, onResponse) => {
    const call = { url, method: options.method, headers: options.headers, body: null };
    captured.push(call);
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
  return captured;
}

function stubResponse(statusCode, body) {
  const captured = [];
  https.request = (url, options, onResponse) => {
    const call = { url, method: options.method, headers: options.headers, body: null };
    captured.push(call);
    const req = new EventEmitter();
    req.end = (data) => {
      call.body = data === undefined ? null : data.toString('utf8');
      setImmediate(() => {
        const res = new EventEmitter();
        res.statusCode = statusCode;
        onResponse(res);
        res.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)));
        res.emit('end');
      });
    };
    return req;
  };
  return captured;
}

function stubNetworkError(message) {
  const captured = [];
  https.request = (url, options) => {
    const call = { url, method: options.method, headers: options.headers, body: null };
    captured.push(call);
    const req = new EventEmitter();
    req.end = (data) => {
      call.body = data === undefined ? null : data.toString('utf8');
      setImmediate(() => req.emit('error', new Error(message)));
    };
    return req;
  };
  return captured;
}

function load(config, state = 'started', retention = '30') {
  currentConfig = config;
  currentState = state;
  currentRetention = retention;

  globalThis.GetConvar = (name, def) => {
    if (name === 'nakara_tickets_api') return BASE;
    if (name === 'nakara_tickets_rongroi_retention_days') return currentRetention;
    return def;
  };
  globalThis.GetResourceKvpString = (key) => kvp.get(key) ?? null;
  globalThis.SetResourceKvp = (key, value) => kvp.set(key, String(value));
  globalThis.DeleteResourceKvp = (key) => kvp.delete(key);
  globalThis.GetResourceState = (name) => (name === 'nakara_rongroi' ? currentState : 'missing');
  globalThis.LoadResourceFile = () => JSON.stringify(currentConfig);
  globalThis.GetCurrentResourceName = () => 'nakara_tickets';
  globalThis.on = (name, fn) => handlers.set(name, fn);

  delete require.cache[require.resolve('../server/js/events.js')];
  delete require.cache[require.resolve('../server/js/rongroi.js')];
  require('../server/js/rongroi.js');
}

function handler(name) {
  const fn = handlers.get(name);
  assert.equal(typeof fn, 'function', `${name} handler is registered`);
  return fn;
}

function bodyOf(call) {
  return JSON.parse(call.body);
}

describe('nakara_tickets Rongroi forwarding', () => {
  beforeEach(() => {
    kvp.clear();
    kvp.set('nakara_tickets_server_id', 'srv-1');
    kvp.set('nakara_tickets_secret', SECRET);
    handlers.clear();
    warnings.length = 0;
    calls = stubRequest();
    console.warn = (...args) => warnings.push(args.join(' '));
    Date.now = () => 1700000000123;
  });

  afterEach(() => {
    https.request = saved.request;
    Date.now = saved.now;
    console.warn = saved.warn;
    for (const name of globalNames) {
      if (saved[name] === undefined) delete globalThis[name];
      else globalThis[name] = saved[name];
    }
    delete require.cache[require.resolve('../server/js/events.js')];
    delete require.cache[require.resolve('../server/js/rongroi.js')];
  });

  it('sends nothing when rongroi.forward is false', async () => {
    load({ rongroi: { forward: false, sendReason: false } });
    await handler('nakara_rongroi:caseOpened')(CASE_ID, { openedBy: 'staff:1', expiresAt: 1 });
    await handler('nakara_rongroi:caseSubmitted')(CASE_ID, {
      found: 1,
      notFound: 0,
      unmeasured: 0,
      declined: false,
      submittedAt: 1,
    });
    assert.equal(calls.length, 0);
  });

  it('sends nothing when nakara_rongroi is not started', async () => {
    load({ rongroi: { forward: true, sendReason: false } }, 'stopped');
    await handler('nakara_rongroi:caseOpened')(CASE_ID, { openedBy: 'staff:1', expiresAt: 1 });
    assert.equal(calls.length, 0);
  });

  it('forwards opened with exactly the ADR fields and no reason by default', async () => {
    load({ rongroi: { forward: true, sendReason: false } });
    await handler('nakara_rongroi:caseOpened')(CASE_ID, {
      src: 42,
      openedBy: 'staff:7',
      reason: 'private text that must not leave the server',
      expiresAt: 1700000060000,
      extra: 'not copied',
    });

    assert.equal(calls.length, 1);
    const body = bodyOf(calls[0]);
    assert.equal(body.kind, 'rongroi');
    assert.deepEqual(body.events, [{
      type: 'opened',
      caseId: CASE_ID,
      openedBy: 'staff:7',
      at: 1700000000123,
      expiresAt: 1700000060000,
      retentionDays: 30,
    }]);
    assert.equal(Object.hasOwn(body.events[0], 'src'), false);
    assert.equal(Object.hasOwn(body.events[0], 'reason'), false);
  });

  it('forwards submitted with exactly the ADR fields', async () => {
    load({ rongroi: { forward: true, sendReason: false } });
    await handler('nakara_rongroi:caseSubmitted')(CASE_ID, {
      found: 1,
      notFound: 2,
      unmeasured: 3,
      declined: false,
      submittedAt: 1700000000999,
      src: 42,
      record: { rule: 'not copied' },
    });

    assert.equal(calls.length, 1);
    const body = bodyOf(calls[0]);
    assert.equal(body.kind, 'rongroi');
    assert.deepEqual(body.events, [{
      type: 'submitted',
      caseId: CASE_ID,
      at: 1700000000999,
      found: 1,
      notFound: 2,
      unmeasured: 3,
      declined: false,
      retentionDays: 30,
    }]);
  });

  it('forwards boolean declined unchanged', async () => {
    load({ rongroi: { forward: true, sendReason: false } });
    for (const declined of [true, false]) {
      await handler('nakara_rongroi:caseSubmitted')(CASE_ID, {
        found: 0,
        notFound: 0,
        unmeasured: 0,
        declined,
        submittedAt: 1,
      });
    }
    assert.equal(calls.length, 2);
    assert.equal(bodyOf(calls[0]).events[0].declined, true);
    assert.equal(bodyOf(calls[1]).events[0].declined, false);
  });

  it('drops submitted events when declined is not a boolean', async () => {
    load({ rongroi: { forward: true, sendReason: false } });
    for (const declined of [1, 0, 'no', 'true', null]) {
      await handler('nakara_rongroi:caseSubmitted')(CASE_ID, {
        found: 0,
        notFound: 0,
        unmeasured: 0,
        declined,
        submittedAt: 1,
      });
    }
    assert.equal(calls.length, 0);
    assert.equal(warnings.length, 5);
  });

  it('warns once when the bridge rejects a forwarded event with a field', async () => {
    load({ rongroi: { forward: true, sendReason: false } });
    calls = stubResponse(400, { ok: false, error: 'invalid_event', field: 'declined' });
    await handler('nakara_rongroi:caseSubmitted')(CASE_ID, {
      found: 0,
      notFound: 0,
      unmeasured: 0,
      declined: false,
      submittedAt: 1,
    });

    assert.equal(calls.length, 1);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /rongroi forward failed: invalid_event/);
  });

  it('warns once when forwarding fails with a network error', async () => {
    load({ rongroi: { forward: true, sendReason: false } });
    calls = stubNetworkError('connection refused');
    await handler('nakara_rongroi:caseSubmitted')(CASE_ID, {
      found: 0,
      notFound: 0,
      unmeasured: 0,
      declined: false,
      submittedAt: 1,
    });

    assert.equal(calls.length, 1);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /rongroi forward failed: network_error/);
  });

  it('does not warn when forwarding succeeds', async () => {
    load({ rongroi: { forward: true, sendReason: false } });
    await handler('nakara_rongroi:caseSubmitted')(CASE_ID, {
      found: 0,
      notFound: 0,
      unmeasured: 0,
      declined: false,
      submittedAt: 1,
    });

    assert.equal(calls.length, 1);
    assert.equal(warnings.length, 0);
  });

  it('adds reason only when rongroi.sendReason is true', async () => {
    load({ rongroi: { forward: true, sendReason: true } });
    await handler('nakara_rongroi:caseOpened')(CASE_ID, {
      openedBy: 'resource:anticheat',
      reason: 'flagged by the runtime check',
      expiresAt: 1700000060000,
    });

    assert.equal(calls.length, 1);
    assert.equal(bodyOf(calls[0]).events[0].reason, 'flagged by the runtime check');
  });

  it('forwards opened without reason and warns once per invalid reason', async () => {
    load({ rongroi: { forward: true, sendReason: true } });
    const invalid = [42, [], true, 'x'.repeat(201)];
    for (const reason of invalid) {
      await handler('nakara_rongroi:caseOpened')(CASE_ID, {
        openedBy: 'staff:7',
        reason,
        expiresAt: 1700000060000,
      });
    }

    assert.equal(calls.length, invalid.length);
    for (const call of calls) {
      const event = bodyOf(call).events[0];
      assert.equal(event.type, 'opened');
      assert.equal(Object.hasOwn(event, 'reason'), false);
    }
    assert.equal(warnings.length, invalid.length);
  });

  it('drops opened events with an invalid caseId', async () => {
    load({ rongroi: { forward: true, sendReason: false } });
    for (const caseId of ['A'.repeat(32), 'a'.repeat(31), 'g'.repeat(32), 42, null]) {
      await handler('nakara_rongroi:caseOpened')(caseId, { openedBy: 'staff:1', expiresAt: 1 });
    }
    assert.equal(calls.length, 0);
    assert.equal(warnings.length, 5);
  });

  it('drops opened events with an invalid openedBy', async () => {
    load({ rongroi: { forward: true, sendReason: false } });
    const invalid = ['player:1', 'staff:-1', 'staff:', 'resource:', `resource:${'a'.repeat(65)}`, 'staff:1;'];
    for (const openedBy of invalid) {
      await handler('nakara_rongroi:caseOpened')(CASE_ID, { openedBy, expiresAt: 1 });
    }
    assert.equal(calls.length, 0);
    assert.equal(warnings.length, invalid.length);
  });

  it('drops opened events whose expiresAt is beyond the supported date range', async () => {
    load({ rongroi: { forward: true, sendReason: false } });
    await handler('nakara_rongroi:caseOpened')(CASE_ID, { openedBy: 'staff:1', expiresAt: 253402300800000 });
    assert.equal(calls.length, 0);
    assert.equal(warnings.length, 1);

    await handler('nakara_rongroi:caseOpened')(CASE_ID, { openedBy: 'staff:1', expiresAt: 253402300799999 });
    assert.equal(calls.length, 1);
  });

  it('drops submitted events with invalid counts', async () => {
    load({ rongroi: { forward: true, sendReason: false } });
    const invalid = [
      { found: -1, notFound: 0, unmeasured: 0, declined: false },
      { found: 0, notFound: 1.5, unmeasured: 0, declined: false },
      { found: 0, notFound: 0, unmeasured: '3', declined: false },
      { found: 0, notFound: 0, unmeasured: 0, declined: 'no' },
    ];
    for (const counts of invalid) {
      await handler('nakara_rongroi:caseSubmitted')(CASE_ID, { ...counts, submittedAt: 1 });
    }
    assert.equal(calls.length, 0);
    assert.equal(warnings.length, invalid.length);
  });

  it('reads retentionDays from the convar and falls back to 30 when out of range', async () => {
    load({ rongroi: { forward: true, sendReason: false } }, 'started', '7');
    await handler('nakara_rongroi:caseSubmitted')(CASE_ID, {
      found: 0,
      notFound: 0,
      unmeasured: 0,
      declined: false,
      submittedAt: 1,
    });
    assert.equal(bodyOf(calls[0]).events[0].retentionDays, 7);

    calls.length = 0;
    load({ rongroi: { forward: true, sendReason: false } }, 'started', '366');
    await handler('nakara_rongroi:caseSubmitted')(CASE_ID, {
      found: 0,
      notFound: 0,
      unmeasured: 0,
      declined: false,
      submittedAt: 1,
    });
    assert.equal(bodyOf(calls[0]).events[0].retentionDays, 30);
  });
});

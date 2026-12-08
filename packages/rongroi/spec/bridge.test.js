'use strict';
// requestCheck opens one case, records the caller and reason, and emits the caseOpened event.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPanel } = require('../server/js/panel.js');
const { createSettings, STANDARD_COLLECTORS } = require('../server/js/settings.js');
const { createStorage } = require('../server/js/storage.js');
const { TicketStore } = require('../server/js/tickets.js');
const kit = require('../test-vectors/envelope-v1.json').kit;
const STAFF = 1;
const PLAYER = 42;
function memoryBackend() {
    const store = new Map();
    const copy = (value) => JSON.parse(JSON.stringify(value));
    return {
        read: (name) => (store.has(name) ? copy(store.get(name)) : null),
        write: (name, value) => store.set(name, copy(value)),
        writeOnce: (name, value) => { if (!store.has(name)) store.set(name, copy(value)); },
        remove: (name) => store.delete(name),
    };
}
function counted(seed) {
    return (n) => Buffer.from(Array.from({ length: n }, () => (seed.value = (seed.value + 1) & 0xff)));
}
function makeHarness({ publicOrigin = 'http://192.0.2.10:30120', serverName = 'Example City', emitThrows = false, failCode = false } = {}) {
    let ms = 1000000;
    const store = new TicketStore({ now: () => ms, randomBytes: counted({ value: 0 }) });
    const kvp = new Map();
    const settings = createSettings({ get: (key) => kvp.get(key), set: (key, value) => kvp.set(key, value) });
    if (publicOrigin !== null) settings.set('publicOrigin', publicOrigin);
    if (serverName !== null) settings.set('serverName', serverName);
    const storage = createStorage(memoryBackend());
    storage.load();
    const players = new Map([[PLAYER, { identifier: 'license:player', endpoint: '203.0.113.55' }]]);
    const sent = [];
    const events = [];
    const panel = createPanel({
        settings, storage, store, kit: { ...kit }, now: () => ms,
        isStaff: (src) => src === STAFF,
        getPlayer: (src) => players.get(Number(src)) || null,
        send: (src, event, payload) => sent.push({ src, event, payload }),
        randomBytes: counted({ value: 100 }),
        rotateKitKey: () => kit,
        emit: (name, ...args) => {
            if (emitThrows) throw new Error('listener failed');
            events.push({ name, args });
        },
        ...(failCode ? { makeCode: () => { throw new Error('no code'); } } : {}),
    });
    return { panel, store, settings, storage, sent, events, advance: (delta) => { ms += delta; } };
}
const bridge = (h, reason) => h.panel.requestCheck({ target: PLAYER, reason, openedBy: 'anticheat' });
test('requestCheck opens a case for the caller and emits caseOpened', () => {
    const h = makeHarness();
    const result = bridge(h, '  anticheat flag  ');
    assert.equal(result.ok, true);
    assert.match(result.caseId, /^[0-9a-f]{32}$/);
    const data = h.storage.getCase(result.caseId);
    assert.equal(data.openedBy, 'resource:anticheat');
    assert.equal(data.reason, 'anticheat flag');
    assert.equal(h.sent.length, 1);
    assert.equal(h.sent[0].src, PLAYER);
    assert.equal(h.sent[0].event, 'nakara_rongroi:showCode');
    assert.match(h.sent[0].payload.code, /^rr1\./);
    assert.equal(h.sent[0].payload.expiresAt, result.expiresAt);
    assert.deepEqual(h.events, [{
        name: 'nakara_rongroi:caseOpened',
        args: [result.caseId, {
            src: PLAYER, openedBy: 'resource:anticheat', reason: 'anticheat flag', expiresAt: result.expiresAt,
        }],
    }]);
});
test('the staff path emits caseOpened with no reason', () => {
    const h = makeHarness();
    assert.equal(h.panel.panelOpenCase(STAFF, PLAYER), true);
    const entry = h.storage.entries()[0];
    const data = h.storage.getCase(entry.caseId);
    assert.equal(data.openedBy, `staff:${STAFF}`);
    assert.equal(Object.prototype.hasOwnProperty.call(data, 'reason'), false);
    assert.deepEqual(h.events, [{
        name: 'nakara_rongroi:caseOpened',
        args: [entry.caseId, {
            src: PLAYER, openedBy: `staff:${STAFF}`, reason: null, expiresAt: data.expiresAt,
        }],
    }]);
});
test('requestCheck refuses an existing live case instead of replacing it', () => {
    const h = makeHarness();
    const first = bridge(h, 'one');
    h.sent.length = 0;
    h.events.length = 0;
    assert.deepEqual(bridge(h, 'two'), { ok: false, code: 'case-open' });
    assert.deepEqual(h.storage.entries().map((entry) => entry.caseId), [first.caseId]);
    assert.equal(h.store.stateOf(h.storage.entries()[0].ticket), 'issued');
    assert.deepEqual(h.sent, []);
    assert.deepEqual(h.events, []);
});
test('requestCheck returns the documented failure codes', () => {
    const bad = [undefined, null, 42, '', '   ', 'x'.repeat(201), 'line\nbreak', 'nul\u0000'];
    for (const reason of bad) {
        const h = makeHarness();
        assert.deepEqual(bridge(h, reason), { ok: false, code: 'bad-reason' });
        assert.equal(h.storage.entries().length, 0);
        assert.deepEqual(h.sent, []);
        assert.deepEqual(h.events, []);
    }
    assert.deepEqual(makeHarness().panel.requestCheck({ target: 999, reason: 'r', openedBy: 'a' }),
        { ok: false, code: 'no-player' });
    for (const options of [{ publicOrigin: null }, { serverName: null }]) {
        assert.deepEqual(makeHarness(options).panel.requestCheck({ target: PLAYER, reason: 'r', openedBy: 'a' }),
            { ok: false, code: 'not-configured' });
    }
    const badPolicy = makeHarness();
    assert.deepEqual(badPolicy.panel.requestCheck({
        target: PLAYER, reason: 'r', openedBy: 'a', policy: { profile: 'nope' },
    }), { ok: false, code: 'bad-policy' });
    assert.deepEqual(badPolicy.panel.requestCheck({
        target: PLAYER, reason: 'r', openedBy: 'a', policy: 'posture',
    }), { ok: false, code: 'bad-policy' });
});
test('a supplied policy cannot change the server name', () => {
    for (const policy of [
        { profile: 'standard', server_name: 'Other' },
        { profile: 'standard', serverName: 'Other' },
    ]) {
        const h = makeHarness();
        const result = h.panel.requestCheck({ target: PLAYER, reason: 'r', openedBy: 'a', policy });
        assert.equal(result.ok, true);
        assert.equal(h.storage.getCase(result.caseId).policy.server_name, 'Example City');
    }
    const wrapped = makeHarness();
    assert.deepEqual(wrapped.panel.requestCheck({
        target: PLAYER, reason: 'r', openedBy: 'a',
        policy: { policy: { profile: 'standard' }, serverName: 'Other' },
    }), { ok: false, code: 'bad-policy' });
    assert.equal(wrapped.storage.entries().length, 0);
});
test('a bad reason or policy is refused before the live case is looked up', () => {
    const h = makeHarness();
    const first = bridge(h, 'one');
    assert.deepEqual(bridge(h, '   '), { ok: false, code: 'bad-reason' });
    assert.deepEqual(h.panel.requestCheck({
        target: PLAYER, reason: 'r', openedBy: 'anticheat', policy: { profile: 'nope' },
    }), { ok: false, code: 'bad-policy' });
    assert.deepEqual(h.storage.entries().map((entry) => entry.caseId), [first.caseId]);
    assert.equal(h.store.stateOf(h.storage.getCase(first.caseId).ticket), 'issued');
});
test('a supplied policy changes only this case and leaves the saved policy alone', () => {
    const h = makeHarness();
    const before = h.settings.get().policy;
    const result = h.panel.requestCheck({
        target: PLAYER, reason: 'r', openedBy: 'a', policy: { profile: 'standard' },
    });
    const policy = h.storage.getCase(result.caseId).policy;
    assert.equal(policy.profile, 'standard');
    assert.deepEqual(policy.required_collectors, STANDARD_COLLECTORS);
    assert.equal(policy.require_elevation, false);
    assert.equal(policy.server_name, 'Example City');
    assert.deepEqual(h.settings.get().policy, before);
    const saved = makeHarness();
    const fromSaved = saved.panel.requestCheck({ target: PLAYER, reason: 'r', openedBy: 'a', policy: null });
    assert.equal(saved.storage.getCase(fromSaved.caseId).policy.profile, 'posture');
});
test('requestCheck allows 5 calls per calling resource per window, checked first', () => {
    const h = makeHarness();
    for (let i = 0; i < 5; i += 1) assert.deepEqual(bridge(h, ''), { ok: false, code: 'bad-reason' });
    assert.deepEqual(bridge(h, 'ok'), { ok: false, code: 'rate-limited' });
    assert.deepEqual(h.panel.requestCheck({ target: PLAYER, reason: '', openedBy: 'other' }),
        { ok: false, code: 'bad-reason' });
    h.advance(10000);
    assert.deepEqual(bridge(h, ''), { ok: false, code: 'bad-reason' });
});
test('a throwing listener or a code that cannot be made does not break opening', () => {
    const listener = makeHarness({ emitThrows: true });
    assert.equal(bridge(listener, 'r').ok, true);
    assert.equal(listener.storage.entries().length, 1);
    const noCode = makeHarness({ failCode: true });
    assert.equal(bridge(noCode, 'r').ok, true);
    assert.deepEqual(noCode.sent, []);
    assert.equal(noCode.storage.entries().length, 1);
});

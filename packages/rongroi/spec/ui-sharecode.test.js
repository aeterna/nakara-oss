// nakara_rongroi — Rongroi Server Kit
// SPDX-License-Identifier: MIT
'use strict';

// Policy share codes: the compact rrp1 format, collector sorting, UTF-8 round trips and every
// rejection decode can return. Nothing here touches a server or the network.
const test = require('node:test');
const assert = require('node:assert/strict');
const sharecode = require('../web/ui/sharecode.js');

function codeFor(value) {
    return 'rrp1.' + Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}
function rawFor(text) {
    return 'rrp1.' + Buffer.from(text, 'utf8').toString('base64url');
}

test('a policy round trips through a share code', () => {
    const code = sharecode.encode({
        profile: 'custom',
        required_collectors: ['os_image', 'net_config'],
        require_elevation: true,
        serverName: 'Example City',
    });
    assert.equal(code.slice(0, 5), 'rrp1.');
    assert.equal(/=/.test(code), false);
    assert.deepEqual(sharecode.decode('  ' + code + '\n'), {
        ok: true,
        policy: {
            profile: 'custom',
            required_collectors: ['net_config', 'os_image'],
            require_elevation: true,
        },
    });
});

test('a non-ASCII profile survives the UTF-8 round trip', () => {
    const code = sharecode.encode({
        profile: 'กำหนดเอง',
        required_collectors: [],
        require_elevation: false,
    });
    assert.equal(sharecode.decode(code).policy.profile, 'กำหนดเอง');
});

test('collector order and duplicates do not change the code', () => {
    const first = sharecode.encode({
        profile: 'custom',
        required_collectors: ['posture', 'net_config', 'posture'],
        require_elevation: false,
    });
    const second = sharecode.encode({
        profile: 'custom',
        required_collectors: ['net_config', 'posture'],
        require_elevation: false,
    });
    assert.equal(first, second);
    assert.deepEqual(sharecode.decode(first).policy.required_collectors, ['net_config', 'posture']);
});

test('the code carries only the policy keys, never a server name', () => {
    const code = sharecode.encode({
        profile: 'standard',
        required_collectors: ['posture'],
        require_elevation: false,
        serverName: 'Example City',
        server_name: 'Example City',
    });
    const raw = Buffer.from(code.slice(5), 'base64url').toString('utf8');
    assert.equal(raw, '{"p":"standard","c":["posture"],"e":false}');
    assert.equal(code.includes('Example'), false);
    assert.deepEqual(Object.keys(JSON.parse(raw)), ['p', 'c', 'e']);
});

test('decode rejects a missing prefix, an over-long code and bad base64url', () => {
    for (const value of [undefined, null, 42, {}, '']) {
        assert.deepEqual(sharecode.decode(value), { ok: false, error: 'prefix' });
    }
    assert.deepEqual(sharecode.decode('nope'), { ok: false, error: 'prefix' });
    assert.deepEqual(sharecode.decode('rrp1.' + 'a'.repeat(2044)), { ok: false, error: 'length' });
    assert.deepEqual(sharecode.decode('rrp1.!!!!'), { ok: false, error: 'encoding' });
    assert.deepEqual(sharecode.decode('rrp1.'), { ok: false, error: 'encoding' });
    assert.deepEqual(sharecode.decode(rawFor('not json')), { ok: false, error: 'encoding' });
});

test('decode rejects a valid JSON value that is not the policy object', () => {
    for (const value of [
        null,
        [],
        { p: 'posture', c: [], e: false, serverName: 'Example City' },
        { p: 'posture', c: [] },
    ]) {
        assert.deepEqual(sharecode.decode(codeFor(value)), { ok: false, error: 'shape' });
    }
});

test('decode checks every field of the policy object', () => {
    const good = { p: 'posture', c: ['posture'], e: false };
    const bad = [
        { p: '', c: [], e: false },
        { p: 'x'.repeat(65), c: [], e: false },
        { p: 42, c: [], e: false },
        { p: 'posture', c: 'posture', e: false },
        { p: 'posture', c: Array.from({ length: 65 }, (_, i) => 'c' + i), e: false },
        { p: 'posture', c: ['posture', 'posture'], e: false },
        { p: 'posture', c: [''], e: false },
        { p: 'posture', c: ['x'.repeat(65)], e: false },
        { p: 'posture', c: [42], e: false },
        { p: 'posture', c: [], e: 1 },
    ];
    assert.deepEqual(sharecode.decode(codeFor(good)), {
        ok: true,
        policy: { profile: 'posture', required_collectors: ['posture'], require_elevation: false },
    });
    for (const value of bad) {
        assert.deepEqual(sharecode.decode(codeFor(value)), { ok: false, error: 'shape' }, JSON.stringify(value));
    }
});

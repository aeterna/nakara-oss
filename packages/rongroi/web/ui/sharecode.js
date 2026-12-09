// nakara_rongroi — Rongroi Server Kit
// SPDX-License-Identifier: MIT
(function (root, factory) {
    'use strict';
    if (typeof module === 'object' && module.exports) module.exports = factory(root);
    else (root.Rongroi = root.Rongroi || {}).sharecode = factory(root);
}(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';
    var PREFIX = 'rrp1.';
    var MAX_CODE = 2048;
    var MAX_FIELD = 64;
    var MAX_COLLECTORS = 64;
    var hasText = typeof TextEncoder === 'function' && typeof TextDecoder === 'function';
    var hasBase64 = typeof btoa === 'function' && typeof atob === 'function';

    function isObject(value) {
        return value !== null && typeof value === 'object' && !Array.isArray(value);
    }
    function uniqueStrings(values) {
        var seen = Object.create(null), out = [];
        values.forEach(function (value) {
            if (typeof value !== 'string' || value.length === 0 || seen[value]) return;
            seen[value] = true;
            out.push(value);
        });
        return out;
    }
    function toBinary(bytes) {
        var text = '';
        for (var i = 0; i < bytes.length; i += 1) text += String.fromCharCode(bytes[i]);
        return text;
    }
    function toBytes(binary) {
        var bytes = new Uint8Array(binary.length);
        for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i) & 0xff;
        return bytes;
    }
    function utf8Bytes(text) {
        if (hasText) return new TextEncoder().encode(text);
        if (typeof Buffer !== 'undefined') return Buffer.from(text, 'utf8');
        throw new Error('No UTF-8 encoder');
    }
    function utf8Text(bytes) {
        if (hasText) return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('utf8');
        throw new Error('No UTF-8 decoder');
    }
    function base64Of(bytes) {
        var encoded;
        if (hasBase64) encoded = btoa(toBinary(bytes));
        else if (typeof Buffer !== 'undefined') encoded = Buffer.from(bytes).toString('base64');
        else throw new Error('No base64 encoder');
        return encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    function bytesOfBase64(text) {
        var padded = text.replace(/-/g, '+').replace(/_/g, '/');
        while (padded.length % 4 !== 0) padded += '=';
        var binary;
        if (hasBase64) binary = atob(padded);
        else if (typeof Buffer !== 'undefined') binary = Buffer.from(padded, 'base64').toString('binary');
        else throw new Error('No base64 decoder');
        return toBytes(binary);
    }
    function encode(policy) {
        var source = isObject(policy) ? policy : {};
        var profile = typeof source.profile === 'string' ? source.profile : '';
        var collectors = Array.isArray(source.required_collectors)
            ? uniqueStrings(source.required_collectors) : [];
        collectors.sort();
        var body = JSON.stringify({
            p: profile,
            c: collectors,
            e: source.require_elevation === true,
        });
        return PREFIX + base64Of(utf8Bytes(body));
    }
    function fail(error) {
        return { ok: false, error: error };
    }
    function policyOf(value) {
        if (!isObject(value)) return null;
        var keys = Object.keys(value).sort();
        if (keys.length !== 3 || keys[0] !== 'c' || keys[1] !== 'e' || keys[2] !== 'p') return null;
        var profile = value.p, collectors = value.c, elevation = value.e;
        if (typeof profile !== 'string' || profile.length === 0 || profile.length > MAX_FIELD) return null;
        if (typeof elevation !== 'boolean') return null;
        if (!Array.isArray(collectors) || collectors.length > MAX_COLLECTORS) return null;
        var seen = Object.create(null), list = [];
        for (var i = 0; i < collectors.length; i += 1) {
            var id = collectors[i];
            if (typeof id !== 'string' || id.length === 0 || id.length > MAX_FIELD) return null;
            if (seen[id]) return null;
            seen[id] = true;
            list.push(id);
        }
        return { profile: profile, required_collectors: list, require_elevation: elevation };
    }
    function decode(text) {
        var value = typeof text === 'string' ? text.trim() : '';
        if (value.indexOf(PREFIX) !== 0) return fail('prefix');
        if (value.length > MAX_CODE) return fail('length');
        var payload = value.slice(PREFIX.length);
        if (!/^[A-Za-z0-9_-]+$/.test(payload) || payload.length % 4 === 1) return fail('encoding');
        var body;
        try {
            body = utf8Text(bytesOfBase64(payload));
        } catch (error) {
            return fail('encoding');
        }
        var parsed;
        try {
            parsed = JSON.parse(body);
        } catch (error) {
            return fail('encoding');
        }
        var policy = policyOf(parsed);
        if (!policy) return fail('shape');
        return { ok: true, policy: policy };
    }
    return { encode: encode, decode: decode };
}));

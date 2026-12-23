// nakara_rongroi — Rongroi Server Kit
// SPDX-License-Identifier: MIT
'use strict';

// Settings and policy screen view models: field order, safe defaults, collector selection and the
// reason-code table. Every reason below is one server/js/settings.js or server/js/panel.js can return.
const test = require('node:test');
const assert = require('node:assert/strict');
const settings = require('../web/ui/settings.js');
const policy = require('../web/ui/policy.js');
const settingsStrings = require('../web/ui/strings/settings.js');
const policyStrings = require('../web/ui/strings/policy.js');
const sharecode = require('../web/ui/sharecode.js');

const SETTINGS_FIELDS = ['publicOrigin', 'retentionDays', 'backendOverride', 'uploadPageEnabled'];
const POLICY_FIELDS = ['profile', 'required_collectors', 'require_elevation', 'serverName', 'policy_hash'];
const REASONS = [
    // server/js/settings.js normalize() and canOpenCase().
    'invalid_policy', 'invalid_public_origin', 'invalid_retention_days', 'invalid_backend_override',
    'invalid_upload_page_enabled', 'invalid_server_name', 'invalid_ttl_ms', 'unknown_setting',
    'public_origin_missing', 'server_name_missing',
    // server/js/panel.js refuse() and the defaults it forwards.
    'invalid_case_id', 'case_not_found', 'invalid_target', 'player_not_found', 'settings_unavailable',
    'case_not_opened', 'invalid_settings', 'delete_failed', 'invalid_identifier', 'key_rotation_failed',
];

function field(model, name) {
    return model.fields.find((entry) => entry.name === name);
}

function registerNamed(form, node) {
    if (node.name && ['input', 'select', 'textarea'].includes(node.tagName)) {
        form.elements[node.name] = node;
    }
    for (const child of node.children) registerNamed(form, child);
}

function fakeNode(tag) {
    const node = {
        tagName: tag,
        className: '',
        textContent: '',
        children: [],
        attributes: {},
        elements: {},
        listeners: {},
        appendChild(child) {
            this.children.push(child);
            if (tag === 'form') registerNamed(this, child);
            return child;
        },
        setAttribute(name, value) { this.attributes[name] = String(value); },
        addEventListener(type, handler) {
            (this.listeners[type] = this.listeners[type] || []).push(handler);
        },
        querySelector(selector) { return this.querySelectorAll(selector)[0] || null; },
        querySelectorAll(selector) {
            const found = [];
            const visit = (node) => {
                if (matchesSelector(node, selector)) found.push(node);
                for (const child of node.children) visit(child);
            };
            for (const child of this.children) visit(child);
            return found;
        },
        removeChild(child) {
            const index = this.children.indexOf(child);
            if (index !== -1) this.children.splice(index, 1);
        },
    };
    if (tag === 'select') {
        Object.defineProperty(node, 'options', {
            get() { return this.children.filter((child) => child.tagName === 'option'); },
        });
        Object.defineProperty(node, 'value', {
            get() {
                const option = this.options.find((entry) => entry.selected === true);
                return option ? option.value : '';
            },
            set(value) {
                const option = this.options.find((entry) => entry.value === value);
                this.options.forEach((entry) => { entry.selected = entry === option; });
            },
        });
    }
    return node;
}

function matchesSelector(node, selector) {
    if (selector.charAt(0) === '.') {
        return typeof node.className === 'string' && node.className.split(/\s+/).includes(selector.slice(1));
    }
    const match = /^([a-z]+)(?:\[([a-z-]+)="([^"]*)"\])?$/.exec(selector);
    if (!match || node.tagName !== match[1]) return false;
    if (!match[2]) return true;
    const value = node[match[2]] !== undefined ? node[match[2]] : node.attributes[match[2]];
    return String(value) === match[3];
}

function walk(node, visit) {
    visit(node);
    for (const child of node.children) walk(child, visit);
}

function findClass(root, className) {
    const found = [];
    walk(root, (node) => {
        if (typeof node.className === 'string' && node.className.split(' ').includes(className)) found.push(node);
    });
    return found;
}

function renderPolicy(data, strings) {
    const previous = globalThis.document;
    globalThis.document = { createElement: fakeNode };
    try {
        const root = fakeNode('div');
        policy.render(root, data, strings);
        return root;
    } finally {
        if (previous === undefined) delete globalThis.document;
        else globalThis.document = previous;
    }
}

test('settings view model keeps the field order and falls back safely', () => {
    const model = settings.viewModel({
        publicOrigin: 'https://server.example:30120',
        retentionDays: 45,
        backendOverride: 'file',
        uploadPageEnabled: true,
        confirmRotation: true,
        reason: 'invalid_ttl_ms',
    });
    assert.deepEqual(model.fields.map((entry) => entry.name), SETTINGS_FIELDS);
    assert.equal(field(model, 'publicOrigin').value, 'https://server.example:30120');
    assert.equal(field(model, 'retentionDays').value, 45);
    assert.equal(field(model, 'backendOverride').value, 'file');
    assert.deepEqual(field(model, 'backendOverride').options, ['auto', 'kvp', 'file']);
    assert.equal(field(model, 'uploadPageEnabled').value, true);
    assert.equal(model.rotation.confirming, true);
    assert.equal(model.reason, 'invalid_ttl_ms');

    const empty = settings.viewModel({});
    assert.equal(field(empty, 'publicOrigin').value, '');
    assert.equal(field(empty, 'retentionDays').value, 30);
    assert.equal(field(empty, 'retentionDays').min, 1);
    assert.equal(field(empty, 'backendOverride').value, 'auto');
    assert.equal(field(empty, 'uploadPageEnabled').value, false);
    assert.equal(empty.rotation.confirming, false);

    const bad = settings.viewModel({ retentionDays: 'many', backendOverride: 'sqlite', uploadPageEnabled: 'yes' });
    assert.equal(field(bad, 'retentionDays').value, 30);
    assert.equal(field(bad, 'backendOverride').value, 'auto');
    assert.equal(field(bad, 'uploadPageEnabled').value, false);
    const wrapped = settings.viewModel({ settings: { retentionDays: 12, corrupt: ['serverName'] } });
    assert.equal(field(wrapped, 'retentionDays').value, 12);
    assert.deepEqual(wrapped.corrupt, ['serverName']);
});

test('policy view model keeps the field order, selection and grouped hash', () => {
    const model = policy.viewModel({
        policy: { profile: 'custom', required_collectors: ['posture', 'net_config'], require_elevation: true },
        serverName: 'Example City',
        policy_hash: '94b51d336f083fe5',
    });
    assert.deepEqual(model.fields.map((entry) => entry.name), POLICY_FIELDS);
    assert.equal(field(model, 'profile').value, 'custom');
    assert.deepEqual(field(model, 'profile').options, ['posture', 'standard', 'custom']);
    assert.deepEqual(field(model, 'required_collectors').value, ['posture', 'net_config']);
    assert.equal(field(model, 'require_elevation').value, true);
    assert.equal(field(model, 'serverName').value, 'Example City');
    assert.equal(field(model, 'policy_hash').value, '94b51d336f083fe5');
    assert.equal(model.groupedHash, '94b5\u20091d33\u20096f08\u20093fe5');
    assert.deepEqual(
        model.collectors.filter((entry) => entry.selected).map((entry) => entry.id).sort(),
        ['net_config', 'posture'],
    );
    assert.equal(model.collectors.every((entry) => entry.editable), true);

    const posture = policy.viewModel({ policy: { profile: 'posture' } });
    assert.deepEqual(field(posture, 'required_collectors').value, [
        'posture', 'os_image', 'install_marker', 'defender_exclusion', 'net_config', 'driver_service',
    ]);
    assert.equal(posture.collectors.every((entry) => entry.editable), false);
    const standard = policy.viewModel({ policy: { profile: 'standard' } });
    assert.equal(standard.collectors.filter((entry) => entry.selected).length, 20);

    for (const data of [undefined, {}, { policy: null }, { policy: 'posture' }]) {
        const fallback = policy.viewModel(data);
        assert.equal(field(fallback, 'profile').value, 'posture');
        assert.equal(field(fallback, 'policy_hash').value, '');
        assert.equal(fallback.groupedHash, '');
    }
    assert.equal(policy.viewModel({ policyHash: '0123456789abcdef' }).policyHash, '0123456789abcdef');
});

test('an apply code with an unknown profile is refused and leaves the form unchanged', () => {
    const code = sharecode.encode({
        profile: 'zzz',
        required_collectors: ['intruder'],
        require_elevation: true,
    });
    const root = renderPolicy({ policy: { profile: 'posture' } }, policyStrings.en);
    const form = findClass(root, 'policy-form')[0];
    const input = findClass(root, 'share-code-input')[0];
    const status = findClass(root, 'share-code-status')[0];
    const apply = findClass(root, 'button').find((node) => node.textContent === policyStrings.en.share.apply);
    const collectorsBefore = form.querySelectorAll('input[name="collector"]').length;

    input.value = code;
    for (const handler of apply.listeners.click) handler();

    assert.equal(status.textContent, policyStrings.en.share.errors.shape);
    assert.equal(form.elements.profile.value, 'posture');
    assert.equal(form.elements.require_elevation.checked, false);
    assert.equal(form.querySelectorAll('input[name="collector"]').length, collectorsBefore);
    assert.equal(form.querySelectorAll('input[name="collector"]').some((node) => node.value === 'intruder'), false);
});

test('the delete-player field has text in both languages', () => {
    const keys = [
        'deletePlayerLabel', 'deletePlayer', 'deletePlayerConfirmHint',
        'deletePlayerConfirm', 'deletePlayerCancel',
    ];
    for (const lang of ['en', 'th']) {
        for (const key of keys) {
            assert.equal(typeof settingsStrings[lang][key], 'string', `${lang}.${key}`);
            assert.ok(settingsStrings[lang][key].length > 0, `${lang}.${key}`);
        }
    }
});

test('the policy share section has text in both languages', () => {
    const labels = ['title', 'code', 'input', 'apply'];
    const errors = ['prefix', 'length', 'encoding', 'shape'];
    for (const lang of ['en', 'th']) {
        const share = policyStrings[lang].share;
        assert.equal(typeof share, 'object', `${lang}.share`);
        for (const key of labels) {
            assert.equal(typeof share[key], 'string', `${lang}.share.${key}`);
            assert.ok(share[key].length > 0, `${lang}.share.${key}`);
        }
        for (const key of errors) {
            assert.equal(typeof share.errors[key], 'string', `${lang}.share.errors.${key}`);
            assert.ok(share.errors[key].length > 0, `${lang}.share.errors.${key}`);
        }
    }
});

test('the reason tables cover every code the controller can return', () => {
    for (const [name, table] of [['settings', settingsStrings], ['policy', policyStrings]]) {
        for (const lang of ['en', 'th']) {
            assert.deepEqual(Object.keys(table[lang].reasons).sort(), [...REASONS].sort(), `${name}.${lang}`);
            const texts = Object.values(table[lang].reasons);
            assert.ok(texts.every((text) => typeof text === 'string' && text.length > 0), `${name}.${lang}`);
        }
    }
});

test('a public origin set in server.cfg is locked in the view model and marks the relay', () => {
    const settingsUi = require('../web/ui/settings.js');
    const vm = settingsUi.viewModel({ settings: { publicOrigin: 'https://relay.example.org', fromServerCfg: ['publicOrigin'], transport: 'relay' } });
    const field = vm.fields.find((f) => f.name === 'publicOrigin');
    assert.equal(field.locked, true);
    assert.equal(field.relay, true);
    const plain = settingsUi.viewModel({ settings: { publicOrigin: 'http://1.2.3.4:30120' } });
    assert.equal(plain.fields.find((f) => f.name === 'publicOrigin').locked, false);
});

test('the missing-server-name message says where to set it (Policy screen or server.cfg)', () => {
    assert.match(settingsStrings.en.reasons.server_name_missing, /Policy/);
    assert.match(settingsStrings.en.reasons.server_name_missing, /rongroi_server_name/);
    assert.match(settingsStrings.th.reasons.server_name_missing, /Policy/);
    assert.match(settingsStrings.th.reasons.server_name_missing, /rongroi_server_name/);
});

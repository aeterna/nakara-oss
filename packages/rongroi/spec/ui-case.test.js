// nakara_rongroi — Rongroi Server Kit
// SPDX-License-Identifier: MIT
'use strict';

// Staff case screens, pure part: the visual-hash grouping, the strings deny list and findings order.
const test = require('node:test');
const assert = require('node:assert/strict');

const caseScreen = require('../web/ui/case.js');
const casesScreen = require('../web/ui/cases.js');
const caseStrings = require('../web/ui/strings/case.js');
const shell = require('../web/ui/shell.js');

const HASH = 'a1b2c3d4e5f60718';
const DENY = ['score', 'verdict', 'verified', 'clean', 'risk', 'ban', 'color'];

function fixture() {
    return {
        fixedLineKey: 'rongroi.case.fixedLine',
        facts: {
            openedBy: 'staff:42',
            openedAt: 1000,
            ticketState: 'consumed',
            receivedAt: 2000,
            uploaderAddress: '198.51.100.7:30120',
            connectAddress: '203.0.113.55',
        },
        selfAsserted: {
            official_build: true,
            producer: { name: 'rongroi-connect', version: '0.1.0' },
            rongroi_version: '0.14.0',
            issued_at: '2026-10-31T14:30:00Z',
            expires_at: '2026-10-31T14:35:00Z',
        },
        policy: {
            profile: 'posture',
            collectors: ['posture', 'net_config', 'pca'],
            elevation: true,
            serverName: 'Example City',
        },
        findings: [
            { rule_id: 'rule-1', collector: 'posture', strength: 'posture', state: 'found' },
            { rule_id: 'rule-2', collector: 'net_config', strength: 'posture', state: 'not_found' },
            { rule_id: 'rule-3', collector: 'pca', strength: 'posture', state: 'unmeasured', reason: 'pca_missing' },
        ],
        visualHash: { recorded: HASH, recomputed: HASH, equal: true },
        state: 'received',
        origin: 'connect',
    };
}

function stringsOf(value, list = []) {
    if (Array.isArray(value)) {
        for (const item of value) stringsOf(item, list);
        return list;
    }
    if (value !== null && typeof value === 'object') {
        for (const key of Object.keys(value)) stringsOf(value[key], list);
        return list;
    }
    list.push(String(value));
    return list;
}

function fakeNode(tag) {
    return {
        tagName: tag,
        className: '',
        textContent: '',
        children: [],
        attributes: {},
        appendChild(child) { this.children.push(child); return child; },
        setAttribute(name, value) { this.attributes[name] = String(value); },
        addEventListener() {},
        removeChild(child) {
            const index = this.children.indexOf(child);
            if (index !== -1) this.children.splice(index, 1);
        },
    };
}

function renderScreen(screen, data, strings) {
    const previous = globalThis.document;
    globalThis.document = { createElement: fakeNode };
    try {
        const root = fakeNode('div');
        screen.render(root, data, strings);
        return root;
    } finally {
        if (previous === undefined) delete globalThis.document;
        else globalThis.document = previous;
    }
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

function factPairs(root) {
    const list = findClass(root, 'fact-list')[0];
    const pairs = [];
    if (!list) return pairs;
    for (let i = 0; i + 1 < list.children.length; i += 2) {
        pairs.push([list.children[i].textContent, list.children[i + 1].textContent]);
    }
    return pairs;
}

test('the visual hash is grouped in fours for display and the value stays whole', () => {
    const model = caseScreen.viewModel(fixture());

    assert.equal(model.visualHash.recorded, HASH);
    assert.deepEqual(model.visualHash.groups, ['a1b2', 'c3d4', 'e5f6', '0718']);
    assert.equal(model.visualHash.grouped, 'a1b2\u2009c3d4\u2009e5f6\u20090718');
    assert.equal(model.visualHash.equal, true);
});

test('the panel case envelope is unwrapped to the case view', () => {
    const view = fixture();
    const model = caseScreen.viewModel({ screen: 'case', case: view });

    assert.equal(model.state, view.state);
    assert.equal(model.visualHash.grouped, 'a1b2\u2009c3d4\u2009e5f6\u20090718');
    assert.deepEqual(model.findings, view.findings);
});

test('a missing visual hash stays unknown and is never guessed', () => {
    const model = caseScreen.viewModel({
        ...fixture(),
        visualHash: { recorded: null, recomputed: HASH, equal: null },
    });

    assert.equal(model.visualHash.recorded, null);
    assert.equal(model.visualHash.equal, null);
    assert.deepEqual(model.visualHash.groups, []);
    assert.equal(model.visualHash.grouped, '');
});

test('the camel-case case view and a snake-case visual_hash are both read', () => {
    const model = caseScreen.viewModel({
        ...fixture(),
        visualHash: undefined,
        visual_hash: { recorded: HASH, recomputed: HASH, equal: true },
    });

    assert.equal(model.visualHash.grouped, 'a1b2\u2009c3d4\u2009e5f6\u20090718');
});

test('findings keep the order the report declared', () => {
    const findings = [
        { rule_id: 'rule-z', collector: 'pca', strength: 'posture', state: 'unmeasured' },
        { rule_id: 'rule-a', collector: 'posture', strength: 'posture', state: 'found' },
        { rule_id: 'rule-m', collector: 'net_config', strength: 'posture', state: 'not_found' },
    ];
    const model = caseScreen.viewModel({ ...fixture(), findings });

    assert.deepEqual(model.findings.map((row) => row.rule_id), ['rule-z', 'rule-a', 'rule-m']);
    assert.deepEqual(model.findings.map((row) => row.state), ['unmeasured', 'found', 'not_found']);
});

test('the case list keeps the order the server sent', () => {
    const model = casesScreen.viewModel({
        screen: 'list',
        cases: [
            { caseId: 'case-b', state: 'received' },
            { caseId: 'case-a', state: 'opened' },
        ],
    });

    assert.deepEqual(model.cases.map((row) => row.caseId), ['case-b', 'case-a']);
});

test('the case view model carries the case id used by delete', () => {
    const fromEnvelope = caseScreen.viewModel({ screen: 'case', caseId: 'case-envelope', case: fixture() });
    assert.equal(fromEnvelope.caseId, 'case-envelope');

    const fromCase = caseScreen.viewModel({ screen: 'case', case: { ...fixture(), caseId: 'case-view' } });
    assert.equal(fromCase.caseId, 'case-view');

    assert.equal(caseScreen.viewModel(fixture()).caseId, null);
});

test('the case view model carries the reason the case was opened with', () => {
    const model = caseScreen.viewModel({
        ...fixture(),
        facts: { ...fixture().facts, reason: 'anticheat flag' },
    });

    assert.equal(model.facts.reason, 'anticheat flag');
});

test('the reason is shown right after opened by and a resource opener is named', () => {
    const root = renderScreen(caseScreen, {
        ...fixture(),
        facts: { ...fixture().facts, openedBy: 'resource:anticheat', reason: 'anticheat flag' },
    }, caseStrings.en);
    const pairs = factPairs(root);
    const opened = pairs.findIndex((pair) => pair[0] === 'Opened by');

    assert.notEqual(opened, -1);
    assert.deepEqual(pairs[opened], ['Opened by', 'Resource: anticheat']);
    assert.deepEqual(pairs[opened + 1], ['Reason', 'anticheat flag']);
});

test('a staff opener stays as is and an empty reason adds no fact', () => {
    const data = {
        ...fixture(),
        facts: { ...fixture().facts, openedBy: 'staff:42', reason: '' },
    };
    const model = caseScreen.viewModel(data);
    const pairs = factPairs(renderScreen(caseScreen, data, caseStrings.en));

    assert.equal(model.facts.reason, '');
    assert.deepEqual(pairs.find((pair) => pair[0] === 'Opened by'), ['Opened by', 'staff:42']);
    assert.equal(pairs.some((pair) => pair[0] === 'Reason'), false);
});

test('the case list row shows a resource opener and truncates a long reason', () => {
    const root = renderScreen(casesScreen, {
        screen: 'cases',
        cases: [{
            caseId: 'case-a', openedBy: 'resource:anticheat', openedAt: null,
            receivedAt: null, state: 'opened', origin: 'connect', reason: 'r'.repeat(100),
        }],
    }, caseStrings.en);
    const meta = findClass(root, 'case-row-meta');

    assert.equal(meta.length, 1);
    assert.equal(meta[0].textContent, 'Opened by: Resource: anticheat \u00b7 Reason: ' + 'r'.repeat(80) + '\u2026');
});

test('the case list row keeps a reason of 80 characters whole', () => {
    const root = renderScreen(casesScreen, {
        screen: 'cases',
        cases: [{
            caseId: 'case-a', openedBy: 'staff:42', openedAt: null,
            receivedAt: null, state: 'opened', origin: 'connect', reason: 'r'.repeat(80),
        }],
    }, caseStrings.en);
    const meta = findClass(root, 'case-row-meta');

    assert.equal(meta[0].textContent, 'Opened by: staff:42 \u00b7 Reason: ' + 'r'.repeat(80));
});

test('the case list row truncates by code point so an emoji is never split', () => {
    const root = renderScreen(casesScreen, {
        screen: 'cases',
        cases: [{
            caseId: 'case-a', openedBy: 'staff:42', openedAt: null,
            receivedAt: null, state: 'opened', origin: 'connect',
            reason: 'r'.repeat(79) + '\u{1F600}' + 'tail',
        }],
    }, caseStrings.en);
    const meta = findClass(root, 'case-row-meta');

    assert.equal(
        meta[0].textContent,
        'Opened by: staff:42 \u00b7 Reason: ' + 'r'.repeat(79) + '\u{1F600}\u2026',
    );
});

test('the game scope note words exist exactly in both languages', () => {
    assert.deepEqual(
        [
            caseStrings.th.gameScopeTitle, caseStrings.th.gameScopeBody,
            caseStrings.th.gameScopeMore, caseStrings.th.gameScopeMoreText,
        ],
        [
            'ไฟล์เกม: ตรวจเฉพาะ FiveM',
            'เกมอื่นยังไม่ได้ตรวจ "ไม่พบ" จึงไม่รวมเกมอื่น',
            'SixM และ GTA VI',
            'SixM และ GTA VI อยู่ในห้องทดลองเพื่อการศึกษาเท่านั้น รุ่นนี้ไม่อ่านไฟล์ของเกมเหล่านั้น เรารอ GTA VI บน PC อย่างเป็นทางการ',
        ],
    );
    assert.deepEqual(
        [
            caseStrings.en.gameScopeTitle, caseStrings.en.gameScopeBody,
            caseStrings.en.gameScopeMore, caseStrings.en.gameScopeMoreText,
        ],
        [
            'Game files: FiveM only',
            'Other games were not checked, so "Not found" does not cover them.',
            'SixM and GTA VI',
            'SixM and GTA VI are in our lab, for study only. This version does not read their files. We are waiting for the official GTA VI on PC.',
        ],
    );
});

test('the game scope note is shown only when the report was received', () => {
    assert.equal(caseScreen.viewModel({ ...fixture(), state: 'received' }).showGameScope, true);
    for (const state of ['opened', 'expired', 'declined']) {
        assert.equal(caseScreen.viewModel({ ...fixture(), state }).showGameScope, false, state);
    }
});

test('the game scope note stands before the hash box and the findings', () => {
    const root = renderScreen(caseScreen, fixture(), caseStrings.en);
    const nodes = [];
    walk(root, (node) => nodes.push(node));
    const indexOfClass = (className) => nodes.findIndex(
        (node) => typeof node.className === 'string' && node.className.split(' ').includes(className),
    );
    const note = nodes[indexOfClass('game-scope')];
    const noteIndex = indexOfClass('game-scope');
    const hashIndex = indexOfClass('case-hash');
    const findingsIndex = nodes.findIndex(
        (node) => node.tagName === 'section' && node.children.some((child) => child.textContent === 'Findings'),
    );

    assert.notEqual(noteIndex, -1);
    assert.equal(note.attributes.role, 'note');
    assert.notEqual(hashIndex, -1);
    assert.notEqual(findingsIndex, -1);
    assert.ok(noteIndex < hashIndex, 'game scope note is before the hash box');
    assert.ok(noteIndex < findingsIndex, 'game scope note is before the findings');
    assert.deepEqual(
        findClass(note, 'game-scope-title').map((node) => node.textContent),
        ['Game files: FiveM only'],
    );
    assert.deepEqual(
        findClass(note, 'game-scope-body').map((node) => node.textContent),
        ['Other games were not checked, so "Not found" does not cover them.'],
    );
    const details = note.children.find((node) => node.tagName === 'details');
    assert.ok(details, 'the extra note is a native details element');
    assert.equal(details.children[0].tagName, 'summary');
    assert.equal(details.children[0].textContent, 'SixM and GTA VI');
    assert.equal(
        details.children[1].textContent,
        'SixM and GTA VI are in our lab, for study only. This version does not read their files. We are waiting for the official GTA VI on PC.',
    );
});

test('the shell accepts exactly the contract screens', () => {
    assert.deepEqual(Object.keys(shell.SCREENS).sort(), [
        'case', 'cases', 'code', 'error', 'policy', 'settings',
    ]);
});

test('case strings never contain a word from the deny list', () => {
    for (const [lang, group] of Object.entries(caseStrings)) {
        const text = stringsOf(group).join(' ').toLowerCase();
        for (const word of DENY) {
            assert.equal(text.includes(word), false, `${lang} strings contain ${word}`);
        }
    }
});

test('the case strings cover the same keys in both languages', () => {
    assert.deepEqual(Object.keys(caseStrings.en).sort(), Object.keys(caseStrings.th).sort());
});

test('the reason and resource labels are in both languages', () => {
    assert.deepEqual(
        [caseStrings.en.reason, caseStrings.en.listReason, caseStrings.en.openedByResource],
        ['Reason', 'Reason', 'Resource'],
    );
    assert.deepEqual(
        [caseStrings.th.reason, caseStrings.th.listReason, caseStrings.th.openedByResource],
        ['เหตุผล', 'เหตุผล', 'รีซอร์ส'],
    );
});

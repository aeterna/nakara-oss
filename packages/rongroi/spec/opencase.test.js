'use strict';

// openCase orchestration (main.js): a pairing code that cannot be made must not leave an orphan case or an
// issued ticket behind, so the same case id can be opened again after the cause is fixed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { TicketStore } = require('../server/js/tickets.js');
const { createOpenCase } = require('../server/js/opencase.js');

function makeStore(startMs = 1000000) {
    let ms = startMs;
    let next = 0;
    const randomBytes = (n) => {
        const bytes = [];
        for (let i = 0; i < n; i += 1) {
            next = (next + 1) & 0xff;
            bytes.push(next);
        }
        return Buffer.from(bytes);
    };
    return new TicketStore({ now: () => ms, randomBytes });
}

function fakeStorage() {
    const cases = new Map();
    return {
        cases,
        hasCase(caseId) { return cases.has(caseId); },
        openCase(data) { cases.set(data.caseId, data); },
    };
}

test('a failed makeCode stores no case and cancels the ticket, so the same case id opens later', () => {
    const store = makeStore();
    const storage = fakeStorage();
    let broken = true;
    const makeCode = () => {
        if (broken) throw new TypeError('bad serverOrigin');
        return 'rr1.code';
    };
    const openCase = createOpenCase({ storage, store, makeCode });

    assert.throws(() => openCase({ caseId: 'case-1', policy: { profile: 'posture' }, ttlMs: 300000 }), TypeError);
    assert.equal(storage.hasCase('case-1'), false); // no orphan case is left behind
    assert.deepEqual(store.openTickets(), []); // the issued ticket was cancelled

    broken = false;
    const opened = openCase({ caseId: 'case-1', policy: { profile: 'posture' }, ttlMs: 300000 });
    assert.equal(storage.hasCase('case-1'), true);
    assert.equal(opened.pairingCode, 'rr1.code');
    assert.equal(storage.cases.get('case-1').ticket, opened.ticket);
    assert.deepEqual(store.openTickets(), [opened.ticket]);
});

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

function fakeStorage(onOpen) {
    const cases = new Map();
    return {
        cases,
        hasCase(caseId) { return cases.has(caseId); },
        openCase(data) {
            if (onOpen) onOpen(data);
            cases.set(data.caseId, data);
        },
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

test('a storage write that fails after makeCode forgets the ticket, so the relay is cleaned too', () => {
    const store = makeStore();
    const forgotten = [];
    const realForget = store.forget.bind(store);
    store.forget = (ticket) => {
        forgotten.push(ticket);
        return realForget(ticket);
    };
    const storage = fakeStorage(() => { throw new Error('write failed'); });
    const made = [];
    const makeCode = ({ ticket }) => {
        made.push(ticket);
        return 'rr1.code';
    };
    const openCase = createOpenCase({ storage, store, makeCode });

    assert.throws(
        () => openCase({ caseId: 'case-2', policy: { profile: 'posture' }, ttlMs: 300000 }),
        /write failed/,
    );
    assert.equal(storage.hasCase('case-2'), false); // no orphan case is left behind
    assert.equal(made.length, 1); // makeCode succeeded before the storage write failed
    assert.deepEqual(forgotten, made); // forget(), not cancel(): main.js wraps it to drop the relay policy
    assert.deepEqual(store.openTickets(), []); // the issued ticket is gone
    assert.equal(store.stateOf(forgotten[0]), 'unknown');
});

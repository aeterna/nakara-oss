'use strict';

// Open one case, kept out of main.js so the failure path can be tested without FXServer globals (ADR 0001,
// section 4). The pairing code is made before the case is stored: a code that cannot be made then leaves
// neither a stored case nor an issued ticket behind, so the same case id can be opened again.

function createOpenCase({ storage, store, makeCode }) {
    if (!storage || typeof storage.hasCase !== 'function' || typeof storage.openCase !== 'function') {
        throw new TypeError('storage must provide hasCase() and openCase()');
    }
    if (!store || typeof store.issue !== 'function' || typeof store.forget !== 'function') {
        throw new TypeError('store must provide issue() and forget()');
    }
    if (typeof makeCode !== 'function') throw new TypeError('makeCode must be a function');

    return function openCase({ caseId, policy, serverOrigin, ttlMs } = {}) {
        if (storage.hasCase(caseId)) throw new TypeError('case id is already open');
        const issued = store.issue({ caseId, policy, ttlMs });
        try {
            const pairingCode = makeCode({
                serverOrigin,
                ticket: issued.ticket,
                nonce: issued.nonce,
                expiresAt: issued.expiresAt,
                policy,
            });
            storage.openCase({
                caseId,
                ticket: issued.ticket,
                openedAt: issued.issuedAt,
                policy,
                expiresAt: issued.expiresAt,
                serverOrigin,
            });
            return {
                ticket: issued.ticket,
                nonce: issued.nonce,
                expiresAt: issued.expiresAt,
                pairingCode,
            };
        } catch (err) {
            store.forget(issued.ticket);
            throw err;
        }
    };
}

// main.js loads this file with require(), not as a server_script; the specs get the export the same way.
if (typeof module !== 'undefined') {
    module.exports = { createOpenCase };
}

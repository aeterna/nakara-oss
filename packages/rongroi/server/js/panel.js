'use strict';

// Staff panel controller (ADR 0001, section 10). Pure: every FXServer touch is injected, so the specs run in
// plain Node. A method checks the caller first (the staff ACE, or the player's own open case for requestCode),
// then its rate limit, then its arguments, and only ever sends to that checked source.

// FXServer resolves a relative require() against the resource root, not against the requiring file, so these
// siblings only exist on plain Node. Try the file-relative path first and fall back to the resource-root path.
function isMissingModule(err) {
    if (!err) return false;
    return err.code === 'MODULE_NOT_FOUND' || /^Cannot find module\b/.test(err.message || '');
}

function loadModule(relative, rootRelative) {
    try { return relative(); }
    catch (err) {
        if (!isMissingModule(err)) throw err;
        return rootRelative();
    }
}

const { caseList, caseView } = loadModule(
    () => require('./caseview.js'), () => require('./server/js/caseview.js'),
);
const { createSettings, buildPolicy, canOpenCase } = loadModule(
    () => require('./settings.js'), () => require('./server/js/settings.js'),
);
const { pairingCode, policyHash } = loadModule(
    () => require('./pairing.js'), () => require('./server/js/pairing.js'),
);

const STAFF_LIMIT = 20;
const CODE_LIMIT = 3;
const RATE_WINDOW_MS = 10000;
const CASE_ID_BYTES = 16;
const CASE_ID_RE = /^[0-9a-f]{32}$/;
const PANEL_DATA = 'nakara_rongroi:panel:data';
const SETTINGS_DATA = 'nakara_rongroi:settings:data';
const SHOW_CODE = 'nakara_rongroi:showCode';
const RATE_WINDOW_MAX = 256;
const BRIDGE_LIMIT = 5;
const MAX_REASON = 200;
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/;

function isObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function nonEmptyString(value) {
    return typeof value === 'string' && value.length > 0;
}

function hasOwn(value, name) {
    return isObject(value) && Object.prototype.hasOwnProperty.call(value, name);
}

// FXServer's native booleans arrive as the number 1 or 0, never a JS boolean. Accept only true and 1.
function nativeBool(value) {
    return value === true || value === 1;
}

function validSource(src) {
    return (typeof src === 'number' && Number.isInteger(src) && src > 0) || nonEmptyString(src);
}

// Keep a long-lived server from holding every ended per-source window. Only scan once the map is large.
function pruneRateWindows(windows, at) {
    if (!(windows instanceof Map) || windows.size <= RATE_WINDOW_MAX) return;
    for (const [key, window] of windows) {
        if (!isObject(window) || at >= window.end) windows.delete(key);
    }
}

function createPanel(deps) {
    if (!isObject(deps)) throw new TypeError('deps must be an object');
    const { settings, storage, store, kit, now, isStaff, getPlayer, send } = deps;
    if (!isObject(settings) || typeof settings.get !== 'function') {
        throw new TypeError('settings must provide get()');
    }
    if (!isObject(storage) || typeof storage.getCase !== 'function' || typeof storage.openCase !== 'function') {
        throw new TypeError('storage must provide getCase() and openCase()');
    }
    if (!isObject(store) || typeof store.issue !== 'function') throw new TypeError('store must provide issue()');
    if (!isObject(kit)) throw new TypeError('kit must be an object');
    if (typeof now !== 'function' || typeof isStaff !== 'function'
        || typeof getPlayer !== 'function' || typeof send !== 'function') {
        throw new TypeError('deps must provide now, isStaff, getPlayer and send functions');
    }
    const randomBytes = typeof deps.randomBytes === 'function'
        ? deps.randomBytes
        : (typeof store.randomBytes === 'function' ? store.randomBytes : null);
    if (typeof randomBytes !== 'function') throw new TypeError('deps.randomBytes must be a function');
    if (typeof deps.rotateKitKey !== 'function') {
        throw new TypeError('deps.rotateKitKey must be a function');
    }
    const caseFacts = deps.caseFacts;
    const emit = typeof deps.emit === 'function' ? deps.emit : null;
    // Set by main.js when the index lost entries at start-up; cleared once staff remove the missing entries.
    let storageWarning = isObject(deps.storageWarning) ? { ...deps.storageWarning } : null;

    const windows = new Map(); // `${kind}:${source}` -> { end, count }
    const playerCases = new Map(); // player source -> { caseId, ticket, expiresAt, ... }

    // Fixed 10 s window per source and kind. Returns false once the window is over its limit.
    function rateLimit(kind, src, limit) {
        const key = `${kind}:${String(src)}`;
        const at = now();
        let window = windows.get(key);
        if (!window || at >= window.end) {
            window = { end: at + RATE_WINDOW_MS, count: 0 };
            windows.set(key, window);
        }
        window.count += 1;
        pruneRateWindows(windows, at);
        return window.count <= limit;
    }

    function refuse(src, reason) {
        send(src, PANEL_DATA, { screen: 'error', reason });
    }

    function allEntries() {
        if (typeof storage.entries === 'function') {
            const entries = storage.entries();
            if (Array.isArray(entries)) return entries;
        }
        if (typeof storage.listCases !== 'function') return [];
        const entries = [];
        for (let page = 0; ; page += 1) {
            const rows = storage.listCases({ page });
            if (!Array.isArray(rows) || rows.length === 0) return entries;
            for (const row of rows) entries.push(row);
        }
    }

    // The list shows index facts plus the case file's safe fields, never a report body.
    function listRows() {
        const rows = [];
        for (const entry of allEntries()) {
            if (!isObject(entry) || !nonEmptyString(entry.caseId)) {
                rows.push(entry);
                continue;
            }
            let data = null;
            try { data = storage.getCase(entry.caseId); } catch { data = null; }
            rows.push(isObject(data) ? { ...entry, ...data } : entry);
        }
        return caseList(rows);
    }

    function casesReply() {
        return { screen: 'cases', cases: listRows(), storageWarning };
    }

    function safeReport(ticket) {
        if (!nonEmptyString(ticket) || typeof storage.getReport !== 'function') return null;
        try { return storage.getReport(ticket); } catch { return null; }
    }

    function factsFor(caseId, data) {
        const base = isObject(data) ? { ...data } : {};
        if (typeof caseFacts !== 'function') return base;
        try { return { ...base, ...(caseFacts(caseId, base) || {}) }; }
        catch { return base; }
    }

    function viewFor(data) {
        if (!isObject(data)) return null;
        const facts = factsFor(data.caseId, data);
        const ticket = nonEmptyString(facts.ticket) ? facts.ticket : data.ticket;
        const ticketState = typeof store.stateOf === 'function' && nonEmptyString(ticket) ? store.stateOf(ticket) : null;
        return caseView({ caseFacts: facts, ticketState, report: safeReport(ticket), now: now() });
    }

    function makePairingCode(serverOrigin, issued, policy) {
        // main.js passes one code maker for the whole Kit (rr1, or rr2 bound to a Relay; ADR 0001 section 14).
        if (typeof deps.makeCode === 'function') {
            return deps.makeCode({ serverOrigin, ticket: issued.ticket, nonce: issued.nonce, expiresAt: issued.expiresAt, policy });
        }
        return pairingCode({
            serverOrigin,
            ticket: issued.ticket,
            nonce: issued.nonce,
            expiresAt: issued.expiresAt,
            policyHash: policyHash(policy),
            kitPublicKey: kit.publicKey,
        });
    }
    function newCaseId() {
        for (let attempt = 0; attempt < 16; attempt += 1) {
            const bytes = randomBytes(CASE_ID_BYTES);
            const caseId = bytes && typeof bytes.toString === 'function' ? bytes.toString('hex') : '';
            if (!CASE_ID_RE.test(caseId)) continue;
            const known = typeof storage.hasCase === 'function' ? storage.hasCase(caseId) : storage.getCase(caseId) !== null;
            if (!known) return caseId;
        }
        throw new Error('could not allocate a case id');
    }

    // rotateKitKey() stores the new pair under the kit KVP and returns it; main.js passes keys.js rotateKitKey.
    function rotateKit() {
        const pair = deps.rotateKitKey();
        if (isObject(pair) && nonEmptyString(pair.publicKey)) {
            kit.publicKey = pair.publicKey;
            if (nonEmptyString(pair.privateKey)) kit.privateKey = pair.privateKey;
        }
        return nonEmptyString(kit.publicKey);
    }

    // Validate the whole patch against a throw-away settings instance before touching the real one, so a
    // bad value cannot leave the earlier members of the same patch applied.
    function checkSettingsPatch(patch) {
        if (!isObject(patch)) return { ok: false, reason: 'invalid_settings' };
        const probe = createSettings({ get: () => undefined, set: () => {} });
        for (const [name, value] of Object.entries(patch)) {
            const result = probe.set(name, value);
            if (!isObject(result) || result.ok !== true) {
                return {
                    ok: false,
                    reason: isObject(result) && nonEmptyString(result.reason)
                        ? result.reason
                        : 'invalid_settings',
                };
            }
        }
        return { ok: true };
    }

    function forgetTicket(ticket) {
        if (!nonEmptyString(ticket) || typeof store.forget !== 'function') return false;
        try { return store.forget(ticket) === true; } catch { return false; }
    }

    function dropPlayerCases(match) {
        for (const [key, entry] of playerCases) {
            if (isObject(entry) && match(entry)) playerCases.delete(key);
        }
    }

    // Delete one case, forget its ticket and drop the player's pairing entry. main.js's retention pass
    // and exported deleteCase both go through this one path.
    function deleteCaseAndForget(caseId) {
        const ticket = storage.deleteCase(caseId);
        dropPlayerCases((entry) => entry.caseId === caseId);
        if (nonEmptyString(ticket)) forgetTicket(ticket);
        return ticket;
    }

    // Delete every case of one identifier, forget each ticket and drop the matching pairing entries.
    // main.js's exported deletePlayerData and the staff panel share this path.
    function deletePlayerDataAndForget(identifier) {
        if (!nonEmptyString(identifier) || typeof storage.deletePlayerData !== 'function') return null;
        const tickets = storage.deletePlayerData(identifier);
        const deleted = Array.isArray(tickets) ? tickets.filter(nonEmptyString) : [];
        for (const ticket of deleted) forgetTicket(ticket);
        const removed = new Set(deleted);
        dropPlayerCases((entry) => removed.has(entry.ticket));
        return deleted;
    }

    // Key rotation invalidates open tickets only: consumed and expired tickets keep their state.
    function forgetOpenTickets() {
        const forgotten = new Set();
        if (typeof store.openTickets !== 'function') return forgotten;
        for (const ticket of store.openTickets()) {
            if (!nonEmptyString(ticket)) continue;
            if (forgetTicket(ticket)) forgotten.add(ticket);
        }
        return forgotten;
    }

    function trimReason(reason) {
        if (typeof reason !== 'string' || reason.length > MAX_REASON || CONTROL_RE.test(reason)) return null;
        const trimmed = reason.trim();
        return trimmed.length === 0 ? null : trimmed;
    }

    // Validate a caller-supplied policy with the same settings.set() the Policy screen uses, then build the
    // ticket policy from the saved values with only the fields the caller sent replaced. Nothing is stored.
    function policyFromInput(values, input) {
        const kvp = new Map();
        const probe = createSettings({
            get: (key) => kvp.get(key),
            set: (key, value) => kvp.set(key, value),
        });
        const wrapped = !hasOwn(input, 'profile') && hasOwn(input, 'policy');
        const value = wrapped ? input.policy : input;
        const serverName = wrapped
            ? (hasOwn(input, 'serverName') ? input.serverName : input.server_name)
            : (hasOwn(input, 'server_name') ? input.server_name : input.serverName);
        const policyCheck = probe.set('policy', value);
        if (!isObject(policyCheck) || policyCheck.ok !== true) return null;
        const next = { ...values, policy: probe.get().policy };
        if (serverName !== undefined && serverName !== null) {
            const nameCheck = probe.set('serverName', serverName);
            if (!isObject(nameCheck) || nameCheck.ok !== true) return null;
            next.serverName = probe.get().serverName;
        }
        return buildPolicy(next);
    }

    function emitOpened(caseId, target, openedBy, reason, expiresAt) {
        if (typeof emit !== 'function') return;
        try {
            emit('nakara_rongroi:caseOpened', caseId, {
                src: target,
                openedBy,
                reason: reason || null,
                expiresAt,
            });
        } catch {
            // A listener error must not break opening.
        }
    }

    // Shared by panelOpenCase and requestCheck: one opening path so the stored facts, ticket handling and
    // emitted event cannot drift. `policyInput` undefined/null means the saved policy.
    function openCaseFor({ target, openedBy, reason, checkReason, policyInput, replaceLive }) {
        if (!validSource(target)) {
            return { ok: false, code: 'no-player', reason: 'invalid_target' };
        }
        const player = getPlayer(target);
        if (!isObject(player) || !nonEmptyString(player.identifier)) {
            return { ok: false, code: 'no-player', reason: 'player_not_found' };
        }
        const previous = liveCaseFor(target);
        if (previous && replaceLive !== true) {
            return { ok: false, code: 'case-open', reason: 'case_not_opened' };
        }
        let checkedReason = reason;
        if (checkReason === true) {
            checkedReason = trimReason(reason);
            if (checkedReason === null) return { ok: false, code: 'bad-reason', reason: 'bad_reason' };
        }
        let values;
        try { values = settings.get(); } catch {
            return { ok: false, code: 'not-configured', reason: 'settings_unavailable' };
        }
        let policy;
        if (policyInput === undefined || policyInput === null) {
            policy = buildPolicy(settings);
        } else {
            policy = policyFromInput(values, policyInput);
            if (!policy) return { ok: false, code: 'bad-policy', reason: 'invalid_policy' };
        }
        let open;
        try { open = canOpenCase(settings); } catch {
            return { ok: false, code: 'not-configured', reason: 'settings_unavailable' };
        }
        if (!open || open.ok !== true) {
            return { ok: false, code: 'not-configured',
                reason: open && nonEmptyString(open.reason) ? open.reason : 'case_not_opened' };
        }
        let caseId;
        let issued;
        try {
            caseId = newCaseId();
            const ttlMs = Number.isInteger(values.ttlMs) && values.ttlMs > 0 ? values.ttlMs : undefined;
            issued = store.issue({ caseId, policy, ttlMs });
        } catch {
            return { ok: false, code: 'case-not-opened', reason: 'case_not_opened' };
        }
        const facts = {
            openedBy,
            openedAt: issued.issuedAt,
            identifier: player.identifier,
            connectAddress: player.endpoint,
            policy,
            expiresAt: issued.expiresAt,
            origin: 'connect',
            state: 'opened',
        };
        if (nonEmptyString(checkedReason)) facts.reason = checkedReason;
        try {
            storage.openCase({ caseId, ticket: issued.ticket, openedAt: issued.issuedAt, ...facts });
        } catch {
            if (typeof store.cancel === 'function') store.cancel(issued.ticket);
            return { ok: false, code: 'case-not-opened', reason: 'case_not_opened' };
        }
        if (previous) forgetTicket(previous.ticket);
        let code = null;
        try { code = makePairingCode(values.publicOrigin, issued, policy); } catch { code = null; }
        playerCases.set(String(target), {
            caseId,
            ticket: issued.ticket,
            nonce: issued.nonce,
            expiresAt: issued.expiresAt,
            serverOrigin: values.publicOrigin,
            policy,
            code,
        });
        emitOpened(caseId, target, openedBy, checkedReason, issued.expiresAt);
        let data = null;
        try { data = storage.getCase(caseId); } catch { data = null; }
        return { ok: true, caseId, expiresAt: issued.expiresAt, issued, facts, pairingCode: code, data };
    }

    function liveCaseFor(src) {
        const key = String(src);
        const entry = playerCases.get(key);
        if (!entry) return null;
        if (now() >= entry.expiresAt) {
            playerCases.delete(key);
            return null;
        }
        return entry;
    }
    // A server id can be reused after a disconnect; drop the pairing so the next player cannot request it.
    function playerDropped(src) {
        const key = String(src);
        if (!playerCases.has(key)) return false;
        playerCases.delete(key);
        return true;
    }
    function requestCode(src) {
        const entry = liveCaseFor(src);
        if (!entry || !rateLimit('code', src, CODE_LIMIT)) return false;
        let code = entry.code;
        if (!nonEmptyString(code)) {
            try { code = makePairingCode(entry.serverOrigin, entry, entry.policy); }
            catch { code = null; }
        }
        if (!nonEmptyString(code)) return false;
        send(src, SHOW_CODE, { code, expiresAt: entry.expiresAt });
        return true;
    }
    function panelOpen(src) {
        if (!isStaff(src) || !rateLimit('staff', src, STAFF_LIMIT)) return false;
        send(src, PANEL_DATA, casesReply());
        return true;
    }

    // One reply shape for the settings and policy screens: the stored values, the ticket policy and its hash.
    function replySettings(src, screen) {
        let values;
        let policy;
        try {
            values = settings.get();
            policy = buildPolicy(values);
        } catch {
            refuse(src, 'settings_unavailable');
            return false;
        }
        send(src, SETTINGS_DATA, {
            screen,
            settings: values,
            policy,
            policyHash: policyHash(policy),
        });
        return true;
    }

    function settingsOpen(src, screen) {
        if (!isStaff(src) || !rateLimit('staff', src, STAFF_LIMIT)) return false;
        const wanted = screen === undefined ? 'settings' : screen;
        if (wanted !== 'settings' && wanted !== 'policy') {
            refuse(src, 'invalid_screen');
            return false;
        }
        return replySettings(src, wanted);
    }

    function panelCase(src, caseId) {
        if (!isStaff(src) || !rateLimit('staff', src, STAFF_LIMIT)) return false;
        if (!nonEmptyString(caseId)) {
            refuse(src, 'invalid_case_id');
            return false;
        }
        let data = null;
        try { data = storage.getCase(caseId); } catch { data = null; }
        if (!isObject(data)) {
            refuse(src, 'case_not_found');
            return false;
        }
        send(src, PANEL_DATA, { screen: 'case', caseId, case: viewFor(data) });
        return true;
    }

    function panelOpenCase(src, target) {
        if (!isStaff(src) || !rateLimit('staff', src, STAFF_LIMIT)) return false;
        const opened = openCaseFor({ target, openedBy: `staff:${String(src)}`, replaceLive: true });
        if (!opened.ok) {
            refuse(src, opened.reason);
            return false;
        }
        send(src, PANEL_DATA, {
            screen: 'case',
            caseId: opened.caseId,
            case: viewFor(opened.data || {
                caseId: opened.caseId,
                ticket: opened.issued.ticket,
                ...opened.facts,
            }),
        });
        return true;
    }

    function requestCheck({ target, reason, openedBy, policy } = {}) {
        if (!rateLimit('bridge', openedBy, BRIDGE_LIMIT)) {
            return { ok: false, code: 'rate-limited' };
        }
        const opened = openCaseFor({
            target,
            openedBy: `resource:${String(openedBy)}`,
            reason,
            checkReason: true,
            policyInput: policy,
            replaceLive: false,
        });
        if (!opened.ok) return { ok: false, code: opened.code };
        if (nonEmptyString(opened.pairingCode)) {
            send(target, SHOW_CODE, { code: opened.pairingCode, expiresAt: opened.expiresAt });
        }
        return { ok: true, caseId: opened.caseId, expiresAt: opened.expiresAt };
    }
    function saveSettings(src, patch) {
        if (!isStaff(src) || !rateLimit('staff', src, STAFF_LIMIT)) return false;
        const checked = checkSettingsPatch(patch);
        if (checked.ok !== true) {
            refuse(src, checked.reason);
            return false;
        }
        for (const [name, value] of Object.entries(patch)) {
            const result = settings.set(name, value);
            if (!isObject(result) || result.ok !== true) {
                refuse(src, isObject(result) && nonEmptyString(result.reason)
                    ? result.reason
                    : 'invalid_settings');
                return false;
            }
        }
        const screen = Object.prototype.hasOwnProperty.call(patch, 'policy') ? 'policy' : 'settings';
        return replySettings(src, screen);
    }

    function deleteCase(src, caseId) {
        if (!isStaff(src) || !rateLimit('staff', src, STAFF_LIMIT)) return false;
        if (!nonEmptyString(caseId)) {
            refuse(src, 'invalid_case_id');
            return false;
        }
        let ticket;
        try { ticket = deleteCaseAndForget(caseId); } catch {
            refuse(src, 'delete_failed');
            return false;
        }
        if (!nonEmptyString(ticket)) {
            refuse(src, 'case_not_found');
            return false;
        }
        send(src, PANEL_DATA, casesReply());
        return true;
    }

    function deletePlayer(src, identifier) {
        if (!isStaff(src) || !rateLimit('staff', src, STAFF_LIMIT)) return false;
        if (!nonEmptyString(identifier)) {
            refuse(src, 'invalid_identifier');
            return false;
        }
        let deleted;
        try { deleted = deletePlayerDataAndForget(identifier); } catch {
            refuse(src, 'delete_failed');
            return false;
        }
        if (!Array.isArray(deleted)) {
            refuse(src, 'delete_failed');
            return false;
        }
        send(src, PANEL_DATA, casesReply());
        return true;
    }

    function forgetMissingReports(src) {
        if (!isStaff(src) || !rateLimit('staff', src, STAFF_LIMIT)) return false;
        if (storageWarning === null) {
            send(src, PANEL_DATA, casesReply());
            return true;
        }
        try { storage.forgetMissing(); } catch {
            refuse(src, 'delete_failed');
            return false;
        }
        storageWarning = null;
        send(src, PANEL_DATA, casesReply());
        return true;
    }

    function rotateKey(src) {
        if (!isStaff(src) || !rateLimit('staff', src, STAFF_LIMIT)) return false;
        let rotated = false;
        try { rotated = rotateKit(); } catch { rotated = false; }
        if (!rotated) {
            refuse(src, 'key_rotation_failed');
            return false;
        }
        const forgotten = forgetOpenTickets();
        dropPlayerCases((entry) => forgotten.has(entry.ticket));
        return replySettings(src, 'settings');
    }

    return {
        requestCode,
        requestCheck,
        playerDropped,
        panelOpen,
        panelCase,
        panelOpenCase,
        settingsOpen,
        saveSettings,
        deleteCase,
        deletePlayer,
        forgetMissingReports,
        rotateKey,
        deleteCaseAndForget,
        deletePlayerDataAndForget,
    };
}

// Loaded directly as a server_script FXServer provides no CommonJS `module`; the specs still get the export.
if (typeof module !== 'undefined') {
    module.exports = { createPanel, nativeBool, pruneRateWindows };
}

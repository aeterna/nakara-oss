(function () {
    'use strict';
    // Relay calls go through https.request, never fetch() (relay-http.js). Required plainly so fivem-devkit safety
    // sees every https.request destination in this file.
    const https = require('https');

    // FXServer resolves a relative require() against the resource root, not against the requiring file, so
    // './http.js' only exists on plain Node. Try the file-relative path first and fall back to the
    // resource-root path, as the other server modules do.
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

    // Every module below is loaded with require(); main.js is the only script that wires them up.
    const { createHandler } = loadModule(
        () => require('./http.js'),
        () => require('./server/js/http.js'),
    );
    const { loadOrCreateKitKey, rotateKitKey } = loadModule(
        () => require('./keys.js'),
        () => require('./server/js/keys.js'),
    );
    const { TicketStore } = loadModule(
        () => require('./tickets.js'),
        () => require('./server/js/tickets.js'),
    );
    const { createOpenCase } = loadModule(
        () => require('./opencase.js'),
        () => require('./server/js/opencase.js'),
    );
    const { createRelayClient, parseRelayConfig } = loadModule(
        () => require('./relay.js'),
        () => require('./server/js/relay.js'),
    );
    const { sendRequest } = loadModule(
        () => require('./relay-http.js'),
        () => require('./server/js/relay-http.js'),
    );
    const { createRelayPump } = loadModule(
        () => require('./relay-pump.js'),
        () => require('./server/js/relay-pump.js'),
    );
    const { pairingCode, pairingCodeV2, policyHash, checkOrigin } = loadModule(
        () => require('./pairing.js'),
        () => require('./server/js/pairing.js'),
    );
    const { clampDays, dueCases } = loadModule(
        () => require('./retention.js'),
        () => require('./server/js/retention.js'),
    );
    const { createStorage, createKvpBackend, detectEdition } = loadModule(
        () => require('./storage.js'),
        () => require('./server/js/storage.js'),
    );
    const { createFileBackend } = loadModule(
        () => require('./filestore.js'),
        () => require('./server/js/filestore.js'),
    );
    const { createSettings, withServerCfg } = loadModule(
        () => require('./settings.js'),
        () => require('./server/js/settings.js'),
    );
    const { createPanel, nativeBool } = loadModule(
        () => require('./panel.js'),
        () => require('./server/js/panel.js'),
    );
    const { evidenceCounts } = loadModule(
        () => require('./caseview.js'),
        () => require('./server/js/caseview.js'),
    );
    const crypto = require('crypto');

    const STAFF_ACE = 'nakara_rongroi.staff';
    const RELAY_GRACE_MS = 10 * 60 * 1000; // pull a relay ticket until 10 minutes past expires_at (ADR 0097 §3)
    const RELAY_PULL_MS = 3000;
    const RELAY_TIMEOUT_MS = 10000;
    const NET_WINDOW_MS = 10000;
    const NET_LIMIT = 60;
    const NET_WINDOW_MAX = 256;

    function log(...parts) {
        console.log(`nakara_rongroi: ${parts.join(' ')}`);
    }

    function isObject(value) {
        return value !== null && typeof value === 'object' && !Array.isArray(value);
    }

    // The Enhanced index total lives in KVP, which survives a folder replace; anything but a non-negative integer reads null.
    const ENTRIES_KEY = 'rongroi:filestore:entries';
    function entriesMarker(store) {
        return {
            get() {
                const text = store.get(ENTRIES_KEY);
                const value = Number(text);
                return typeof text === 'string' && /^[0-9]+$/.test(text) && Number.isSafeInteger(value) ? value : null;
            },
            set(n) { store.set(ENTRIES_KEY, String(n)); },
        };
    }

    // Only lost index entries raise the warning: a case file that reads null is a state ADR 0001 section 4 designs on purpose.
    function integrityWarning(check) {
        if (check.expected === null || check.expected <= check.found) return null;
        log(`stored reports missing: expected ${check.expected}, found ${check.found}, case files missing ${check.missingCaseFiles} — was the folder replaced without cache/?`);
        return { expected: check.expected, found: check.found, missingCaseFiles: check.missingCaseFiles };
    }

    // Read the first present member of a net-event payload.
    function field(payload, names) {
        if (!isObject(payload)) return undefined;
        for (const name of names) {
            if (Object.prototype.hasOwnProperty.call(payload, name)) return payload[name];
        }
        return undefined;
    }

    function asCaseId(payload) {
        if (typeof payload === 'string') return payload;
        const value = field(payload, ['caseId', 'case_id', 'id']);
        return typeof value === 'string' ? value : undefined;
    }

    function asTarget(payload) {
        if (typeof payload === 'number' || typeof payload === 'string') return payload;
        return field(payload, ['target', 'source', 'player', 'playerId', 'serverId']);
    }

    function asIdentifier(payload) {
        if (typeof payload === 'string') return payload;
        const value = field(payload, ['identifier', 'playerIdentifier']);
        return typeof value === 'string' ? value : undefined;
    }

    function asScreen(payload) {
        if (typeof payload === 'string') return payload;
        const value = field(payload, ['screen']);
        return typeof value === 'string' ? value : undefined;
    }

    // A settings patch may arrive directly, wrapped, or as a bare policy from the policy editor.
    function asSettingsPatch(payload) {
        if (!isObject(payload)) return undefined;
        if (typeof payload.profile === 'string'
            && !Object.prototype.hasOwnProperty.call(payload, 'policy')) {
            return { policy: payload };
        }
        const nested = field(payload, ['patch', 'settings', 'values']);
        return isObject(nested) ? nested : payload;
    }

    try {
        const kvp = {
            get(key) { return GetResourceKvpString(key); },
            set(key, value) { SetResourceKvp(key, value); },
            del(key) { DeleteResourceKvp(key); },
        };
        const edition = detectEdition((_, fallback) => GetConvar('gamename', fallback));
        const backend = edition === 'enhanced' ? createFileBackend() : createKvpBackend(kvp);
        const marker = edition === 'enhanced' ? entriesMarker(kvp) : null;
        const storage = createStorage(backend, { marker });
        const storedSettings = createSettings(kvp);

        // Server-only convars (ADR 0001 section 14): set with `set`, never `setr`. When present they win over the
        // panel; the relay key is never logged or sent to a client.
        let cfgOrigin = GetConvar('rongroi_public_origin', '');
        if (cfgOrigin) {
            try {
                checkOrigin(cfgOrigin);
                cfgOrigin = new URL(cfgOrigin).origin;
            } catch {
                log('rongroi_public_origin ignored: not http(s)://host[:port]');
                cfgOrigin = '';
            }
        }
        const RELAY_URL = GetConvar('rongroi_relay_url', '');
        const relayParsed = parseRelayConfig({
            url: RELAY_URL,
            id: GetConvar('rongroi_relay_id', ''),
            key: GetConvar('rongroi_relay_key', ''),
        });
        if (!relayParsed.ok && relayParsed.reason !== 'off') log(`relay off: ${relayParsed.reason}`);
        // Every relay call gives up after 10 s, so one hung request cannot stall the pull loop. https.request, not
        // fetch(): fetch() POSTs log an unhandled rejection on FXServer (relay-http.js).
        const relay = relayParsed.ok
            ? createRelayClient({
                config: relayParsed.config,
                fetchImpl: (path, init) => sendRequest(
                    (options, onResponse) => https.request(RELAY_URL + path, options, onResponse),
                    init,
                    RELAY_TIMEOUT_MS,
                ),
                log,
            })
            : null;
        if (relay) log(`relay on: ${relay.origin} as ${relay.id}`);
        const CFG_SERVER_NAME = GetConvar('rongroi_server_name', '');
        const settings = withServerCfg(storedSettings, {
            relay,
            cfgOrigin,
            cfgServerName: CFG_SERVER_NAME || GetConvar('sv_projectName', ''),
            cfgServerNameFrom: CFG_SERVER_NAME ? 'rongroi_server_name' : 'sv_projectName',
        });
        const kit = loadOrCreateKitKey(kvp);
        const store = new TicketStore({ now: Date.now, randomBytes: crypto.randomBytes });
        const onReport = (event) => {
            storage.saveReport(event);
            try {
                const declined = event.declined === true;
                const counts = declined
                    ? { found: 0, notFound: 0, unmeasured: 0 }
                    : evidenceCounts(event.record);
                emit('nakara_rongroi:caseSubmitted', event.caseId, {
                    found: counts.found,
                    notFound: counts.notFound,
                    unmeasured: counts.unmeasured,
                    declined,
                    submittedAt: event.receivedAt,
                });
            } catch {
                // A listener error must not turn a stored report into a failed upload.
            }
            log(`report received ${event.ticket}`);
        };
        const { damaged } = storage.load();
        if (damaged > 0) log(`index damaged: ${damaged} pages`);
        // A Kit upgraded from one without the marker starts from the index it already has.
        let storageWarning = null;
        if (marker) {
            if (marker.get() === null) marker.set(storage.entries().length);
            storageWarning = integrityWarning(storage.checkIntegrity());
        }
        store.restoreConsumed(storage.consumedSnapshot());
        log(`storage ${edition}`);

        let pump = null;
        // One place makes every pairing code. Relay tickets get an rr2 code bound to the Relay, registered there
        // with the exact policy bytes the Relay serves (the same bytes handlePolicy would serve); others keep rr1.
        function makeCode({ ticket, nonce, expiresAt, policy, serverOrigin }) {
            const hash = policyHash(policy);
            if (!relay) {
                return pairingCode({ serverOrigin, ticket, nonce, expiresAt, policyHash: hash, kitPublicKey: kit.publicKey });
            }
            const found = store.lookup(ticket);
            const made = pairingCodeV2({
                serverOrigin: relay.origin, basePath: relay.id, transport: 'relay', ticket, nonce, expiresAt,
                policyHash: hash, kitPublicKey: kit.publicKey,
            });
            if (found && !found.binding && found.state === 'issued') {
                store.setBinding(ticket, made.binding);
                // The same bytes handlePolicy serves. The pump registers them now and retries until the Relay confirms.
                pump.issued({ ticket, expiresAt, policyBody: JSON.stringify({ ...policy, policy_hash: hash }) });
                pump.round().catch(() => log('rongroi relay: round failed'));
            }
            return made.code;
        }

        // Forgetting a relay ticket (case deleted, key rotated) also deletes what the Relay holds for it.
        if (relay) {
            const forget = store.forget.bind(store);
            store.forget = (ticket) => {
                const found = store.lookup(ticket);
                if (found && found.binding) {
                    pump.forget(ticket);
                    relay.remove(ticket).catch(() => {});
                }
                return forget(ticket);
            };
        }

        function isStaff(src) {
            return nativeBool(IsPlayerAceAllowed(src, STAFF_ACE));
        }

        function getPlayer(src) {
            const id = Number(src);
            if (!Number.isSafeInteger(id) || id <= 0) return null;
            const identifier = GetPlayerIdentifierByType(id, 'license');
            const endpoint = GetPlayerEndpoint(id);
            if (typeof identifier !== 'string' || identifier.length === 0) return null;
            return { identifier, endpoint: typeof endpoint === 'string' ? endpoint : '' };
        }

        function send(src, event, payload) {
            emitNet(event, src, payload);
        }

        const panel = createPanel({
            settings,
            storage,
            store,
            kit,
            now: Date.now,
            isStaff,
            getPlayer,
            send,
            randomBytes: crypto.randomBytes,
            rotateKitKey: () => rotateKitKey(kvp),
            storageWarning,
            makeCode,
            emit: (name, ...args) => emit(name, ...args),
        });

        // One case every 250 ms: a storage write blocks the tick, and Enhanced's writes are the slowest
        // (ADR 0001, section 4). A second sweep waits for the running one.
        let retentionRunning = false;

        function runRetention() {
            if (retentionRunning) return;
            retentionRunning = true;
            let due;
            try {
                const days = clampDays(settings.get().retentionDays);
                due = dueCases(storage.entries(), Date.now(), days);
            } catch {
                retentionRunning = false;
                log('retention scan failed');
                return;
            }
            let index = 0;
            let removed = 0;
            function removeNext() {
                if (index >= due.length) {
                    retentionRunning = false;
                    if (removed > 0) log(`retention removed ${removed} cases`);
                    return;
                }
                const caseId = due[index];
                index += 1;
                try {
                    if (panel.deleteCaseAndForget(caseId)) removed += 1;
                } catch {
                    log('retention failed to remove one case');
                }
                setTimeout(removeNext, 250);
            }
            removeNext();
        }

        runRetention();
        setInterval(runRetention, 3600000);

        const handler = createHandler({ store, kit, now: Date.now, onReport, log });
        // makeCode (above) can run before this line only through api calls, which start after startup.
        pump = relay ? createRelayPump({ relay, store, ingest: handler.ingestRelay, graceMs: RELAY_GRACE_MS, log }) : null;

        const openCase = createOpenCase({ storage, store, makeCode });

        function getCase(caseId) {
            if (typeof caseId !== 'string' || caseId.length === 0) return null;
            return storage.getCase(caseId);
        }

        function listCases() {
            return storage.entries();
        }

        function deleteCase(caseId) {
            if (typeof caseId !== 'string' || caseId.length === 0) return false;
            return panel.deleteCaseAndForget(caseId);
        }

        function deletePlayerData(identifier) {
            if (typeof identifier !== 'string' || identifier.length === 0) return 0;
            const deleted = panel.deletePlayerDataAndForget(identifier);
            return Array.isArray(deleted) ? deleted.length : 0;
        }

        function getPairingCode(caseId) {
            if (typeof caseId !== 'string' || caseId.length === 0) return null;
            const data = storage.getCase(caseId);
            if (!isObject(data) || typeof data.ticket !== 'string') return null;
            const found = store.lookup(data.ticket);
            if (!isObject(found) || (found.state !== 'issued' && found.state !== 'uploading')) return null;
            if (!Number.isSafeInteger(data.expiresAt)) return null;
            let serverOrigin = data.serverOrigin;
            if (typeof serverOrigin !== 'string' || serverOrigin.length === 0) {
                let values;
                try { values = settings.get(); } catch { return null; }
                serverOrigin = values.publicOrigin;
            }
            if (typeof serverOrigin !== 'string' || serverOrigin.length === 0) return null;
            const policy = isObject(found.policy) ? found.policy : data.policy;
            if (!isObject(policy)) return null;
            try {
                return makeCode({
                    serverOrigin,
                    ticket: data.ticket,
                    nonce: found.nonce,
                    expiresAt: data.expiresAt,
                    policy,
                });
            } catch {
                return null;
            }
        }

        // A fixed 10 s guard per source in front of the panel's own per-kind limits. Every handler below
        // still checks the ACE, or the player's own open case, inside panel.js.
        const netWindows = new Map();
        function pruneNetWindows(at) {
            if (netWindows.size <= NET_WINDOW_MAX) return;
            for (const [key, window] of netWindows) {
                if (!isObject(window) || at >= window.end) netWindows.delete(key);
            }
        }
        function rateLimit(src) {
            const key = String(src);
            const at = Date.now();
            let window = netWindows.get(key);
            if (!window || at >= window.end) {
                window = { end: at + NET_WINDOW_MS, count: 0 };
                netWindows.set(key, window);
            }
            window.count += 1;
            pruneNetWindows(at);
            return window.count <= NET_LIMIT;
        }

        onNet('nakara_rongroi:requestCode', () => {
            const src = source;
            if (!rateLimit(src)) return;
            panel.requestCode(src);
        });
        onNet('nakara_rongroi:panel:open', () => {
            const src = source;
            if (!rateLimit(src)) return;
            panel.panelOpen(src);
        });
        onNet('nakara_rongroi:panel:case', (payload) => {
            const src = source;
            if (!rateLimit(src)) return;
            panel.panelCase(src, asCaseId(payload));
        });
        onNet('nakara_rongroi:panel:openCase', (payload) => {
            const src = source;
            if (!rateLimit(src)) return;
            panel.panelOpenCase(src, asTarget(payload));
        });
        onNet('nakara_rongroi:settings:save', (payload) => {
            const src = source;
            if (!rateLimit(src)) return;
            panel.saveSettings(src, asSettingsPatch(payload));
        });
        onNet('nakara_rongroi:settings:open', (payload) => {
            const src = source;
            if (!rateLimit(src)) return;
            panel.settingsOpen(src, asScreen(payload));
        });
        onNet('nakara_rongroi:settings:rotateKey', () => {
            const src = source;
            if (!rateLimit(src)) return;
            panel.rotateKey(src);
        });
        onNet('nakara_rongroi:case:delete', (payload) => {
            const src = source;
            if (!rateLimit(src)) return;
            panel.deleteCase(src, asCaseId(payload));
        });
        onNet('nakara_rongroi:player:delete', (payload) => {
            const src = source;
            if (!rateLimit(src)) return;
            panel.deletePlayer(src, asIdentifier(payload));
        });
        onNet('nakara_rongroi:panel:forgetMissing', () => {
            const src = source;
            if (!rateLimit(src)) return;
            panel.forgetMissingReports(src);
        });

        on('playerDropped', () => {
            const src = source;
            panel.playerDropped(src);
        });

        async function runDoctor() {
            const line = (ok, text) => console.log(`nakara_rongroi doctor: ${ok ? 'ok  ' : 'FAIL'} ${text}`);
            line(true, `edition ${edition}, storage ${edition === 'enhanced' ? 'files in cache/rongroi-reports' : 'KVP'}`);
            const values = settings.get();
            line(typeof values.publicOrigin === 'string' && values.publicOrigin.length > 0,
                `public origin ${values.publicOrigin || '(not set)'}${values.fromServerCfg.length ? ' (from server.cfg)' : ''}`);
            line(typeof values.serverName === 'string' && values.serverName.length > 0,
                `server name ${!values.serverName ? '(not set: Policy screen, or rongroi_server_name in server.cfg)'
                    : values.serverNameFrom === 'sv_projectName'
                        ? 'from sv_projectName (set rongroi_server_name to pin it: the policy hash follows the name)'
                        : `from ${values.serverNameFrom}`}`);
            if (edition === 'enhanced' && marker) {
                const check = storage.checkIntegrity();
                line(!(check.expected > check.found), `stored reports: expected ${check.expected}, found ${check.found}`);
            }
            if (!relay) {
                line(relayParsed.reason === 'off', relayParsed.reason === 'off' ? 'relay not configured (direct uploads)' : `relay: ${relayParsed.reason}`);
                if (relayParsed.reason === 'off') {
                    console.log('nakara_rongroi doctor: note this server cannot test reachability from outside its own network');
                }
                return;
            }
            const h = await relay.health();
            line(h.ok && h.server === relay.id, `relay ${relay.origin} answers ${h.status}${h.server ? `, key is for ${h.server}` : ''}`);
            console.log('nakara_rongroi doctor: relay key is set (value not shown)');
        }

        RegisterCommand('rongroi', (src, args) => {
            if (src === 0 && Array.isArray(args) && args[0] === 'doctor') {
                runDoctor().catch(() => console.log('nakara_rongroi doctor: FAIL could not finish'));
                return;
            }
            if (typeof src !== 'number' || !Number.isInteger(src) || src <= 0) return;
            if (isStaff(src)) {
                panel.panelOpen(src);
                return;
            }
            panel.requestCode(src);
        }, false);

        exports('api', (version) => (version === 1 ? {
            openCase,
            getCase,
            listCases,
            deleteCase,
            deletePlayerData,
            getPairingCode,
        } : null));
        exports('requestCheck', (src, reason, policy) => {
            const valid = typeof src === 'number' || (typeof src === 'string' && /^[0-9]+$/.test(src));
            if (!valid) return { ok: false, code: 'no-player' };
            try {
                return panel.requestCheck({
                    target: Number(src),
                    reason,
                    policy,
                    openedBy: GetInvokingResource() || 'unknown',
                });
            } catch {
                return { ok: false, code: 'case-not-opened' };
            }
        });
        SetHttpHandler(handler);
        setInterval(() => handler.sweep(), 10000);

        if (relay) {
            setInterval(() => { pump.round().catch(() => log('rongroi relay: round failed')); }, RELAY_PULL_MS);
        }
    } catch {
        console.log('nakara_rongroi: startup failed');
    }
})();

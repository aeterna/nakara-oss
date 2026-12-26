# Changelog

All notable changes to `nakara_rongroi` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## Unreleased

### Added

- A received case says above the report that only FiveM's game files were checked, so "Not found" is not read as
  covering another game. A closed note below it says SixM and GTA VI are in our lab, for study only.

## [0.3.0] - 2026-12-09

Other server resources, such as a runtime anticheat, can now ask for a PC check (README, "Bridge for other server resources"). The
player still pairs and agrees in Rongroi Connect every time, and nothing bans, kicks or scores anyone. Envelopes and
pairing codes are unchanged, so Connect 0.2.0 and later keep working. Tested in game on FXServer Legacy and Enhanced
(b182) with Connect and the 0.17.0 scanner, 2026-12-08.

### Added

- `exports.nakara_rongroi:requestCheck(src, reason, policy?)` opens a case for a player and shows them their pairing
  code. It returns `{ ok = true, caseId, expiresAt }` or `{ ok = false, code }` with `no-player`, `case-open`,
  `bad-reason`, `bad-policy`, `rate-limited`, `not-configured` or `case-not-opened`. At most 5 calls per resource in
  10 seconds; a player with an open case is refused, not replaced. `policy` goes through the same checks as the
  Policy screen, and the server name always comes from the saved settings or `server.cfg`, never from the caller.
- Server-local events `nakara_rongroi:caseOpened(caseId, info)` (from the staff panel and from `requestCheck`) and
  `nakara_rongroi:caseSubmitted(caseId, summary)`; `summary` holds counts only (`found`, `notFound`, `unmeasured`,
  `declined`, `submittedAt`).
- The case list and case view show why a case was opened (`reason`, cut to 80 characters in the list) and who opened
  it; a case opened by a resource shows "Resource: <name>".
- Policy share code: the Policy screen shows an `rrp1.` code of the scan profile, collectors and elevation, without the
  server name. Pasting a code fills the form; staff still press Save. A code that is malformed, too long or names an
  unknown profile is refused with a message.
- `docs/with-a-runtime-anticheat.md`: calling `requestCheck` from an anticheat's flag event and following the case
  events, with what not to do with the counts.

### Fixed

- A ticket's `ttlMs` above one hour is refused, the same limit as the panel (60 s to 1 h).
- When making the pairing code or storing the case fails, `openCase` leaves no case and no Relay registration behind,
  so the same case id can be opened again.

## [0.2.0] - 2026-11-22

Easy adoption (aeterna-rongroi ADR 0097, Kit ADR 0001 section 14). A Kit with no relay convars still issues `rr1.`
codes, so players on Rongroi Connect 0.1.x keep working; the relay transport needs Connect 0.2.0 or later.

### Added

- Settings from `server.cfg`, all server-only (`set`, never `setr`): `rongroi_public_origin`, `rongroi_relay_url`,
  `rongroi_relay_id`, `rongroi_relay_key` and `rongroi_server_name` (else `sv_projectName`). The panel shows a value
  that comes from `server.cfg` read-only; the relay key shows only "set".
- Relay transport: with the three relay convars set the Kit issues `rr2.` codes bound to the Relay, registers each
  ticket with its exact policy bytes, pulls the encrypted envelopes Connect stored there, verifies them itself and
  posts a result per envelope. Lost requests, a restarted Relay and an unreachable Relay are retried; deleting a case
  also deletes what the Relay holds for it. The Kit needs no inbound port in this mode.
- Envelope v2 (`"v":2`), bound to the pairing code through the AEAD's associated data (base path, policy hash, server
  origin, ticket, transport); `rr1.` codes accept only v1 and `rr2.` codes only v2. Shared vectors in
  `test-vectors/envelope-v2.json`.
- `rongroi doctor` (server console): edition and storage, public origin, server name, relay reachability and key,
  stored-report check. It never prints the relay key.
- Enhanced keeps a stored-report count in KVP (`rongroi:filestore:entries`). At start-up the Kit logs one line when
  reports are missing, for example after the folder was replaced without `cache/`, and the staff panel shows a
  banner with a button that removes the missing entries (`nakara_rongroi:panel:forgetMissing`).

### Fixed

- A fresh install can open a case with no panel step: the server name comes from the Policy screen, else
  `rongroi_server_name`, else `sv_projectName`. The "set the server name" message now says where (the Policy screen;
  the Settings screen has no such field), and `rongroi doctor` checks it.
- Relay requests go through Node's `https.request`, not `fetch()`: on FXServer every `fetch()` POST with a body logged
  `Unhandled promise rejection ... Reader released` although it succeeded (measured on a test server, 2026-11-22).
- The missing-reports warning counts only lost index entries, not case files that read null. A later write keeps a
  start-up loss in the stored count until staff remove the missing entries.

## [0.1.0] - 2026-11-17

### Added

- Envelope v1 crypto in `server/js/envelope.js` (X25519, HKDF-SHA256, AES-256-GCM; Node `crypto` only) and
  the shared test-vector file `test-vectors/envelope-v1.json`.
- Start-up self-test (`server/js/selftest.js`) that checks the vectors once and prints one line.
- Single-use tickets, the Kit key pair and the `rr1.` pairing code.
- HTTP handler: policy read, direct and chunked report upload, rate limits, wired into FXServer.
- `exports.nakara_rongroi:api(1)`: `openCase`, `getCase`, `listCases`, `deleteCase`, `deletePlayerData` and
  `getPairingCode`.
- Report storage: KVP on Legacy, two-slot files in `cache/rongroi-reports/` on Enhanced.
- Retention sweep at start and hourly, 1 to 365 days, default 30.
- `oss.json` capabilities: `httpHandlers`, the `gamename` convar read, `files.write`, the `rongroi` command,
  the server/client net events and NUI.
- Staff panel and settings wiring in `server/js/main.js`: the `/rongroi` command, the eight client-to-server
  net events and the three server-to-client replies, with every handler going through `server/js/panel.js`.
- Client shell forwards the panel NUI callbacks (`openCase`, `selectCase`, `saveSettings`, `savePolicy`,
  `deleteCase`) to their server events; `fxmanifest.lua` declares the NUI page.

### Changed

- Retention deletes through the panel's `deleteCaseAndForget`, so a removed case's ticket is forgotten too.
- Key rotation is wired to the resource KVP adapter.

### Fixed

- Start-up self-test now loads `envelope.js` on FXServer, whose `require()` resolves against the resource root
  rather than the requiring file, and `envelope.js` no longer assumes a CommonJS `module` when loaded as a
  `server_script`.

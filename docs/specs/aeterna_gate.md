# aeterna_gate

Written by: Claude Code subagent (general-purpose) for Claude Code - Claude Opus 5.5 · status: draft, 2026-12-05

- Package: `packages/gate` · resource `aeterna_gate` · version 0.1.0 (pilot tag `0.1.0-pilot.1`) · Starter Kit 0.3 ·
  status spec
- Depends on: `aeterna_core` (validation, ACE, locale, logging, self-tests), `nakara_tickets` (`registerAction`,
  `sendEvents`) — [ADR 0006](../adr/0006-kit-0-3-framework-bridge-and-pilot.md) decisions 4, 5, 7, 8 and 9;
  Tickets side: [ADR 0003](../adr/0003-nakara-tickets.md), ADR 0006 decision 6 (one migration `0002_kit03`)
- Events: [`docs/contracts/events.md`](../contracts/events.md)

## Purpose and limits

A whitelist driven by a Discord application. A player applies on the Tickets web app (logged in with Discord), staff
review the application there, and an approval travels down to the game server, which lets that player connect.

- **Connect-time check.** On `playerConnecting` the server defers the connection and checks the player's identifiers
  against the approved list kept in this resource's **server-side KVP** (players cannot edit it, ADR 0006 decision 8).
- **Link-code fallback.** A player whose FiveM client reports no Discord identifier (Discord not running, or not
  linked) gets a short code on the connect screen. They enter it on the application page; when staff approve, the
  approval covers that FiveM license.
- **Safe default.** Gate does nothing until the owner pairs Tickets and sets `aeterna_gate_enabled true` (ADR 0006
  decision 9). With Gate on and Tickets unreachable, approved players still connect (the list is local); new
  applicants cannot get a code delivered until Tickets is back.

Not in 0.1: queues or priority slots, role-based access read live from Discord, age verification beyond the
applicant's own answer, interviews in voice, automatic approval rules, more than one game server per Tickets guild's
Gate settings.

## Install

```cfg
ensure aeterna_core
ensure nakara_tickets          # paired with `nakara_tickets pair <code>` first (ADR 0003)
ensure aeterna_gate
set aeterna_gate_enabled true
set aeterna_gate_apply_url "https://tickets.example.com/apply/<guildId>"
add_ace group.admin aeterna.gate.admin allow
```

`nakara_tickets` `config.json` must list `aeterna_gate` in its `sendEvents` allowlist (default
`["aeterna_pulse", "aeterna_gate"]`, ADR 0006 decision 7).

## Configuration

Convars (server only, `set`):

| Convar | Default | Meaning |
| --- | --- | --- |
| `aeterna_gate_enabled` | `false` | `true` turns the connect-time check on. `false`: every player connects; approvals arriving from Tickets are still stored |
| `aeterna_gate_apply_url` | empty | Shown on the connect screen to players who are not approved. Must start with `https://`; any other value is ignored with one `warn` and the screen shows the locale line without a link |

`config.lua` (shipped):

| Key | Default | Meaning |
| --- | --- | --- |
| `Config.identifiers` | `{ 'discord', 'license' }` | Identifier types that can be approved, in the order they are checked |
| `Config.linkCode.length` | `8` | Characters in a link code. 6–12 |
| `Config.linkCode.alphabet` | `'23456789ABCDEFGHJKMNPQRSTUVWXYZ'` | No `0`/`O`, `1`/`I`/`L` |
| `Config.linkCode.ttlHours` | `72` | How long the game server remembers which license a code belongs to. An approval for an older code fails with `link_expired` |
| `Config.linkCode.perLicense` | `1` | Live codes per license; connecting again shows the same code until it expires |
| `Config.deferTimeoutMs` | `5000` | The check finishes within this time; on timeout the player is refused with `gate.error.timeout` (fail closed) |
| `Config.maxApproved` | `20000` | Approved identifiers kept; an approval past this is refused with one `error`. Server KVP key-count and value-size limits are measured in lane G (decided 2026-12-05, Orchestrator); the default follows that measurement |
| `Config.revokeDropsOnline` | `false` | `true`: a revoke drops an online player whose last approved identifier was removed, with `gate.revoked_online`. Default off (decided 2026-12-05, Orchestrator) |

## Connect-time check

On `playerConnecting(name, setKickReason, deferrals)` when `aeterna_gate_enabled` is `true`:

1. `deferrals.defer()`, then `Wait(0)`, then `deferrals.update(t('gate.checking'))`.
2. Read the player's identifiers with `GetPlayerIdentifiers(source)`. Keep only the types in `Config.identifiers`.
3. If any kept identifier has a KVP record `aeterna_gate:allow:v1:<identifier>` → `deferrals.done()`.
4. If the player has ACE `aeterna.gate.bypass` → `deferrals.done()` and one `info`. Whether `IsPlayerAceAllowed`
   answers for a player still in `playerConnecting` (identifier principals) is measured in lane G (decided 2026-12-05, Orchestrator); if it
   does not, the bypass step is removed and the README says to approve staff with `aeterna_gate_approve`.
5. Not approved, with a `discord:` identifier → `deferrals.done(t('gate.not_approved', { url }))`.
6. Not approved, with no `discord:` identifier → issue or reuse a link code (§ Link code), send it to Tickets, and
   `deferrals.done(t('gate.link_code', { code, url }))`. The code is shown in groups of four (`ABCD-EFGH`).
7. Any error or `Config.deferTimeoutMs` passed → `deferrals.done(t('gate.error.timeout'))`. Gate fails closed while
   enabled.

The check reads KVP only; it never waits for Tickets. Rate: one check per connection; a player who reconnects more
than 6 times in 60 s (per license, default, owner-editable) is refused with `gate.error.slow` without a new code.

## Link code

- Issued only to a connecting player with no `discord:` identifier. Generated with a cryptographic random source
  (Node `crypto.randomInt` in this resource's small JS helper `server/crypto.js`; Lua's `math.random` is not used for
  codes).
- Stored in server KVP: `aeterna_gate:link:v1:<CODE>` → `{ license, name, exp }` where `license` is the raw
  `license:` identifier (it stays on this server) and `name` is the FiveM player name cut to 32.
- Sent up once with `exports.nakara_tickets:sendEvents('gate', events)`, per the event contract:

  ```lua
  { { type = 'link_code', code = 'ABCDEFGH', player = <sha256hex>, name = <string ≤ 32>, at = unix } }
  ```

  `player` = SHA-256 hex of `<gate salt> .. ':' .. <license identifier>`. The gate salt is 32 random bytes created on
  first start and kept in KVP `aeterna_gate:salt:v1`; it is never logged or sent. Gate and Pulse keep separate
  salts; a Gate hash and a Pulse hash of the same player differ and nothing joins them in 0.1 (decided 2026-12-05, Orchestrator).
- A `sendEvents` failure (not paired, not started, allowlist, network) is logged once per code at `warn` and retried
  on the player's next connection while the code is live. The player still sees the code.
- Expired codes are deleted by a sweep every 10 minutes.

## Approving and revoking

### Actions from Tickets

Registered on start (and again when `nakara_tickets` restarts):

```lua
exports.nakara_tickets:registerAction('gate.approve', schema, handler)
exports.nakara_tickets:registerAction('gate.revoke',  schema, handler)
```

`schema` for both, re-checked by this package with `AeternaCore.validate` inside the handler (the bridge stores the
schema but does not apply it to custom actions today, `packages/tickets/server/js/actions.js`):

```lua
{ type = 'table', fields = {
    identifier = { type = 'string', maxLen = 80,
                   pattern = '^[%l]+:[%w%-]+$' },   -- 'discord:<snowflake>', 'license:<hex>' or 'link:<CODE>'
}, extra = false }
```

| Action | Payload | Effect | Result |
| --- | --- | --- | --- |
| `gate.approve` | `{ identifier }` | `discord:` and `license:` are stored as given. `link:<CODE>` is resolved through `aeterna_gate:link:v1:<CODE>` to its license, the license is stored, and the link record is deleted | `{ ok = true, code = 'done', data = { stored = 'discord' \| 'license', identifier = <the identifier stored> } }` (decided 2026-12-05, Orchestrator); errors `bad_identifier`, `link_expired`, `full` |
| `gate.revoke` | `{ identifier }` | Deletes the record. `link:<CODE>` is not accepted for revoke (Tickets sends the resolved identifier it got back in the approve result's `data`, see Tickets side) | `{ ok = true, code = 'done', data = { removed = boolean } }` |

Revoking does not drop a player who is online unless the owner sets `Config.revokeDropsOnline = true` (default
`false`) (decided 2026-12-05, Orchestrator); then a player whose last approved identifier was removed is dropped with `gate.revoked_online`.

Note: `registerAction` takes a function reference across resources. The specs README says resources never pass
functions to each other; `nakara_tickets` predates that rule and ADR 0006 decision 7 names this export, so this is the
one place a kit package passes a handler to another resource.

### Console

- `aeterna_gate_approve <identifier>` — console or ACE `aeterna.gate.admin`; same validation as the action.
- `aeterna_gate_revoke <identifier>` — same.
- `aeterna_gate_check <identifier>` — prints whether it is approved, by whom and when.

### Events

Server-local, `TriggerEvent` (never net events), per the event contract:

| Event | Payload |
| --- | --- |
| `aeterna_gate:approved` | `{ identifier = <stored identifier>, by = 'tickets' \| 'console', at = unix }` (no player source: the player may be offline) |
| `aeterna_gate:revoked` | `{ identifier, at = unix }` |

Gate does not listen to `aeterna_core:fw:playerLoaded`: the check happens before a player loads (decided 2026-12-05, Orchestrator).

## Exports (server)

| Export | Returns | Notes |
| --- | --- | --- |
| `isApproved(identifier)` | boolean | |
| `approvedFor(src)` | identifier or nil | The first approved identifier of a connected player |

## Events (network)

None. Gate has no client scripts.

## NUI messages

None. The connect screen uses plain deferral text (`deferrals.update` / `deferrals.done`) in 0.1 (decided 2026-12-05, Orchestrator). An adaptive
card (`deferrals.presentCard`) is not used.

## Storage

Server-side resource KVP of `aeterna_gate`, values in JSON:

| Key | Value |
| --- | --- |
| `aeterna_gate:allow:v1:<identifier>` | `{ by = 'tickets' \| 'console', at = unix }` |
| `aeterna_gate:link:v1:<CODE>` | `{ license, name, exp }` |
| `aeterna_gate:linkof:v1:<license>` | `<CODE>` (reuse of a live code) |
| `aeterna_gate:salt:v1` | hex string; never printed |

No database tables (ADR 0006 decision 8).

## Locale keys

`gate.checking`, `gate.not_approved` (`{url}`), `gate.link_code` (`{code}`, `{url}`), `gate.error.timeout`,
`gate.error.slow`, `gate.revoked_online`, `gate.admin.usage`, `gate.admin.approved`, `gate.admin.revoked`, `gate.admin.check`,
`gate.admin.bad_identifier`.

## `oss.json` capabilities

```json
{ "http": [], "commands": [],
  "registeredCommands": ["aeterna_gate_approve", "aeterna_gate_revoke", "aeterna_gate_check"],
  "convars": { "read": ["aeterna_gate_enabled", "aeterna_gate_apply_url"], "write": [] },
  "netEvents": { "server": [], "client": [] },
  "nui": false, "db": { "tables": [], "ddl": false }, "files": { "write": [] } }
```

No HTTP of its own: data goes up only through `exports.nakara_tickets:sendEvents`. `server/crypto.js` uses Node's
`crypto` module (as `nakara_tickets`' `signer.js` does); it is not on the scanner's `host-access` list.

## Tests

busted and `node --test`:

1. Check order: approved `discord:` → done; approved `license:` only → done; not approved with Discord → refused with
   the URL; no Discord → link code; Gate disabled → every player passes.
2. Fail closed: a fake KVP error and a timeout refuse with `gate.error.timeout`.
3. Link code: length and alphabet; reuse while live; a new code after expiry; the sweep deletes expired codes.
4. `gate.approve`: `discord:` stored; `link:` resolved to the license and the link deleted; an expired link →
   `link_expired`; a bad identifier (`discord:abc def`, 81 chars, `LINK:x`) → `bad_identifier`; `maxApproved` →
   `full`.
5. `gate.revoke` removes; `link:` refused.
6. Events: `approved` with `by = 'tickets'` from the action and `'console'` from the command; `revoked` once.
7. Salt and hash: the salt is created once and reused; the hash is 64 lowercase hex; the salt never appears in any log
   line (log capture).
8. `sendEvents` payload matches the contract and is called once per new code.
9. Reconnect limit: the 7th connection in 60 s is refused without a new code.

Smoke (kit-test Qbox server with a paired Tickets test stack):

1. Gate off: anyone connects. Gate on: an unapproved account with Discord is refused with the URL.
2. Apply on the web, staff approve, the action arrives; reconnect connects.
3. Discord closed: the connect screen shows a code; enter it on the application page; approve; reconnect with Discord
   still closed connects.
4. Revoke on the web; reconnect is refused.
5. Stop Tickets: an approved player still connects; an unapproved one still sees a code.

## Self-tests (0.3)

| name | kind | players | destructive | expect (eye) | skip-when |
| --- | --- | --- | --- | --- | --- |
| `aeterna_gate.config` | headless | 1 | n | — | — |
| `aeterna_gate.check_logic` | headless | 1 | n | — | — |
| `aeterna_gate.kvp_roundtrip` | mock | 1 | n | — | — |
| `aeterna_gate.link_code` | mock | 1 | n | — | — |
| `aeterna_gate.actions_registered` | headless | 1 | n | — | `nakara_tickets` not started (`skipWhen.resources`) |

`kvp_roundtrip` approves and revokes the fake identifier `test:a` (accepted only inside the test) and deletes its keys
before reporting `restored = true`. `link_code` issues a code for a fake license and deletes it; it does not call
`sendEvents`. `actions_registered` checks that `exports.nakara_tickets:listActions()` contains `gate.approve` and
`gate.revoke`, and reports `isPaired()` in its detail (`listActions()` and `isPaired()` are added to `nakara_tickets` in
W0d (decided 2026-12-05, Orchestrator)). Gate disabled is not a SKIP: the logic tests still run.

## Tickets side

All Tickets changes for Gate go into the single migration `0002_kit03`, the single route mount in `routes/index.ts`,
the single `apps/web/src/i18n.ts` key addition and the single `openapi.yaml` change, made in W0 before the feature
lanes (ADR 0006 decision 6). The Gate lane then writes only its own route, query and page files.

### Tables (migration `0002_kit03`)

| Table | Columns | Notes |
| --- | --- | --- |
| `gate_settings` | `guild_id` text PK → `guilds` (cascade) · `enabled` boolean default false · `server_id` uuid → `game_servers` (set null) · `consent_text` text not null · `consent_version` integer default 1 · `questions` jsonb (≤ 10 `{ id, label, kind: 'short' \| 'long' \| 'choice', options?, required }`) · `apply_open` boolean default true · `updated_at` | One row per guild; `consent_version` goes up when staff change `consent_text` |
| `gate_applications` | `id` uuid PK · `guild_id` text · `user_id` text (Discord applicant) · `status` enum `gate_status` (`pending`, `approved`, `rejected`, `revoked`, `withdrawn`) · `answers_enc` bytea (sealed like `messages.content_enc`) · `consent_version` integer · `consent_at` timestamptz · `under_20` boolean · `guardian_enc` bytea null (sealed `{ name, relation }`) · `guardian_consent_at` timestamptz null · `link_code_id` uuid null → `gate_link_codes` (set null) · `approved_identifiers` jsonb default `[]` (identifiers the game server confirmed) · `reviewed_by` text null · `reviewed_at` null · `review_note_enc` bytea null · `created_at` · `updated_at` | Unique partial index `(guild_id, user_id)` where `status = 'pending'`; index `(guild_id, status, created_at)` |
| `gate_link_codes` | `id` uuid PK · `guild_id` text · `server_id` uuid → `game_servers` (cascade) · `code_hash` text (SHA-256 of the code) · `player_hash` text · `name` text · `created_at` · `expires_at` (created + 30 min for linking) · `used_by` text null · `used_at` null | Unique `(server_id, code_hash)`; the raw code is never stored |
| `gate_consents` | `id` uuid PK · `guild_id` text · `application_id` uuid → `gate_applications` (cascade) · `consent_version` integer · `consented_at` timestamptz · `guardian` boolean | One row per consent given (§ Consent records) |
| `game_actions` (change) | `ticket_id` becomes nullable; new `application_id` uuid null → `gate_applications` (set null); check constraint: `ticket_id` is set, or `action` is `gate.approve`/`gate.revoke` (never both ids set) | Today `ticket_id` is `NOT NULL` (`tickets/packages/db/src/schema.ts`), so a Gate action has no row to point at. Migration `0002_kit03` makes `ticket_id` nullable, adds `application_id`, and adds a CHECK: `ticket_id` set, or a `gate.*` action, never both ids (decided 2026-12-05, Orchestrator; a gate action keeps its identifier in its payload, so it still works after its application is deleted) |

Encryption uses the existing `sealBytes` with `TICKETS_DATA_KEY`, like ticket messages.

### Bridge

`POST /bridge/v1/events` (ADR 0006 decision 7) with `kind = 'gate'`: each event must be
`{ type: 'link_code', code: /^[2-9A-HJ-NP-Z]{6,12}$/, player: /^[0-9a-f]{64}$/, name: string ≤ 32, at: integer }`.
The server inserts a `gate_link_codes` row with `code_hash = sha256(code)` for the authenticated game server's guild.
A batch with any invalid event is refused whole (400). Rate limit per game server as for every event batch.

### Routes

Applicant routes need `requireUser` (Discord login). Staff routes need `requireStaff` for the guild.

| Method and path | Who | Body / query | Result |
| --- | --- | --- | --- |
| `GET /api/v1/guilds/:guildId/gate/form` | user | — | `{ open, consentText, consentVersion, questions, mine: { id, status } \| null }`; 404 when Gate is not enabled for the guild |
| `POST /api/v1/guilds/:guildId/gate/applications` | user | `{ answers: { [questionId]: string ≤ 1000 }, consent: true, consentVersion, under20: boolean, guardian?: { name: string ≤ 80, relation: string ≤ 40, consent: true } }` | 201 `{ id, status: 'pending' }`. 409 `already_pending`; 400 `consent_required`, `consent_outdated`, `guardian_required` (when `under20` and no guardian consent); 403 `blocked` (user in `blocks`); 429 after 3 per hour per user |
| `GET /api/v1/guilds/:guildId/gate/applications/me` | user | — | The user's applications (status, dates, no staff note) |
| `DELETE /api/v1/guilds/:guildId/gate/applications/me/:id` | user | — | Withdraw a pending application: status `withdrawn`, answers and guardian data deleted |
| `POST /api/v1/guilds/:guildId/gate/link` | user | `{ code: string }` | Hashes the code, finds an unused, unexpired `gate_link_codes` row of the guild's Gate server, marks it used by the user, sets `link_code_id` on the user's pending or approved application. If the application is already approved, queues `gate.approve { identifier: 'link:<code>' }` at once. 404 `code_not_found` (also for expired or used, so codes cannot be probed); 429 after 5 tries per 10 min per user |
| `GET /api/v1/guilds/:guildId/gate/applications` | staff | `?status=&cursor=` | Page of applications (no answers) |
| `GET /api/v1/guilds/:guildId/gate/applications/:id` | staff | — | One application with decrypted answers and guardian data; writes an `audit_log` row `gate.view` |
| `POST /api/v1/guilds/:guildId/gate/applications/:id/approve` | staff | `{ note?: string ≤ 500 }` | 409 `guardian_consent_required` when `under_20` and no guardian consent; 409 `no_server` when `gate_settings.server_id` is empty. Sets `approved`, queues `gate.approve` with `discord:<user_id>`, and also `link:<code>` when a link is set; audit row `gate.approve` |
| `POST /api/v1/guilds/:guildId/gate/applications/:id/reject` | staff | `{ note?: string ≤ 500 }` | Sets `rejected`; audit row |
| `POST /api/v1/guilds/:guildId/gate/applications/:id/revoke` | staff | `{ note?: string ≤ 500 }` | Sets `revoked`, queues `gate.revoke` for each entry of `approved_identifiers`; audit row |
| `GET` / `PUT /api/v1/guilds/:guildId/gate/settings` | staff | settings fields | Changing `consent_text` raises `consent_version`. Only **pending** applicants are asked again: their page shows the new text and a re-consent box, and approve returns 409 `consent_outdated` until they agree. Approved, rejected and revoked applications are not re-asked (decided 2026-12-05, Orchestrator) |
| `POST /api/v1/guilds/:guildId/gate/applications/me/:id/consent` | user | `{ consent: true, consentVersion }` | Re-consent on a pending application; stores the new `consent_version` and `consent_at` and keeps the earlier consent record (§ Consent records) |

When a `gate.approve` action result comes back `ok`, Tickets appends `data.identifier` (the identifier the game
server actually stored) to `approved_identifiers`, so a later revoke sends `discord:<id>` or `license:<hex>`, never
`link:<code>` (decided 2026-12-05, Orchestrator). The license value travels only between the game server and Tickets and is shown to staff
masked (`license:abcd…wxyz`).

Every new path goes into `openapi.yaml` once (W0).

### Consent text

`gate_settings.consent_text` is written by the owner. The web page shows it above the form and the applicant ticks one
box to agree; the record stores `consent_version` and `consent_at`. The under-20 question reads: "Are you under 20
years old?" (20 is the Thai age of majority, ADR 0006 decision 8). Yes → the guardian block appears (name, relation,
a box "My parent or guardian has agreed"). Staff cannot approve without it.

**Consent records.** Each consent (first and every re-consent) is kept in `gate_consents`: `application_id` →
`gate_applications` (cascade), `consent_version`, `consented_at`, `guardian` boolean. They are exported with the
application and deleted with it. The README links the privacy template the
owner fills in; **legal review of the template and the consent text has not been done** (ADR 0006 decision 8).

### Web pages

Under `apps/web/src/pages/` (keys added to `i18n.ts` once in W0, Thai and English):

- `GateApply.tsx` — the applicant page at `/apply/:guildId`: Discord login, consent text, questions, under-20 and
  guardian block, link-code box, status of the applicant's own applications, withdraw.
- `GateReview.tsx` — staff list with status filter, one application per view, approve / reject / revoke with a note,
  the guardian badge for under-20 applicants, the result of the last game action.
- `GateSettings` section in `Settings.tsx` — enable, target game server, consent text, questions.

Text from applicants is rendered as text, never as HTML.

### `deleteUserData` and `purgeExpired`

- `deleteUserData(userId)` (and the guild-scoped call) deletes the user's `gate_applications` rows (with their sealed
  answers, guardian data, notes and consent records) and clears `used_by` on their `gate_link_codes`. Before
  deleting, it queues `gate.revoke` for every entry of the user's `approved_identifiers`, so the game server's KVP no
  longer holds them (decided 2026-12-05, Orchestrator). `DeleteCounts` gains `gateApplications`.
  A queued revoke keeps working after the application row is deleted: the FK sets `application_id` to null and the
  CHECK allows a `gate.*` action with neither id, because the action carries the identifier in its payload (decided
  2026-12-05, Orchestrator).
- `purgeExpired(now)` deletes `gate_link_codes` past `expires_at` (unused) and used codes older than 7 days. Gate
  applications are kept until deleted (ADR 0006 decision 8), except `rejected` applications, which follow the guild's
  `retention_days` counted from `reviewed_at` (decided 2026-12-05, Orchestrator), and `withdrawn` applications, whose answers were deleted at
  withdrawal.
- `exportGuild` includes `gate_settings`, gate applications (decrypted answers, guardian data, status, review fields)
  and their consent records (decided 2026-12-05, Orchestrator).

## Support scope

- Tested on (pilot): FXServer Enhanced with the paired Tickets `0.2.0-pilot.1` stack. The check uses only
  `playerConnecting` deferrals and KVP, which exist on Legacy too; Legacy is listed as untested in the pilot table.
- Not supported: whitelists without Tickets; identifiers other than `discord` and `license`; more than one game server
  per guild for Gate.
- The package is MIT and contains no framework code.

## Done when

All busted and `node --test` cases pass, the Tickets vitest cases for the routes, the bridge event validation and the
privacy functions pass, `fivem-devkit safety` reports 0 errors and 0 over-declared items, `check-kit-graph` accepts
the edges to `aeterna_core` and `nakara_tickets`, the smoke steps pass, the self-tests report PASS, SKIP or MOCK, and
the owner has read the consent text and the privacy template.

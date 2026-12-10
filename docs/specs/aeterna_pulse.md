# aeterna_pulse

Written by: Claude Code subagent (general-purpose) for Claude Code - Claude Opus 5.5 · status: draft, 2026-12-05

- Package: `packages/pulse` · resource `aeterna_pulse` · version 0.1.0 (pilot tag `0.1.0-pilot.1`) · Starter Kit 0.3 ·
  status spec
- Depends on: `aeterna_core` (fw events, validation, logging, self-tests), `nakara_tickets` (`sendEvents`) —
  [ADR 0006](../adr/0006-kit-0-3-framework-bridge-and-pilot.md) decisions 4, 5, 7, 8 and 9
- Events: [`docs/contracts/events.md`](../contracts/events.md)

## Purpose and limits

Answers "do players come back?" for a server owner. The game server records play sessions as small events, replaces
the player's identity with a salted hash, and sends them in batches to the owner's Tickets instance, which computes
day-1 and day-7 retention and shows them on a page.

- **No raw identifiers leave the server.** Every event carries `player` = SHA-256 of the license identifier with a
  per-server salt that never leaves the game server (ADR 0006 decision 8).
- **Works on FXServer Legacy and Enhanced.** It uses only `playerJoining`/`playerDropped` (through core's fw events),
  `GetPlayerIdentifierByType`, server KVP, a resource export and Node's `crypto`. No Prometheus endpoint, no metrics
  convars, no HTTP handler, no build-specific native.
- **Safe default.** Nothing is recorded or sent until the owner pairs Tickets and sets `aeterna_pulse_enabled true`
  (ADR 0006 decision 9).

Not in 0.1: per-player profiles, live player counts (the Tickets heartbeat already carries online players),
playtime leaderboards, funnels beyond the first-hour steps, cohort exports, salt rotation.

## Install

```cfg
ensure aeterna_core
ensure nakara_tickets          # paired (ADR 0003)
ensure aeterna_pulse
set aeterna_pulse_enabled true
```

`nakara_tickets` `config.json` keeps `aeterna_pulse` in its `sendEvents` allowlist (the default).

## Configuration

Convars (server only, `set`):

| Convar | Default | Meaning |
| --- | --- | --- |
| `aeterna_pulse_enabled` | `false` | `true` starts recording and sending |

`config.lua` (shipped):

| Key | Default | Meaning |
| --- | --- | --- |
| `Config.flushSeconds` | `60` | Send a batch at least this often while events are waiting. 15–600 |
| `Config.batchMax` | `200` | Events per batch (the bridge's limit, ADR 0006 decision 7) |
| `Config.batchBytes` | `60000` | A batch is cut before its JSON passes this size (bridge limit 64 KB) |
| `Config.queueMax` | `2000` | Events kept in memory while Tickets is unreachable; the oldest leave first, with one `warn` per flush |
| `Config.minSessionSeconds` | `30` | A `leave` after a shorter session is still sent; the Tickets page ignores sessions under this for "median session" (it is passed in `data`) |
| `Config.firsthour` | `true` | Forward first-hour steps and finishes (§ Sources) |
| `Config.gate` | `true` | Forward Gate approvals (§ Sources) |
| `Config.guardCounts` | `true` | Forward Guard violation counts per check (§ Sources) |

## Identity and hashing

- `player` = lowercase hex of `SHA-256(salt .. ':' .. license)`, where `license` is
  `GetPlayerIdentifierByType(src, 'license')` (the full `license:<hex>` string). A player with no license identifier
  is not recorded (one `debug` line).
- The salt is 32 bytes from Node's `crypto.randomBytes`, created on the first start with Pulse enabled and stored in
  server KVP `aeterna_pulse:salt:v1` as hex. It is never logged, printed, sent, or included in a self-test report.
- Hashing runs in this resource's JS helper `server/crypto.js` (Node `crypto.createHash('sha256')`, as
  `nakara_tickets`' `signer.js` does), reached from the Lua side through a resource-local export.
- Pulse and Gate keep separate salts, so their hashes of the same player differ; nothing joins Gate and Pulse data
  in 0.1 (decided 2026-12-05, Orchestrator).
- The same player always gets the same hash on the same server, so Tickets can count returns. Two servers (different
  salts) give different hashes. Deleting the salt key makes every player look new.
- What the hash is and is not: Tickets cannot recover the license from it without the salt, which only the game server
  holds. The game server owner can recompute a hash from a license. It is pseudonymous data, not anonymous data; the
  README says so and links the privacy template (legal review not done, ADR 0006 decision 8).

## Events recorded

| `type` | When | `data` (≤ 1 KB) |
| --- | --- | --- |
| `join` | `aeterna_core:fw:playerLoaded` (core bus) — a character loaded, or `playerJoining` in standalone | `{ fw = 'qbx' \| 'esx' \| 'standalone' }` |
| `leave` | `aeterna_core:fw:playerUnloaded` — logout or drop, after a `join` of the same `src` | `{ seconds = integer }` session length |
| `firsthour_step` | server-local `aeterna_firsthour:stepDone` | `{ step, index, total }` |
| `firsthour_done` | server-local `aeterna_firsthour:finished` | `{ seconds }` |
| `gate_approved` | server-local `aeterna_gate:approved` | none; `player` = SHA-256 of Pulse's salt and the approved identifier (`license:` or `discord:`). Tickets uses it as a count of approvals per day only; a `discord:` hash never matches a session hash |
| `guard_count` | every `Config.flushSeconds`, per check with records in the window | `{ check = string, n = integer }`; aggregate: **no `player` field** (decided 2026-12-05, Orchestrator) |

Envelope per the event contract: `{ type, player = <sha256hex>, at = unix, data? }` for per-player types and
`{ type, at, data }` for the aggregate type `guard_count` (contract § Pulse event types). `at` is
`AeternaCore.time.now()` when the event happened, not when it was sent.

A server restart sends no `leave` for players who were online (FXServer fires no drop on a hard stop). Tickets closes
an open session at the next `join` of the same hash or after 12 hours, whichever is first, and does not count it in
median session length.

### Sources

Pulse 0.1 listens to all four sources: core's fw events (hard edge to `aeterna_core`) and the server-local events of
`aeterna_firsthour`, `aeterna_gate` and `aeterna_guard` along optional, local-events-only edges to those three
packages, added to ADR 0006 decision 5 and `check-kit-graph` (decided 2026-12-05, Orchestrator). Optional edges mean Pulse never calls their
exports or lists them as dependencies, and works with any of them absent. Guard records are only counted per check;
no record content is forwarded.

## Batching and sending

1. Events go into an in-memory queue.
2. Every `Config.flushSeconds`, or as soon as the queue holds `Config.batchMax` events, the oldest events are taken
   up to `Config.batchMax` and `Config.batchBytes`, and sent with
   `exports.nakara_tickets:sendEvents('pulse', batch)`.
3. Success → the events leave the queue. Failure (not paired, not started, not allowed, network, 4xx/5xx) → they stay
   at the front, and the next flush waits twice as long (up to 10 minutes). One `warn` per failure state change, not
   per attempt.
4. On `onResourceStop` of this resource, one last send is attempted without waiting for the result. Events still
   queued are lost; nothing is written to disk or KVP (the README says so).
5. A batch that Tickets refuses as invalid (400) is dropped with one `error` naming the first failing field, so a bad
   event cannot block the queue for good.

## Exports (server)

| Export | Returns | Notes |
| --- | --- | --- |
| `queued()` | integer | Events waiting |
| `lastSend()` | `{ at, ok, code }` or nil | For an owner's status panel. Never the salt, never hashes |

## Events (network)

None. Pulse has no client scripts.

## NUI messages

None.

## Commands

- `aeterna_pulse_status` — console or ACE `aeterna.pulse.admin`: enabled, queue length, last send time and result.
- `aeterna_pulse_hash <serverId | license identifier>` — console only (source 0): prints the Pulse hash of an online
  player or of a `license:` identifier, for an erasure request. Never prints the salt.

## Storage

Server-side resource KVP of `aeterna_pulse`:

| Key | Value |
| --- | --- |
| `aeterna_pulse:salt:v1` | 64 hex characters; never printed |

Open sessions (`src` → join time) live in memory only.

## Locale keys

`pulse.status.line`, `pulse.status.off`, `pulse.admin.usage`.

## `oss.json` capabilities

```json
{ "http": [], "commands": [], "registeredCommands": ["aeterna_pulse_status", "aeterna_pulse_hash"],
  "convars": { "read": ["aeterna_pulse_enabled"], "write": [] },
  "netEvents": { "server": [], "client": [] },
  "nui": false, "db": { "tables": [], "ddl": false }, "files": { "write": [] } }
```

No HTTP of its own (data goes through `nakara_tickets`), no file writes, no tables. The convar name contains none of
the words the `secret-convar` rule refuses.

## Tests

busted and `node --test`:

1. Hash: 64 lowercase hex; same license and salt → same hash; different salt → different hash; no license → no event.
2. Salt: created once with 32 bytes; reused after a restart (fake KVP); never in any log line (log capture).
3. Sessions: `join` then `leave` carries `seconds`; `leave` without `join` sends nothing; logout + load gives
   `leave` then `join`.
4. Batching: 450 events → batches of 200, 200, 50; a batch whose JSON would pass `Config.batchBytes` is cut earlier.
5. Failure: a failing `sendEvents` keeps the events and doubles the wait up to 10 minutes; success resets it;
   `Config.queueMax` drops the oldest with one `warn`; a 400 drops the batch with one `error`.
6. Disabled: no salt is created, nothing is queued.
7. Envelope: every event matches the contract (`type` enum, `player` hex on per-player types and absent on
   `guard_count`, `at` integer, `data` ≤ 1 KB).
9. `aeterna_pulse_hash` refuses any source but 0, prints the same hash the events carry, and never the salt.
8. Legacy: the resource uses no native outside the list in § Purpose (static check over the source: the spec greps for
   a fixed allow list of natives in `server/`).

Smoke (kit-test Qbox server, a paired Tickets test stack, and the ESX Legacy server; plus an FXServer Legacy build when
one is available):

1. Enable Pulse; join and leave twice; Tickets receives four events with the same `player` hash.
2. Stop Tickets for 3 minutes; join and leave; start Tickets; the queued events arrive.
3. The retention page shows the test day's cohort.
4. On FXServer Legacy: the same as step 1 (until a Legacy server exists, the README lists Legacy as untested).

## Self-tests (0.3)

| name | kind | players | destructive | expect (eye) | skip-when |
| --- | --- | --- | --- | --- | --- |
| `aeterna_pulse.hash` | headless | 1 | n | — | — |
| `aeterna_pulse.salt` | headless | 1 | n | — | — |
| `aeterna_pulse.batching` | headless | 1 | n | — | — |
| `aeterna_pulse.queue_bound` | mock | 1 | n | — | — |
| `aeterna_pulse.bridge` | headless | 1 | n | — | `nakara_tickets` not started (`skipWhen.resources`) |

`salt` checks that a salt exists when Pulse is enabled (SKIP with reason `pulse is off` when it is not), and reports
only "present, 64 hex"; the value never appears in the detail. `queue_bound` fills a separate test queue past
`Config.queueMax` and empties it (`restored = true`); the real queue is untouched. `bridge` sends nothing: it checks
that `exports.nakara_tickets:isPaired()` returns true (SKIP `tickets not paired` when false). `isPaired()` is added to
`nakara_tickets` in W0d (decided 2026-12-05, Orchestrator).

## Tickets side

Same rule as Gate: the tables go into `0002_kit03`, routes into the single mount, keys into `i18n.ts` once, paths into
`openapi.yaml` once (ADR 0006 decision 6).

### Tables (migration `0002_kit03`)

| Table | Columns | Notes |
| --- | --- | --- |
| `pulse_settings` | `guild_id` text PK → `guilds` (cascade) · `enabled` boolean default false · `retention_days` integer default 90 (7–365) · `tz_offset_minutes` integer default 420 · `min_cohort` integer default 5 · `updated_at` | `tz_offset_minutes` is the guild's timezone setting and decides the retention day boundary, default +07:00 (decided 2026-12-05, Orchestrator) |
| `pulse_events` | `id` bigserial PK · `guild_id` text · `server_id` uuid → `game_servers` (cascade) · `type` text (contract enum) · `player_hash` text null (null only for `guard_count`) · `at` timestamptz · `data` jsonb null · `received_at` timestamptz default now | Indexes `(server_id, at)` and `(server_id, player_hash, at)` |
| `pulse_players` | `server_id` uuid → `game_servers` (cascade) · `player_hash` text · `first_seen_at` timestamptz · `last_seen_at` timestamptz · PK `(server_id, player_hash)` | Upserted on every `join`; keeps a player's first day when old events have been purged |

### Bridge

`POST /bridge/v1/events` with `kind = 'pulse'`: each event must match
`{ type: 'join' | 'leave' | 'firsthour_step' | 'firsthour_done' | 'gate_approved' | 'guard_count',
player: /^[0-9a-f]{64}$/ (required on per-player types, refused on `guard_count`), at: integer within
[now − 7 days, now + 5 minutes], data?: object ≤ 1 KB as JSON }`. `guard_count` rows are stored with
`player_hash` null.
Events are stored only when `pulse_settings.enabled` is true for the game server's guild; otherwise the batch is
accepted (200) and dropped, so a server that turns Pulse on before staff do does not retry forever. A batch with any
invalid event is refused whole (400).

### Retention definitions

All days are calendar days in the guild's `tz_offset_minutes`.

- **New player on day d:** a `pulse_players` row of that server whose `first_seen_at` falls on day d.
- **Cohort(d):** the new players on day d.
- **D1(d):** the share of Cohort(d) with at least one `join` on day d + 1.
- **D7(d):** the share of Cohort(d) with at least one `join` on day d + 7 (the exact day, not "any day within 7").
- A D1(d) value is shown only after day d + 1 has ended; D7(d) only after day d + 7 has ended.
- A cohort smaller than `min_cohort` (default 5) shows its size and "—" for D1 and D7: small numbers are noise and
  could single out a player.
- **Daily players(d):** distinct hashes with a `join` on day d.
- **Median session(d):** median of `leave.data.seconds` on day d, ignoring sessions under the game server's
  `minSessionSeconds` (sent in `data`) and sessions closed by the 12-hour rule.
- **First-hour completion(d):** share of Cohort(d) with a `firsthour_done` within 7 days (shown only when such events
  exist).

A player who comes back after `retention_days` of absence has no events left but keeps a `pulse_players` row only
while `last_seen_at` is within `retention_days`; once that row is purged too, they count as new again. The page says
so.

### Routes

| Method and path | Who | Query / body | Result |
| --- | --- | --- | --- |
| `GET /api/v1/guilds/:guildId/pulse/retention` | staff | `?serverId=&days=30` (7–90) | `{ tz, rows: [{ day, cohort, d1, d7, players, medianSession, firsthourDone }] }`, computed on request with SQL over the indexes above |
| `GET` / `PUT /api/v1/guilds/:guildId/pulse/settings` | staff | settings fields | |
| `DELETE /api/v1/guilds/:guildId/pulse/players/:playerHash` | staff | — | Erases one player's Pulse data (§ `deleteUserData` and `purgeExpired`); 400 for a malformed hash; 429 after 30 per hour per staff user |

### Web page

`apps/web/src/pages/Retention.tsx` (staff): a server picker, a table of the last 30 days (cohort, D1, D7, daily
players, median session), a simple line chart of D1 and D7, the definitions above in plain words, the "how this
is hashed" note, and an "Erase a player" box (hash input, confirm, result counts). Keys `pulse.*` in `i18n.ts`, Thai and English.

### `deleteUserData` and `purgeExpired`

- `purgeExpired(now)` deletes `pulse_events` with `at` older than the guild's `pulse_settings.retention_days`
  (default 90) and `pulse_players` rows whose `last_seen_at` is older than that.
- `deleteUserData(userId)` works by Discord user id. Pulse rows hold only a salted license hash and Tickets does not
  have the salt, so they cannot be matched to a Discord user and are not deleted by it; they leave through
  `purgeExpired`. The privacy template says this.
- **Erasure of one player** (in 0.1, lane J (decided 2026-12-05, Orchestrator)): the server owner runs `aeterna_pulse_hash <serverId | license
  identifier>` on the game server console, which prints that player's Pulse hash (never the salt). Staff paste it into
  the Retention page's "Erase a player" box, which calls
  `DELETE /api/v1/guilds/:guildId/pulse/players/:playerHash` (staff; `playerHash` must be 64 lowercase hex). The
  route deletes that hash's `pulse_events` and `pulse_players` rows for every game server of the guild, writes an
  `audit_log` row `pulse.erase` holding only the count deleted, and returns `{ events, players }` counts. The same
  hash may come back if the player plays again; the README tells owners to stop the player's sessions being recorded
  only by removing them from the server.
- `exportGuild` includes `pulse_settings` only.

### Guard counts page and alerts (guard 0.2 O8)

Written by: Claude Code - Claude Opus 5.5 · 2026-12-08 · owner decision in chat 2026-12-08: alerts are a digest per
interval, off by default. Uses the `guard_count` rows Pulse already stores; Guard and Pulse do not change, no record
leaves the game server (aeterna_guard.md § 0.2 wave 2, O5).

**Table** (migration `0003_guard_alerts`, a new file: `0002_kit03` has shipped):

| Table | Columns | Notes |
| --- | --- | --- |
| `guard_alerts` | `guild_id` text PK → `guilds` (cascade) · `enabled` boolean default false · `webhook_enc` text null · `checks` text[] default `'{}'` · `interval_minutes` integer default 15 (15–1440) · `last_sent_at` timestamptz null · `updated_at` timestamptz default now | `webhook_enc` = the webhook URL sealed with `sealBytes` (`packages/core/src/crypto.ts`) under `TICKETS_DATA_KEY`, base64; never returned by any route, never logged |

**Routes** (same mount as the Pulse routes; paths in `openapi.yaml`):

| Method and path | Who | Query / body | Result |
| --- | --- | --- | --- |
| `GET /api/v1/guilds/:guildId/pulse/guard` | staff | `?serverId=&days=14` (1–90) | `{ tz, checks: [{ check, total }], rows: [{ day, check, n }] }`: sums of `guard_count.data.n` per calendar day in the guild's `tz_offset_minutes`, newest day first; empty arrays when Pulse is off |
| `GET /api/v1/guilds/:guildId/pulse/guard/alerts` | staff | — | `{ enabled, checks, intervalMinutes, webhookSet, lastSentAt }`; defaults when no row |
| `PUT /api/v1/guilds/:guildId/pulse/guard/alerts` | staff + CSRF | `{ enabled?, checks?, intervalMinutes?, webhookUrl? }` | Same shape as GET. `webhookUrl` must match `^https://(discord\.com\|discordapp\.com)/api/webhooks/[0-9]{17,20}/[A-Za-z0-9_-]{30,100}$`; `''` clears it. `checks` ⊆ the Guard check names (`event`, `explosion`, `entity`, `entity_model`, `money`, `command`, `watchdog`, `exempt`). `enabled: true` without a webhook → 400. When `enabled` turns from false to true, or the webhook changes, `last_sent_at` is reset to null so the next digest covers one interval, not the time it was off. Audited as `guard.alerts.update` with the changed field names only (never the URL) |

**Job** `guardAlerts` (worker, every 60 s): for each guild with `enabled`, a webhook and at least one check, when
`last_sent_at` is null or older than `interval_minutes`: sum `n` of `guard_count` rows per game server and selected
check with `received_at` after `last_sent_at` (first run: the last `interval_minutes`). When any sum is above 0, POST
one message to the webhook: `{ content, allowed_mentions: { parse: [] } }` with one line per game server name and
check (`server · check · n`), at most 1,900 characters (cut with "…"). Then set `last_sent_at = now` whether or not
it sent. A 401 or 404 from Discord sets `enabled = false` and writes audit `guard.alerts.disabled`; a 429 skips this
run; other errors log a warning without the URL. Outbound host: `discord.com` / `discordapp.com` only (the regex above),
the same hosts the bot already calls.

**Web page** `apps/web/src/pages/Guard.tsx` (staff), in the nav next to Retention: a server picker and a days picker,
a table of counts per check per day with totals, the note "counts of Guard records per check, from Pulse; they are not
players and not proof of cheating", and an Alerts box (on/off, webhook URL field that shows only "set" / "not set"
and a Clear button, check checkboxes, interval in minutes, Save). Keys `guard.*` in `i18n.ts`, Thai and English.

**Privacy:** the rows hold no player data (`player_hash` is null for `guard_count`). `exportGuild` includes
`guard_alerts` without `webhook_enc`; `deleteUserData` has nothing to delete; `purgeExpired` already removes old
`guard_count` rows with the other Pulse events.

**Tests (vitest):** the day sums across a timezone boundary; alerts validation (URL regex, `''` clears, enabled
without webhook → 400, unknown check → 400) and that no response or log contains the URL; the job with a fake fetch:
sends when sums > 0, skips when 0 but moves `last_sent_at`, 404 disables and audits, 429 keeps the row, message cut
at 1,900 characters; the web page renders the table and the alerts form (existing web test setup).

## Support scope

- Tested on (pilot): FXServer Enhanced, Qbox and ESX Legacy 1.16.x; standalone for `join`/`leave`. FXServer Legacy is
  a target (no Prometheus, no Enhanced-only native) but untested until a Legacy server is available.
- Not supported: sending to anything but the paired Tickets instance; per-player analytics.
- The package is MIT and contains no framework code.

## Done when

All busted and `node --test` cases pass, the Tickets vitest cases for event validation, the retention SQL (fixture of
three cohorts with known D1/D7), the erasure route and `purgeExpired` pass, `fivem-devkit safety` reports 0 errors and 0 over-declared
items, `check-kit-graph` accepts the edges, the smoke steps pass, and the self-tests report PASS, SKIP or MOCK.

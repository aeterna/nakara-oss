# aeterna_guard

Written by: Claude Code subagent (general-purpose) for Claude Code - Claude Opus 5.5 · status: draft, 2026-12-05

- Package: `packages/guard` · resource `aeterna_guard` · version 0.1.0 (pilot tag `0.1.0-pilot.1`) · Starter Kit 0.3 ·
  status spec
- Depends on: `aeterna_core` (validation, rate limit, ACE, fw bridge, logging, self-tests) —
  [ADR 0006](../adr/0006-kit-0-3-framework-bridge-and-pilot.md) decision 5,
  [ADR 0007](../adr/0007-nakara-guard.md) (what it contains, what stays private, honest limits)
- Events: [`docs/contracts/events.md`](../contracts/events.md) (`aeterna_guard:violation`)

## Purpose and limits

Standard server-side protection patterns, as one tested default: a safe way to register a net event, targeted
server-to-client messages, per-player limits on explosions and entity creation, a money ledger with caps, one audit
record format and one place to drop a player, command tiers, an integrity watchdog, and a recommended `server.cfg`
block. Written from this spec only (ADR 0007 decision 1).

Every check has two modes, `observe` (record only) and `enforce` (block or drop). **Every check starts in `observe`.**
Guard changes nothing for players until the owner turns `enforce` on for a check (ADR 0006 decision 9).

### Honest limits (also in the README, ADR 0007 decision 4)

- **Guard is not an anticheat.** It does not detect client-side cheats (aim assistance, wall views, speed, menus). It
  checks what reaches the server: events, explosions, entity creation, money moved through the kit, commands.
- **`guard.money` only covers money moved through `AeternaCore.fw.money`.** A resource that calls the framework
  directly (`AddMoney`, `addAccountMoney`, …) is not blocked, and in 0.1 Guard does not see that change at all: core's
  `aeterna_core:fw:moneyChanged` fires only for moves made through `AeternaCore.fw.money` (decided 2026-12-05, Orchestrator).
- `guard.event` protects only events registered through it. Events a resource registers with `RegisterNetEvent`
  directly are untouched (`fivem-devkit safety` finds the ones with no rate
  limit, rule `net-event-rate-limit`).
- Limits and caps below are **defaults, owner-editable**. They are neutral starting points, not tuned against any
  attack, and a busy server may need higher values. Start in `observe`, read the audit, then raise or enforce.
- What stays private and is never part of this package, its issues or docs (ADR 0007 decision 3): anticheat
  heuristics and thresholds, combat and damage forensics, the team's entity census, bait or decoy names of any kind,
  ban scoring, the red-team catalogue, account and identity checks.

## Install

```cfg
ensure aeterna_core
ensure aeterna_guard          # before the resources that use the guard library

# command tiers (ACE); see § Command tiers
add_ace group.admin aeterna.guard.admin allow
add_ace group.mod   aeterna.guard.mod allow
add_principal group.admin group.mod
```

A server owner's own resource uses the library with:

```lua
server_script '@aeterna_core/import.lua'        -- the library uses AeternaCore; load it first
server_script '@aeterna_guard/lib/server.lua'   -- defines the global AeternaGuard in that resource
```

No `aeterna_*` kit package has an edge to `aeterna_guard` (ADR 0006 decision 5), so kit packages do not load the
library; they keep their own `AeternaCore.rateLimit` and validation. The library is for the owner's resources.

## Configuration

### Modes (convars, server only, read once at start and on `aeterna_guard_reload`)

| Convar | Default | Values | Check |
| --- | --- | --- | --- |
| `aeterna_guard_mode` | `observe` | `observe` · `enforce` | Default for every check below that has no convar of its own |
| `aeterna_guard_mode_event` | (inherits) | same | `guard.event`: `enforce` = rate-limit and distance/bucket failures also stop the call. A fake source, a payload that fails its schema and a failed ACE check stop the call in both modes (§ guard.event) (decided 2026-12-05, Orchestrator) |
| `aeterna_guard_mode_explosion` | (inherits) | same | Explosion limits: `enforce` = `CancelEvent()` |
| `aeterna_guard_mode_entity` | (inherits) | same | Entity creation limits: `enforce` = `CancelEvent()` |
| `aeterna_guard_mode_money` | (inherits) | same | `guard.money` caps: `enforce` = the move is refused |
| `aeterna_guard_mode_command` | (inherits) | same | Command rate limit: `enforce` = an over-rate call does nothing and tells the player. The ACE tier is enforced in both modes |
| `aeterna_guard_drop` | `false` | `true` · `false` | When `true`, a check in `enforce` that marks `drop = true` in its config drops the player through `guard.drop`; when `false`, enforce blocks but never drops |
| `aeterna_guard_audit_keep` | `500` | 50–5000 | Audit records kept (ring buffer, § Audit) |

A value that does not parse falls back to `observe` (or the default) and logs one `warn`. Convar names contain no
`token`/`secret`/`password`/`apikey`/`webhook`, so the scanner's `secret-convar` rule does not apply.

There is no command that switches a mode at runtime: modes come from `server.cfg`, so a compromised admin account
cannot quietly turn enforcement off. `aeterna_guard_reload` (console only) re-reads the convars.

### Limits (`config.lua`, defaults, owner-editable)

| Key | Default | Meaning |
| --- | --- | --- |
| `Config.event.defaultRate` | `{ max = 10, windowMs = 10000 }` | Used by `guard.event` when `opts.rate` is absent |
| `Config.explosion.perPlayer` | `{ max = 5, windowMs = 10000 }` | Explosions a player's client may report in the window |
| `Config.explosion.blockTypes` | `{}` | Explosion type ids always rejected (`enforce`) or recorded (`observe`). Empty by default; the README lists the game's type ids from public FiveM documentation for the owner to choose |
| `Config.explosion.drop` | `false` | Drop on a rejected explosion when `aeterna_guard_drop` is on |
| `Config.entity.perPlayer` | `{ max = 30, windowMs = 10000 }` | Entities a player's client may create in the window (`entityCreating` with an owner) |
| `Config.entity.drop` | `false` | As above |
| `Config.money.perCall` | `{ cash = 50000, bank = 250000 }` | Largest single `add` per account |
| `Config.money.perWindow` | `{ windowSec = 600, cash = 200000, bank = 1000000 }` | Sum of `add` per player per account in the window |
| `Config.money.drop` | `false` | As above |
| `Config.command.defaultRate` | `{ max = 5, windowMs = 10000 }` | Per player per command |
| `Config.watchdog.resources` | `{}` | Resource names to watch (§ Integrity watchdog) |
| `Config.watchdog.intervalSec` | `60` | 15–600 |

All values are checked at start with `AeternaCore.validate`; a bad value logs one `error` and that check stays in
`observe` with its default.

## Library API (`@aeterna_guard/lib/server.lua`, global `AeternaGuard`)

The library runs inside the calling resource. Every rejection and every recorded change is sent to the guard resource
with the server-local event `aeterna_guard:record` (never a net event), which writes the audit record. The guard
resource accepts it only when `GetInvokingResource()` is a started resource and the payload passes the audit schema.

### `guard.event`

```lua
AeternaGuard.event(name, schema, opts, handler)
-- name:    string, the net event name, must be a literal in the caller's code (§ Devkit)
-- schema:  AeternaCore.validate schema, or false for "no payload"
-- opts:    { rate = { max, windowMs }?, ace = 'aeterna.…'?, near = { coords = vec3 | fn-free table, maxDist = number }?,
--            bucket = boolean?, drop = boolean? }
-- handler: function(src, clean)   -- clean = the validated copy, never the raw payload
-- returns: true, or false + err ('name', 'schema', 'opts')
```

Order of checks for every call; the first that fails stops the call and records `check = 'event'`:

| # | Check | Detail recorded |
| --- | --- | --- |
| 1 | `source` is a real connected player (`tonumber(source) > 0` and `GetPlayerName(source) ~= nil`) | `bad source` |
| 2 | `AeternaCore.validate(payload, schema)` | the validator's `err` (path and rule, never the value) |
| 3 | `opts.ace`: `AeternaCore.can(src, opts.ace)` | `ace <name>` |
| 4 | `AeternaCore.rateLimit(src, 'guard:' .. name, rate.max, rate.windowMs)` | `rate <max>/<windowMs>` |
| 5 | `opts.near`: `guard.near(src, coords, maxDist)`; `opts.bucket`: player and target in the same routing bucket | `far <rounded m>` / `bucket` |

Which checks follow the mode (decided 2026-12-05, Orchestrator):

- **Always enforced (checks 1–3), in both modes:** a fake source, a payload that fails its schema, and a failed ACE
  check stop the call and are recorded `blocked`. These are correctness and existing access control: a handler never
  sees invalid data, and an ACE the owner set is never ignored.
- **Follow `observe` / `enforce` (checks 4–5):** in `observe` the handler runs and the record says
  `action = 'recorded'`; in `enforce` the call stops (`blocked`). In `enforce` with `opts.drop = true` and
  `aeterna_guard_drop true`, a failed check 4–5 drops the player.

The same split applies across Guard: rate limits, distance/bucket, explosion and entity limits and the money detector
follow the mode; source, schema and ACE checks (including command tiers) never do.

### Position and bucket helpers

| Call | Returns | Notes |
| --- | --- | --- |
| `AeternaGuard.near(src, coords, maxDist)` | boolean, distance | Server ped position (`GetEntityCoords(GetPlayerPed(src))`); `false` when the ped does not exist |
| `AeternaGuard.sameBucket(a, b)` | boolean | `GetPlayerRoutingBucket` of two players, or of a player and an entity (`GetEntityRoutingBucket`) |

### `guard.channel`

| Call | Returns | Notes |
| --- | --- | --- |
| `AeternaGuard.channel.send(event, targets, ...)` | integer (players sent to) | `targets` = one server id or an array (≤ 256). Each id must be a connected player; others are skipped. `-1` (broadcast) is refused with one `warn` |
| `AeternaGuard.channel.near(event, coords, radius, ...)` | integer | Sends to players whose server ped is within `radius` (≤ 500) and in bucket 0 or the bucket given in `opts` |

Both call `TriggerClientEvent` per player. They exist so a resource sends private data only to the players who need it.

### `guard.money`

Guard watches every move made through `AeternaCore.fw.money`, from any resource, through two core hooks
(decided 2026-12-05, Orchestrator):

- **Pre-check hook.** On start, the guard resource calls `AeternaCore.fw.setMoneyCheck(fn)` once. Core calls
  `fn({ src, account, amount, op = 'add' | 'remove', reason, resource })` before every `fw.money.add`/`remove`, where
  `resource` is the invoking resource. Guard checks `Config.money.perCall` and `Config.money.perWindow` (adds only).
  In `enforce`, a move over a cap returns `false, 'cap_call' | 'cap_window'`; core then refuses it and the caller gets
  `false, 'refused'` (core § fw bridge, error codes); the record says `blocked`. In `observe` the hook always allows
  and records `recorded`.
- **Change event.** Guard listens to `aeterna_core:fw:moneyChanged` → `{ src, account, delta, reason, balance }`
  (core bus, contract) after each successful move and keeps a per-player ledger for the window. The detector uses it
  for `perWindow`; every change over `perCall` is recorded, whatever the mode.

| Call | Returns | Notes |
| --- | --- | --- |
| `AeternaGuard.money.ledger(src, limit?)` | array | Last changes for that player from the guard resource's memory (≤ 50): `{ at, account, delta, reason, resource }` |

Callers keep using `AeternaCore.fw.money.add`/`remove` with a `reason` (≤ 64, `^[%w_:%.%-]+$`); there is no separate
Guard money call. Only one pre-check hook exists; a second `setMoneyCheck` from another resource is refused by core
with one `warn`, and the hook is cleared when the guard resource stops. If the hook raises an error or takes no
answer, core allows the move and logs one `warn` (fail open, so a Guard bug never freezes a server's economy; open
question: confirm fail-open with lane D, which adds the hook). Removals never overdraw (the bridge's
`'insufficient'`).

### `guard.audit` and `guard.drop`

| Call | Returns | Notes |
| --- | --- | --- |
| `AeternaGuard.audit(check, src, detail, opts?)` | nil | Writes a record for an owner's own check. `check` ≤ 32 `^[%w_%-]+$`; `detail` ≤ 200 |
| `AeternaGuard.drop(src, reason)` | boolean | Always drops (it is an explicit call, mode does not apply), after writing a record with `action = 'dropped'`. `reason` ≤ 120, shown to the player with the locale prefix `guard.drop.prefix` |

### Command tiers

```lua
AeternaGuard.command(name, tier, handler, opts?)
-- name: literal string (§ Devkit) · tier: 'mod' | 'admin' | 'console'
-- handler: function(src, args) · opts: { rate = { max, windowMs }? }
```

| Tier | Who may run it |
| --- | --- |
| `console` | source 0 only (server console, txAdmin, rcon) |
| `admin` | ACE `aeterna.guard.admin`, or console |
| `mod` | ACE `aeterna.guard.mod`, or console |

The tier check uses `AeternaCore.can(src, 'aeterna.guard.' .. tier)` on every call, never only at registration. A
player without the ACE gets the locale line `guard.command.denied` and a record `check = 'command'`. The command is
registered with `RegisterCommand(name, fn, false)` (restricted = false, so the ACE check is Guard's own and is recorded).
In `observe`, a denied call is recorded and **still refused**: an open admin command is never allowed through,
whatever the mode; `observe` only affects the rate limit of an allowed caller.

## Resource checks (in `aeterna_guard` itself)

### Explosion and entity limits

- `AddEventHandler('explosionEvent', function(sender, ev) … end)`: counts per `sender` in
  `Config.explosion.perPlayer`; also checks `ev.explosionType` against `Config.explosion.blockTypes`. Over the limit or
  a blocked type: record `check = 'explosion'`; in `enforce`, `CancelEvent()`.
- `AddEventHandler('entityCreating', function(entity) … end)`: the owner is `NetworkGetEntityOwner(entity)`; entities
  with no player owner (server-created) are never counted. Over `Config.entity.perPlayer`: record
  `check = 'entity'`; in `enforce`, `CancelEvent()`.
- Records carry the type id or the entity model hash and the count, never coordinates of other players.

### Integrity watchdog

Every `Config.watchdog.intervalSec` and on `onResourceStop` / `onResourceStart`:

- A listed resource whose state is not `started` → one `warn` and a record `check = 'watchdog'`,
  `detail = 'stopped <name>'`.
- A listed resource whose manifest file list changed since Guard first saw it (the list of `client_script`,
  `server_script`, `shared_script`, `file` and `ui_page` entries read with `GetNumResourceMetadata` /
  `GetResourceMetadata`, compared as a sorted SHA-256 over the names) → record `detail = 'manifest changed <name>'`.
  FXServer reads a manifest at resource start, so a change should show only after a `refresh` and a restart of that
  resource; this check reports restarts with a different file list, not edits to files on disk. Verify in lane N live
  test (decided 2026-12-05, Orchestrator).
- The watchdog has no `enforce` mode: it records and warns, it never stops or starts a resource (`ExecuteCommand` of
  `start`/`stop` is forbidden by AGENTS.md rule 4).

## Audit

### Record format

One format for every check, library or resource:

```lua
{ id      = 'g' .. base36 counter,                         -- ≤ 16
  at      = unix,                                          -- AeternaCore.time.now()
  check   = 'event' | 'explosion' | 'entity' | 'money' | 'command' | 'watchdog' | <owner check ≤ 32>,
  mode    = 'observe' | 'enforce',
  action  = 'recorded' | 'blocked' | 'dropped',
  src     = integer | 0,                                   -- 0 for watchdog and console
  name    = string ≤ 32,                                   -- player name at the time, cleaned and cut
  license = string | nil,                                  -- 'license:<hex>' of the player; stays on this server
  resource= string ≤ 64,                                   -- the resource the check ran for
  subject = string ≤ 96,                                   -- event name, command name, explosion type, model hash, account
  detail  = string ≤ 200 }                                 -- rule that failed; never the payload, never a convar value
```

- Kept in memory as a ring buffer of `aeterna_guard_audit_keep` records, and printed as one log line at `warn`
  (`blocked`, `dropped`) or `info` (`recorded`). Repeated identical records (same `check`, `src`, `subject`,
  `detail`) within 10 s are folded into one with a `count` field, so a flood does not flood the log.
- The last 200 records are also written to server-side resource KVP (§ Storage) every 60 s and on resource stop, so an
  owner can read them after a restart.
- Each record fires the server-local event `aeterna_guard:violation` per the event contract:
  `{ src, check, mode, action, detail (≤ 200 chars, no payload dump), at }`.
- Nothing leaves the server. `aeterna_pulse` may count violations (event contract), never forward records (open
  question: the contract lists pulse as a listener, but ADR 0006 decision 5 gives `aeterna_pulse` no edge to
  `aeterna_guard`; see the pulse spec).

### Reading the audit

| Command | Tier | Output |
| --- | --- | --- |
| `aeterna_guard_status` | admin | One line per check: mode, records in the last hour, last record time |
| `aeterna_guard_audit [n] [check]` | admin | Last `n` (≤ 50, default 20) records, optionally of one check |
| `aeterna_guard_reload` | console | Re-reads the mode convars and `config.lua` limits |

## Recommended `server.cfg` block

The README carries this block with what each line breaks. Guard reads these convars only to report in its self-test
whether they match; it never sets them.

```cfg
sv_scriptHookAllowed 0     # client ScriptHookV mods are refused
sv_entityLockdown relaxed  # client scripts may not create networked entities; see below
```

| Convar | What it does | What it breaks |
| --- | --- | --- |
| `sv_scriptHookAllowed 0` | Clients with ScriptHookV loaded are refused | Single-player trainers players forgot to remove. Nothing a server resource needs |
| `sv_entityLockdown relaxed` | Entities created by client scripts are refused; the game's own ambient population still spawns. Verify in lane N live test (decided 2026-12-05, Orchestrator) | Every resource that spawns vehicles, peds or objects with client-side `CreateVehicle`/`CreatePed`/`CreateObject` must spawn them on the server. Test every job, garage and prop script before turning it on. `strict` refuses all client-created entities, population included |


`sv_authMinTrust` is left out of the 0.1 block: its effect is not measured (decided 2026-12-05, Orchestrator).

Recommended ACE lines (the owner's `server.cfg`, never run by code):

```cfg
add_ace group.admin aeterna.guard.admin allow
add_ace group.mod   aeterna.guard.mod allow
add_principal group.admin group.mod
```

## Devkit

One existing rule and one scanner change (ADR 0007 decision 2, amended 2026-12-23):

- `net-event-rate-limit` (warn, `fivem-devkit safety`): a server net event handler with no rate-limit call. It does not
  look for a missing `AeternaCore.validate` call.
- Not built: the planned lints `guard-required` and `client-surface` (a net event whose handler moves money or items).
- **Scanner change, lane N (decided 2026-12-05, Orchestrator):** events and commands registered through
  `AeternaGuard.event('<literal>', …)` and `AeternaGuard.command('<literal>', …)` must be counted as
  `RegisterNetEvent` / `RegisterCommand` for `undeclared-net-event` and `undeclared-registered-command`, and
  `AeternaGuard.event` must count as rate-limited for `net-event-rate-limit`. Without this, an event registered through
  the library escapes the capability check, because the scanner does not read `@aeterna_guard/…` imports. A
  non-literal name is reported as "built at runtime".

## Events (network)

None of its own. `aeterna_guard` registers no net events; the library registers the caller's events in the caller's
resource.

## Exports (server)

| Export | Returns | Notes |
| --- | --- | --- |
| `mode(check)` | `'observe'` · `'enforce'` | Current mode of a check |
| `recent(n?, check?)` | array of audit records | ≤ 50; for an owner's admin panel. The caller is responsible for not showing `license` to players |

## NUI messages

None. No `ui_page`.

## Storage

Server-side resource KVP of `aeterna_guard`:

| Key | Value |
| --- | --- |
| `aeterna_guard:audit:v1` | array of the last 200 audit records (JSON); estimated ≤ 80 KB. The server KVP value limit is measured in lane G (decided 2026-12-05, Orchestrator); the count kept follows that measurement |
| `aeterna_guard:watchdog:v1` | `{ [resource] = sha256 of the file list }` |

## Locale keys

`guard.drop.prefix`, `guard.command.denied`, `guard.command.slow`, `guard.status.line`, `guard.audit.line`,
`guard.audit.empty`, `guard.reload.done`, `guard.cfg.matches`, `guard.cfg.differs`.

## `oss.json` capabilities

```json
{ "http": [], "commands": [],
  "registeredCommands": ["aeterna_guard_status", "aeterna_guard_audit", "aeterna_guard_reload"],
  "convars": { "read": ["aeterna_guard_*", "sv_scriptHookAllowed", "sv_entityLockdown"],
               "write": [] },
  "netEvents": { "server": [], "client": [] },
  "nui": false, "db": { "tables": [], "ddl": false }, "files": { "write": [] } }
```

No HTTP, no `ExecuteCommand`, no file writes, no net events. `DropPlayer` and `CancelEvent` are plain natives. The
library file runs in the caller's resource and its RegisterNetEvent/RegisterCommand calls belong to the caller's
`oss.json` (see § Devkit).

## Tests

busted (pure logic in `shared/logic/`; natives faked):

1. `guard.event` order: a fake source (0, a non-player id) stops at check 1; a schema failure stops at 2 with the
   validator's path; a missing ACE stops at 3; the 11th call in 10 s and a far position stop in `enforce` and are
   record-only in `observe`.
2. Checks 1–3 never reach the handler in either mode; the handler gets `clean`, never the raw table.
3. Modes: no convar → `observe` everywhere; `aeterna_guard_mode enforce` with `aeterna_guard_mode_money observe` →
   money observes, the rest enforce; a bad value → `observe` and one `warn`.
4. Drop: `enforce` + `drop = true` drops only when `aeterna_guard_drop true`; `guard.drop` always drops and records.
5. Explosions: 6 in 10 s from one sender → recorded; in `enforce` the 6th is cancelled; a type in `blockTypes` is
   cancelled in `enforce`; server-side explosions (sender 0) are not counted.
6. Entities: server-owned entities are never counted; the 31st client entity in 10 s is recorded / cancelled.
7. Money (fake core hooks): the pre-check refuses over `perCall` / `perWindow` in `enforce` and allows with a record
   in `observe`; `moneyChanged` fills the ledger; the window slides (fake clock); the hook is registered once and
   cleared on stop.
8. Commands: `console` tier refuses any player; `admin` without ACE refuses and records in both modes; the rate limit
   applies to allowed callers.
9. Audit: every field present and within its length; `detail` over 200 is cut; a payload table is never stringified
   into `detail`; identical records within 10 s fold into one with `count`; the ring buffer keeps
   `aeterna_guard_audit_keep`.
10. Channel: `-1` is refused; disconnected ids are skipped; `near` respects radius and bucket.
11. Watchdog: a stopped listed resource and a changed file list each record once; an unlisted resource is ignored.
12. Record intake: `aeterna_guard:record` with an invalid payload is dropped.

Dev-only red-team script (ADR 0007 decision 6, `tools/guard-redteam/`, not shipped in release zips): from a test
client, calls each guarded path of a demo resource with a fake source id, oversized payloads, wrong types, a flood
over the rate, a far position and a missing ACE, and checks each is rejected and recorded. It uses only the names of
the demo resource in this repo.

Smoke (kit-test Qbox server and the ESX Legacy server):

1. Clean start with no Guard convars: `aeterna_guard_status` shows every check in `observe`.
2. A demo resource with one guarded event: a normal call works; the red-team script's calls are recorded; with
   `aeterna_guard_mode_event enforce` and a restart the rate and distance failures are blocked too (ACE and schema
   failures are blocked in both modes).
3. A test resource's `AeternaCore.fw.money.add` over `perCall`: recorded in `observe`, refused with `'refused'` in
   `enforce`; the balance proves it.
4. A `mod`-tier command typed by a player without ACE is refused and recorded.
5. F9 "Run all": the eight self-tests below report no FAIL.

## Self-tests (0.3)

Exactly eight, registered with `aeterna_core`'s self-test registry (ADR 0007 decision 6).

| name | kind | players | destructive | expect (eye) | skip-when |
| --- | --- | --- | --- | --- | --- |
| `aeterna_guard.event_pipeline` | headless | 1 | n | — | — |
| `aeterna_guard.modes_default` | headless | 1 | n | — | — |
| `aeterna_guard.audit_record` | headless | 1 | n | — | — |
| `aeterna_guard.money_caps` | mock | 1 | n | — | — |
| `aeterna_guard.world_limits` | headless | 1 | n | — | — |
| `aeterna_guard.command_tiers` | headless | 1 | n | — | — |
| `aeterna_guard.channel_targeted` | ped | 1 | n | — | — |
| `aeterna_guard.server_cfg` | headless | 1 | n | — | — |

- `event_pipeline`: registers a temporary guarded event, calls its wrapped handler with a fake source, a payload that
  fails the schema and 11 calls in the window; expects each rejected at the right check and the real handler never run.
- `modes_default`: every check reports the mode its convars give; with no Guard convars every check is `observe`.
  Detail names any check in `enforce` (names only).
- `audit_record`: writes one record through `AeternaGuard.audit` and reads it back; every field present and within its
  length; `detail` holds no table dump.
- `money_caps`: checks that Guard's pre-check hook is registered with core, then runs the cap logic against a fake
  ledger for the fake key `test:a` (no real player money moves) and reports `restored = true`.
- `world_limits`: feeds the explosion and entity counters fake events (sender `test`, never a real player) and checks
  record / cancel decisions per mode.
- `command_tiers`: checks that a temporary `admin`-tier command refuses a source without ACE and accepts console.
- `channel_targeted`: sends a temporary channel message to the presser only; the presser's client reports it arrived
  once; the server checks no other player was targeted.
- `server_cfg`: compares `sv_scriptHookAllowed` and `sv_entityLockdown` with the recommended block.
  Always PASS; the detail names the convars that differ, never their values (ADR 0005 decision 7: reports carry no
  convar values).

## Support scope

- Tested on (pilot): FXServer Enhanced with Qbox and ESX Legacy 1.16.x through `AeternaCore.fw`. The explosion and
  entity handlers use FXServer events that exist on Legacy too; Legacy is listed as untested in the pilot table until
  run.
- Not supported: protection of events not registered through `guard.event`; framework money calls outside
  `AeternaCore.fw` (not seen, not blocked); client-side cheat detection.
- Security reports go through `SECURITY.md` (ADR 0007 decision 5).
- The package is MIT and written fresh from this spec; nothing is copied from private code (ADR 0007 decision 1).

## Done when

All busted cases pass, the red-team script rejects every bad call, `fivem-devkit safety` reports 0 errors and 0
over-declared items, `check-kit-graph` accepts the single edge to `aeterna_core`, the smoke steps pass on both test
servers, the eight self-tests report PASS or MOCK, the README carries the honest limits and the `server.cfg` block,
and the maintainer has recorded the private-code comparison in the handoff (ADR 0007 decision 1).

## 0.2 additions (staff tooling)

Written by: Claude Code - Claude Opus 5.5 · status: spec, 2026-12-08 · owner G0 (Q1–Q5) passed in chat 2026-12-08

0.2 adds tools for the staff who run Guard, not new detection. Nothing in this section adds a heuristic, a threshold
tuned against an attack, an identity check or a ban (ADR 0007 decision 3). Every new check starts in `observe`
(owner, 2026-12-08, Q2). Lanes: O1 bypass (L1a core, L1b guard library), O2 exemptions (L2), O3 `guard-migrate`
codemod (L3), O4 entity model allowlist (L4). Each lane owns only the files listed under it.

### Check catalogue (O1)

The names below are the only checks a bypass or an exemption can name. A bypass never applies to a fake source, a
payload that fails its schema, an ACE check (`opts.ace`) or a command tier: those stay enforced for everyone.

| Check | What a bypass skips |
| --- | --- |
| `event` | `guard.event` checks 4–5 (rate, distance, bucket) |
| `explosion` | explosion count and blocked types |
| `entity` | the per-player entity count |
| `entity_model` | the per-model allowlist (O4) |
| `money` | `guard.money` caps (`perCall`, `perWindow`) |
| `command` | the command rate limit of an allowed caller |

`entity_model` is a new mode check: convar `aeterna_guard_mode_entity_model` (inherits `aeterna_guard_mode`), listed by
`aeterna_guard_status`, `mode('entity_model')` and the `modes_default` self-test. The library's `MODE_CHECKS` and its
literal convar reads gain this one entry.

### Bypass (O1)

A player is bypassed for a check when any one of these is true, tested in this order:

1. ACE: `AeternaCore.can(src, 'aeterna.guard.bypass.<check>')`. ACE is hierarchical, so
   `add_ace group.admin aeterna.guard.bypass allow` covers every check.
2. Framework group: `exports.aeterna_guard:groupBypass(src, check)` is `true`. That export (in the guard resource,
   `server/bypass.lua`) reads Guard's own `Config.bypass.groups[<group>]` (the check or `'*'`), where `<group>` comes
   from `exports.aeterna_core:fw_group(src)` (L1a below). Called through `pcall`; an error or `nil` means not
   bypassed. **The library never reads `Config`:** it runs inside other resources, where the global `Config` is that
   resource's own table (found in Q3 review, 2026-12-08).
3. Exemption: `exports.aeterna_guard:isExempt(src, check)` is `true` (O2). Called through `pcall`; a missing export
   (O2 not installed yet) means not bypassed.

Rules:

- The bypass is looked up only after a check has failed, never on the normal path, so a player who passes every check
  costs nothing extra.
- A bypassed failure is recorded with the new action `bypassed` (audit `action` gains this value; logged at `info`) and
  `detail` = the normal detail plus ` via ace` / ` via group` / ` via exempt`. The handler runs, the event is not
  cancelled, the money move is allowed. Folding (identical records within 10 s) applies as for any record.
- Console (`src == 0`) is never counted by any check, so it needs no bypass.
- Library API: `AeternaGuard.bypassed(src, check) -> boolean, via` (`via` = `'ace' | 'group' | 'exempt'`), and
  `AeternaGuard.exempt(src, check, ms, reason)` = a thin call to `exports.aeterna_guard:exempt(...)` (O2), returning its
  result, or `false, 'unavailable'` when the export is missing. An unknown `check` returns `false` (and for `exempt`,
  `false, 'check'`).
- The resource checks (explosion, entity, entity_model, money) call the same `AeternaGuard.bypassed`.

`config.lua` additions (all owned by L1b, read by the other lanes; every value checked at start like the rest):

```lua
Config.bypass = {
    -- Framework group -> checks it bypasses, e.g. { admin = { '*' }, mod = { 'event', 'command' } }. Empty by default.
    groups = {},
}
Config.exempt = {
    maxMs = 3600000,          -- longest exemption, 1 s .. 24 h
    resources = {},           -- resources (besides aeterna_guard) allowed to call the exempt export; empty = none
}
Config.entity.models = {}     -- O4: model name or hash -> { max, windowMs } or false; empty = O4 records nothing
Config.entity.unlisted = 'count' -- O4: 'count' (only the per-player limit applies) or 'record' (see O4)
```

#### L1a: `AeternaCore.fw.group(src)` (core, read only)

| Call | Returns | Notes |
| --- | --- | --- |
| `AeternaCore.fw.group(src)` | `string` or `nil` | esx: `xPlayer.getGroup()` (verify the name against ESX Legacy 1.16.x in the live test). qbx: `nil`, because Qbox permissions are ACE principals and step 1 already covers them. standalone: `nil`. Never raises; `nil` for a player that is not loaded |
| export `fw_group(src)` | same | For `aeterna_guard`'s library, which runs in other resources |

Read access only, inside `packages/core/server/fw/**` (ADR 0006). Added to `docs/specs/aeterna_core.md` § fw bridge API
and to the conformance spec.

### Exemptions (O2)

A temporary bypass of one check for one player, granted by staff, that ends by itself.

| Call (server export of `aeterna_guard`) | Returns | Notes |
| --- | --- | --- |
| `exempt(src, check, ms, reason)` | `true, expiresAt` or `false, err` | `err`: `'caller'` (invoking resource is not in `Config.exempt.resources`, or cannot be read: a `nil` invoker is refused; the guard's own command calls the grant function directly, not through the export), `'src'` (not a connected player), `'check'` (not in the catalogue), `'ms'` (not an integer 1000..`Config.exempt.maxMs`), `'reason'` (empty or over 120 UTF-8 characters after `text.clean`). A second grant for the same player and check replaces the first |
| `isExempt(src, check)` | boolean | Expired grants are removed when looked up |
| `exemptions(src?)` | array | `{ src, check, expiresAt, reason, by }`, ≤ 50, for `aeterna_guard_audit`-style admin panels |
| `unexempt(src, check)` | boolean | Same caller rule as `exempt` |

- Command `aeterna_guard_exempt <id> <check> <minutes> <reason…>` (tier `admin`) grants; `aeterna_guard_exempt <id>
  <check> off` removes; `aeterna_guard_exempt <id>` lists that player's grants. Registered through
  `AeternaGuard.command`, declared in `oss.json` `registeredCommands`.
- Every grant, removal and expiry writes an audit record `check = 'exempt'`, `action = 'recorded'`,
  `subject = <check>`, `detail = 'grant <seconds>s by <resource or staff name>: <reason>'` / `'removed by …'` /
  `'expired'` (expiry is recorded when found expired, not by a timer).
- Grants live in memory only: a resource restart or `playerDropped` removes them. Clients can never grant: there is
  no net event, and exports run only on the server.

### `guard-migrate` codemod (O3, devkit)

`fivem-devkit guard-migrate <resource-folder> [--patch <file>]` prints a unified diff that moves a resource's server
net events onto `AeternaGuard.event`, for a person to read and apply with `git apply`. It never writes into the
resource (owner, 2026-12-08, Q1: public in the devkit). `--patch` writes the same diff to a file outside the resource.

- Input: the server-only Lua files the resource's `fxmanifest.lua` lists (`server_script(s)`), found with the safety
  scanner's existing parser (`netRegistrations` in `packages/devkit/src/safety/rules/util.js`). A registration in a
  `shared_script` file is reported ("shared script: move the handler to a server file"), never rewritten: the client
  side has no `AeternaGuard`.
- Rewritten: `RegisterNetEvent('<literal>', function(<params>) … end)` and `RegisterServerEvent` of the same shape,
  where the handler is an inline function with 0 or 1 parameter.
  - 0 parameters → `AeternaGuard.event('<name>', false, {}, function(src) … end)`.
  - 1 parameter `p` → `AeternaGuard.event('<name>', TODO_SCHEMA_<n>, {}, function(src, p) … end)` plus, once at the top
    of the file, `local TODO_SCHEMA_<n> = nil -- guard-migrate: describe the payload of '<name>' (aeterna_core § Validation)`.
    `AeternaGuard.event` returns `false, 'schema'` for `nil`, so the event stays unregistered until a person writes the
    schema: the diff cannot silently accept every payload.
  - The body is kept byte for byte; `source` still works inside it. When the body uses the name `src` without
  declaring it, the event is reported ("handler body uses src"), not rewritten: the new `src` parameter would shadow
  the outer one.
- The `TODO_SCHEMA_<n>` locals go after a first `#!` line when the file has one.
- Reported, not rewritten (one line each, file:line and why): a name built at runtime, 2+ parameters or `...`, a
  handler passed by name, `RegisterNetEvent(name)` followed by a separate `AddEventHandler`, and events already
  registered through `AeternaGuard.event`.
- When anything is rewritten, the diff adds what the manifest is missing before the first server script, in this
  order: `server_script '@aeterna_core/import.lua'` (the library uses `AeternaCore`), then
  `server_script '@aeterna_guard/lib/server.lua'`. A line already present is not added again.
- Exit 0 with an empty diff and a "nothing to migrate" line when there is nothing; exit 2 for a folder with no
  `fxmanifest.lua`. Output order is stable (file path, then line).
- Docs: `packages/devkit/docs/guard-migrate.md` and one line in the devkit README and usage text.

### Entity model allowlist (O4)

Per-model limits on entities a player's client creates, in place of one switch for everything. Server-created entities
are never counted, as before.

Why per model and not per resource: for an entity a client creates, the server sees the owner and the model, not which
client script made it, so a per-resource rule cannot be checked on the server.

- `Config.entity.models` keys are model names (hashed once at start with `GetHashKey`) or numeric hashes. Both the
  configured hash and the entity's model are compared as signed 32-bit integers (`h >= 2^31` → `h - 2^32`), so a key
  written as unsigned hex matches. A value
  `{ max, windowMs }` limits that model per player in its own sliding window; `false` means the model is never allowed
  from a client.
- `Config.entity.unlisted`: `'count'` (default) — a model not in the list is counted only by the existing per-player
  limit; `'record'` — a client entity whose model is not in the list is a violation of `entity_model`.
- A violation records `check = 'entity_model'`, `subject = <model hash>`, `detail = 'count <n>/<max>'`,
  `'not allowed'` or `'unlisted'`; in `enforce` (`aeterna_guard_mode_entity_model`) the event is cancelled; `drop`
  follows `Config.entity.drop` as for `entity`. The per-player `entity` limit still runs first and independently.
- Bypass and exemptions apply (`entity_model` in the catalogue).
- With an empty `models` list and `unlisted = 'count'`, O4 changes nothing.

### Tests (0.2)

13. Bypass: ACE, group and exemption each skip a failed mode check and record `bypassed via <x>`; none of them skips
    source, schema, ACE or command tier; the lookup does not run when the check passes; a missing O2 export or a failing
    `fw_group` means not bypassed.
14. `fw.group`: esx returns the group, qbx and standalone return `nil`, an adapter error returns `nil` (conformance).
15. Exemptions: every `err` code; expiry by fake clock records `expired` once; replace on second grant; `playerDropped`
    clears; a caller resource outside the allowlist is refused.
16. `guard-migrate`: fixtures for each rewritten and each reported shape; the diff applies with `git apply` to a copy
    and the result passes `fivem-devkit safety`; the resource folder is unchanged after the run.
17. Entity models: per-model window, `false`, `unlisted = 'record'`, server-owned entities ignored, empty config
    records nothing, mode and bypass respected.

## 0.2 additions, wave 2 (O5–O7)

Written by: Claude Code - Claude Opus 5.5 · status: spec, 2026-12-08 · owner decisions in chat 2026-12-08: records
stay on the server (O5), the player sees a disconnect message, not a new screen (O6), presets switch modes only and
hold no numbers (O7). Same limits as wave 1: no heuristic, no tuned threshold, no identity check, no ban.

Lanes (each owns only its files; they run one after another because all three touch the locale files and `oss.json`):
O5 (L5) → O6 (L6) → O7 (L7). O8 lives on the Tickets side: [`aeterna_pulse.md`](aeterna_pulse.md) § Guard counts
page and alerts.

### Record fields and lookup (O5)

- `writeRecord` takes an optional `opts.measure = { value = number, limit = number, windowMs = number? }` and keeps
  the numbers as record fields `value`, `limit`, `windowMs` (each optional, finite numbers only, others dropped). The
  text in `detail` stays as it is.
- Callers fill it where the number exists: event and command rates (`limit` = `max`, `windowMs`; no `value`, because
  `AeternaCore.rateLimit` returns only allowed/denied and has no count — Q3 2026-12-08),
  explosion and entity counts (`count`, `max`, `windowMs`), entity model windows, money caps (`value` = amount or
  running total, `limit` = cap). Checks with no number (schema, source, ACE, `not allowed`, `unlisted`) leave it out.
  A drop keeps the numbers: `AeternaGuard.drop` and `dropPlayer` take the same `measure` and pass it to the `dropped`
  record.
- The library hands a record to the guard resource with a server export `append(record) -> id` instead of the
  `aeterna_guard:record` event, so the caller learns the record id at once (O6 needs it). If the export is not
  available (guard stopped), the library falls back to the event and the id is `nil`. The export accepts calls only
  from a resource that loaded the library (any invoker) and normalises the record as `normalize` does now; a record
  that fails normalisation returns `nil`.
- `GuardAudit.get(id)` returns a copy of one record or `nil`. Export `record(id)` returns the same copy. Like
  `recent`, it may include `license`; a caller must not show `license` to players.
- Folding (an identical record within 10 s adds to `count`) keeps the first record's id; `append` returns that id.

### `aeterna_guard_why <id>` (O5)

Admin tier, registered with `AeternaGuard.command`. Prints, through the existing `tell`:

1. `guard.why.head`: `{id} {at} {check} {mode} {action} src {src} {name} resource {resource}`
2. `guard.why.measure` when `value` and `limit` exist: `measured {value} of {limit}` plus ` in {seconds} s` when
   `windowMs` exists; otherwise `guard.why.detail`: `detail: {detail}`
3. `guard.why.reason.<check>`: one fixed sentence per check saying what the check compares (for example `entity`:
   "This player's client created more networked entities in the window than Config.entity.perPlayer allows.").
4. `guard.why.fix.<check>`: one fixed sentence naming the settings an owner can change (the config key, the mode
   convar, `aeterna.guard.bypass.<check>`, `aeterna_guard_exempt`). When `action` is `bypassed`, `guard.why.bypassed`
   instead: "This was let through by a bypass ({via})."

Unknown id → `guard.why.none`. Bad argument → `guard.why.usage`. The fixed sentences describe the public config only;
they contain no number and no advice about players. Keys exist for every check in the catalogue plus `money`,
`command`, `watchdog`, `exempt`, with a generic fallback `guard.why.reason.other` / `guard.why.fix.other`.

### Disconnect message (O6)

- `Config.drop = { contact = '' }`: text the owner sets (a Discord invite, "open a ticket in #support"), cleaned to 120
  visible characters with `AeternaCore.text.clean`. Empty means no contact line. Invalid type logs one config error
  and resets to `''`.
- `dropMessage` no longer shows the rule text. The player sees `guard.drop.message` with `{code}` = the record id from
  `append`: en "You were disconnected by the server's protection. Code: {code}." · th
  "คุณถูกตัดการเชื่อมต่อโดยระบบป้องกันของเซิร์ฟเวอร์ รหัส: {code}" — followed, when `contact` is set, by
  `guard.drop.contact`: en " Contact staff: {contact}" · th " ติดต่อทีมงาน: {contact}". With no id (fallback path),
  `guard.drop.nocode` replaces the code sentence: en "You were disconnected by the server's protection." · th
  "คุณถูกตัดการเชื่อมต่อโดยระบบป้องกันของเซิร์ฟเวอร์"
- Who builds it: the library runs inside caller resources, which have neither the guard's `Config` nor its locale
  files. So the guard resource builds the text: a new `server/drop.lua` validates `Config.drop` at start and exports
  `dropText(id) -> string` (message with code and contact, or the no-code message when `id` is `nil`). The library's
  `dropPlayer` writes the `dropped` record (getting the id from `append`), then calls `exports.aeterna_guard:dropText(id)`
  under `pcall`; if that fails or returns no string, it uses the fixed English no-code sentence above. `dropMessage(detail)`
  and the rule text in the kick message are removed.
- The rule text stays in the record (`detail`) for staff (`aeterna_guard_why`). Total message ≤ 250 bytes; the contact
  part is cut first.
- The words are player-facing copy: the owner approves them in the PR before merge (AGENTS §6).
- `guard.drop.prefix` is removed from both locale files.

### Presets, export and import (O7)

No command changes a running server: modes are still read only from convars at start (§ Modes), so every command
below prints lines for the owner to paste and restart.

- **Presets** (`server/presets.lua`, data only, no numbers):

  | Preset | `enforce` | `observe` | `aeterna_guard_drop` |
  | --- | --- | --- | --- |
  | `watch` | — | all checks | `false` |
  | `standard` | `event`, `command` | `explosion`, `entity`, `entity_model`, `money` | `false` |
  | `strict` | `event`, `command`, `explosion`, `money` | `entity`, `entity_model` | `true` |

  `entity` and `entity_model` stay `observe` in every preset: their limits depend on the server's population and must
  be set by the owner before enforcing them (live test 2026-12-08: one player on Qbox passed the default
  `Config.entity.perPlayer` 1,172 times in 8 minutes from ambient population alone).
- `aeterna_guard_preset <name>` (admin): prints the `set aeterna_guard_mode_<check> "<mode>"` lines and the drop line
  for that preset (`guard.preset.*`). Unknown name → `guard.preset.usage` listing the three names.
- `aeterna_guard_export` (admin): prints one line `aeterna-guard:1:<base64>` where the base64 holds JSON of the running
  modes (per check), `aeterna_guard_drop`, and the config tables `event.defaultRate`, `explosion.perPlayer`,
  `explosion.blockTypes`, `entity.perPlayer`, `entity.models`, `entity.unlisted`, `money` caps, `command` rates,
  `bypass.groups`, `exempt.maxMs`, `drop.contact`. Never ids, licenses, exemptions or audit records. Base64 because
  the console splits arguments on spaces; the helper lives in `packages/guard/shared/logic/b64.lua` (own code, no copy).
- `aeterna_guard_import <code>` (console tier): accepts only the `aeterna-guard:1:` prefix, at most 8,192 characters,
  base64 that decodes to a JSON object, and only the keys above with the same types and ranges `config.lua` validates
  (unknown keys refused, not dropped). On success prints the convar lines and a `config.lua` block to paste
  (`guard.import.*`); on failure prints the first failing key (`guard.import.bad`). Changes nothing at runtime.
- `oss.json` gains `aeterna_guard_why`, `aeterna_guard_preset`, `aeterna_guard_export`, `aeterna_guard_import` under
  `registeredCommands`.

### Tests (0.2 wave 2)

18. Records: `measure` numbers stored and non-numbers dropped; `append` returns the id, folding returns the first id;
    `get` / `record` return a copy and `nil` for an unknown id; fallback to the event when the export is missing.
19. `aeterna_guard_why`: each line for a record with and without `measure`, `bypassed`, unknown id, bad argument; every
    check in the catalogue has a reason and a fix key in both locales.
20. Disconnect: message with code, with and without contact, no-code fallback, length cap cuts contact first, rule
    text never in the message, invalid `Config.drop.contact` resets.
21. Presets: each preset prints the table's lines; `entity` / `entity_model` observe in all three.
22. Export / import: round trip equals the running values; wrong prefix, bad base64, bad JSON, unknown key, wrong
    type, out-of-range value and an over-long code each refused with the key named; import changes no convar.

## 0.2 additions, wave 3 (O9–O10)

Written by: Claude Code - Claude Opus 5.5 · status: spec, 2026-12-09 · owner decisions in chat 2026-12-08: the
benchmark may use simulated players on a test server (Q5); the comparison page names no other product, only the
category "paid runtime anticheat" (Q4). Same limits as waves 1–2: no heuristic, no tuned threshold, no identity check,
no ban, and no new code in `packages/guard`.

### Benchmark kit `tools/guard-bench` (O9)

A dev-only resource like `tools/guard-redteam`: never shipped (release zips are built only from `packages/<name>`), not
under the devkit's default roots, its own `oss.json` so a scan of `tools/guard-bench` stays clean.

- Folder `tools/guard-bench/guard_bench/`, resource `aeterna_guard_bench`, server only. `fxmanifest.lua` loads
  `@aeterna_core/import.lua`, `@aeterna_guard/lib/server.lua`, then `server.lua`; dependencies `aeterna_core`,
  `aeterna_guard`. `README.md` beside the folder (install, commands, how to read the output, what is not measured).
- Simulated players: the bench builds one guarded wrapper per simulated player with
  `AeternaGuard._selftestEvent(name, schema, opts, handler, { src = <id>, mode = <mode> })` (the seam the guard's own
  self-tests use; it builds the same wrapper as `AeternaGuard.event` and registers no net event). Ids start at 60001
  so they never equal a connected player. The handler counts calls and does nothing else. The wrapper runs the full
  `guard.event` path: source check, schema (`AeternaCore.validate`), rate limit (`AeternaCore.rateLimit`), and on a
  failed rate check the audit record (`append`, folding).
- Schema used for every call: `{ type = 'table', fields = { amount = { type = 'number', integer = true, min = 1,
  max = 10 }, note = { type = 'string', maxLen = 32 } }, extra = false }`, payload `{ amount = 5, note = 'bench' }`.
  No `ace`, `near` or `bucket` (they need a real player; see Not measured).
- Console command `aeterna_guard_bench <players> <seconds> <perSecond> <scenario>` (source 0 only; any other source
  is ignored), registered with plain `RegisterCommand` and restricted to the console in the handler:
  - `players` 1–128, `seconds` 5–300, `perSecond` (events per simulated player per second) 1–50.
  - `scenario` `pass` = rate `{ max = perSecond * 2, windowMs = 1000 }` so every call passes; `flood` = rate
    `{ max = 1, windowMs = 60000 }` in `observe` so every call after the first fails the rate check and writes (folds
    into) an audit record. Mode is `observe` in both, so nothing is blocked and no player is dropped.
  - A run uses one `CreateThread` loop that wakes every 50 ms (`Wait(50)`) and fires `players * perSecond / 20` calls
    spread round-robin over the players (fractions carried to the next tick). Around each tick's batch it reads
    `os.clock()` before and after and adds the difference to the run's CPU total; it also counts calls and the worst
    single tick.
  - One run at a time; a second command while a run is active prints `busy` and does nothing.
- Output (console `print`, one line each, prefix `[aeterna_guard_bench]`):
  - start: `start players=<n> seconds=<s> perSecond=<r> scenario=<pass|flood>`
  - end: `result players=<n> perSecond=<r> scenario=<s> calls=<c> handled=<h> cpu_ms=<total> ms_per_s=<total/seconds>
    us_per_call=<total*1000/calls> worst_tick_ms=<max> ticks=<t>`, numbers with 3 decimals.
  - `ms_per_s` is the figure to compare with a resource monitor reading (milliseconds of CPU the guard path used per
    second of wall time).
- A second command `aeterna_guard_bench_micro <calls>` (console only, 1,000–1,000,000) runs `calls` calls of the `pass`
  scenario for one simulated player in one go, without waiting, and prints `micro calls=<c> cpu_ms=<t>
  us_per_call=<t*1000/c>`. It blocks the server thread while it runs; the README says to use it only on a test server.
- Finding 2026-12-09 (first run): `AeternaCore.rateLimit` keeps one timestamp per allowed call in the window and scans
  them on every call, so its cost grows with the window's size. The micro command gives one player a limit of
  `calls * 2` per second, so its window holds up to `calls` entries and its figure measures that scan, not a normal
  call (100,000 calls: 147 µs per call). The micro figure is therefore not published; the per-call cost comes from the
  `pass` runs, whose windows hold at most `perSecond` entries per player.
- Not measured (README states it): `ace`, `near`, `bucket` checks (they call natives for a real player), the explosion,
  entity and money checks (driven by game events and framework calls that a bench cannot fake without clients), and
  network cost. Client edition (Legacy or Enhanced) does not change these numbers: everything measured runs in the
  server's Lua runtime.
- `oss.json`: `registeredCommands` `aeterna_guard_bench`, `aeterna_guard_bench_micro`; everything else empty.
- Tests: `tools/guard-bench/spec/` is not run by CI (tools are outside `npm run test:lua`); the bench's own logic that
  can be tested without FXServer (argument parsing and ranges, calls-per-tick carry, result line format) lives in a
  pure module `tools/guard-bench/guard_bench/logic.lua` loaded by `server.lua`, with busted specs in
  `tools/guard-bench/spec/logic_spec.lua` that the README tells you to run with `busted tools/guard-bench/spec`.

Published result: the guard README gains a section "Performance" with a table (players 1 / 32 / 64 at `perSecond` 2
and 10, both scenarios), the FXServer build and machine it ran on, the date, and the command
lines to repeat it. Numbers come only from a run on a real FXServer (workspace AGENTS §10).

### Docs (O10)

- Guard README section "Blocked because X → fix" (`ถูกบล็อกเพราะ X → แก้แบบนี้`): one row per check (`event` with each
  detail word — `bad source`, schema error, `ace`, `rate`, `far`, `bucket` —, `explosion`, `entity`, `entity_model`,
  `money`, `command`, `watchdog`), columns: what the audit line says, what it means, what an owner changes (config key,
  mode convar, bypass ACE, `aeterna_guard_exempt`). Written from the `guard.why.reason.*` / `guard.why.fix.*` sentences
  so the README and `aeterna_guard_why` say the same thing.
- New page `docs/guard-is-not-an-anticheat.md` (English, Thai summary at the top): what Guard checks (what reaches the
  server), what it does not (client-side cheats), what to run beside it (a paid runtime anticheat, the server's own
  staff tools, the devkit rule `net-event-rate-limit`), and why Guard is free and open: no cloud, no licence key, no
  automatic changes to other resources, observe before enforce. It names no other product. Linked from the guard
  README's Honest limits and from the kit README.
- Both are public copy: the owner reviews them in the PR (AGENTS §6).

## 0.2 additions: repeat counter in the library (O12)

Written by: Claude Code - Claude Opus 5.5 · status: spec, 2026-12-09 · owner decision in chat 2026-12-09: fix before
0.2.0. Why: the benchmark (§ Benchmark kit, guard README § Performance) measured a rate-limited call in `observe` at
163–258 µs against 15–38 µs for a passing call, because every failed call builds a record (player name, license,
six text cleans), calls the `append` export, and the guard resource scans recent records to fold it. A client that
floods one event makes the server do that work per event. No change to what a record contains, to ids, to folding
rules seen by staff, or to drops.

### Library side (`packages/guard/lib/server.lua`)

- A local table `repeats` keyed by `check .. '\0' .. src .. '\0' .. subject .. '\0' .. detail .. '\0' .. action ..
  '\0' .. mode` (raw values, before `cleanText`). Entry: `{ id = string, at = seconds, pending = integer, timer =
  boolean }`.
- At the top of `writeRecord`, before any native call or `cleanText`:
  - `action == 'dropped'` → never use the table (a drop always writes its own record and gets its own id).
  - If an entry exists, `entry.id` is a string, and `AeternaCore.time.now() - entry.at` is between 0 and 10 (the guard's
    fold window, § Audit), add 1 to `entry.pending`, schedule a flush if `entry.timer` is false, and return `entry.id`.
    Nothing else runs: no record is built and no export is called.
  - Otherwise build and write the record as today. When `append` returns a string id, store
    `{ id = id, at = <the record's at>, pending = 0, timer = false }` under the key, replacing an expired entry. When the
    event fallback is used (no id), store nothing.
- Flush: `SetTimeout(1000, fn)` sets `entry.timer = true`; when it fires it calls
  `exports.aeterna_guard:bump(entry.id, entry.pending)` under `pcall` if `pending > 0`, then sets `pending = 0` and
  `timer = false`. So repeats of one record cost at most one export call per second. When `SetTimeout` is not a
  function, flush at once in the same call instead (counts stay right, cost is not reduced).
- Size: before inserting a new key, if the table holds 512 keys, remove every entry older than 10 s whose `pending` is
  0 and `timer` is false; if it still holds 512, do not cache this key (write normally). The table never grows past 512.
- `AeternaGuard.reloadModes()` does not clear the table (the mode is part of the key).

### Guard side (`packages/guard/server/audit.lua`)

- `GuardAudit.bump(id, n)`: `n` must be an integer 1–1,000,000 and `id` a record still in the ring buffer; adds `n` to
  that record's `count` (default 1) and returns `true`; anything else returns `false` and changes nothing. No log line,
  no `aeterna_guard:violation` event (a folded repeat never fired one either).
- Export `bump(id, n)` → same, any invoker (like `append`).

### Review amendments (O12, Q3 2026-12-09)

- **Bump follows the guard's fold window.** `GuardAudit.bump(id, n)` also returns `false` (and changes nothing) when
  `AeternaCore.time.now() - record.at` is below 0 or above 10, the same window `foldIndexOf` uses. So a repeat is never
  counted into a record that `append` would no longer fold into (two resources that share a record, or a record the
  guard wrote earlier than the library cached it).
- **A refused bump re-appends, so no repeat is lost.** The cache entry keeps a copy of the record it wrote
  (`entry.record`). When the flush gets `false` or a pcall error from `bump`: copy `entry.record`, set `at` to now, call
  `append` with it; on a string id, store it as `entry.id`, set `entry.at` to now, and if `pending > 1` call
  `bump(newId, pending - 1)` once (the append itself counts one). On a second failure, or when `append` returns no id,
  drop the entry from the table (and fix the key count); the next `writeRecord` writes normally.
- **Key from cleaned text.** The key uses `cleanText(subject, 96)` and `cleanText(detail, 200)` (what the record holds),
  so a long caller string cannot make a long key.
- **Prune at most once per second.** When the table is full, `pruneRepeats` runs only if at least 1 s (by
  `AeternaCore.time.now()`, seconds; so "a different second") has passed since the last prune; otherwise the new key is
  not cached. A flood of distinct keys does not cost a 512-entry scan per call.

Tests for the amendments (added to test 23/24): `bump` refuses a record older than 10 s; a flush whose `bump` returns
`false` appends a fresh record and bumps it by `pending - 1` (total count right); a second failure drops the entry and
the next call calls `append`; two keys whose `detail` differs only past 200 characters share an entry; with a full table
of fresh keys, a burst of distinct keys within one second calls the prune scan at most once.

### Tests (O12)

23. Library: two identical `audit` calls within 10 s call `append` once and return the same id; the second call reads
    no player native (`GetPlayerName`, identifiers); after the clock passes 10 s the next call calls `append` again;
    different `detail`, `action` or `mode` are separate keys; `dropped` always calls `append`; when `append` is missing
    (event fallback) nothing is cached; pending repeats are sent with one `bump(id, n)` after 1 s with the right `n`;
    a second burst after the flush schedules a new flush; the 512-key cap.
24. Guard: `bump` adds to `count`; refuses an unknown id, `n` of 0, a negative, a fraction, a non-number, and over
    1,000,000.
25. Benchmark re-run on a real FXServer (same commands as § Benchmark kit); the guard README § Performance is updated
    with the new `flood` figures.

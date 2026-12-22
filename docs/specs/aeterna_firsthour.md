# aeterna_firsthour

Written by: Claude Code subagent (general-purpose) for Claude Code - Claude Opus 5.5 · status: draft, 2026-12-05

- Package: `packages/firsthour` · resource `aeterna_firsthour` · version 0.1.0 (pilot tag `0.1.0-pilot.2`) · Starter
  Kit 0.3 · status spec
- Depends on: `aeterna_core` (fw bridge, validation, rate limit, locale, keys, self-tests), `aeterna_uikit` (checklist
  panel, menu entry, key hints); `aeterna_notify` optional, local events only (edge kept, unused in 0.1) —
  [ADR 0006](../adr/0006-kit-0-3-framework-bridge-and-pilot.md) decisions 4 and 5
- Events: [`docs/contracts/events.md`](../contracts/events.md)

## Purpose and limits

A first-hour path for new players, written entirely in config: an ordered list of steps ("pick up your phone", "walk
to the job centre", "play for 10 minutes"), a short hint for the current step, and a small reward when the path is
finished. The server decides when a step is done; the client only shows the path.

Designed from general onboarding ideas: one thing to do at a time, a visible "where am I" tracker, a short path (5–8
steps), a reward that is useful but small, and a way to skip.

- Progress is server data the player must not edit, so it lives in server-side resource KVP of this resource, keyed by
  character (ADR 0005 decision 3). No database tables (`db.ddl = false`).
- Rewards go through `AeternaCore.fw.money` and `AeternaCore.fw.item` only. On a standalone server (no framework) the
  path still runs; the reward is reported as unavailable (§ Reward).
- A step is never completed because the client said so. Every completion kind (§ Step kinds) is checked on the server
  with server data.

Not in 0.1: branching paths, per-job paths, waypoints drawn in the world, cutscenes, voice-over, a path editor in game,
repeating paths (daily tasks), and rewards other than money and items.

## Install

```cfg
ensure aeterna_core
ensure aeterna_uikit
ensure aeterna_firsthour
add_ace group.admin aeterna.firsthour.admin allow
```

The player opens the checklist from the uikit menu (F5 by default) or binds a key in Settings → Key Bindings → FiveM
→ "First hour checklist" (no default key, ADR 0004 decision 10).

## Configuration

`config.lua` (shipped):

| Key | Default | Meaning |
| --- | --- | --- |
| `Config.enabled` | `true` | `false`: nothing starts; existing progress is kept |
| `Config.startFor` | `'new'` | `new`: a character first seen after the install time starts the path on its first load; characters that existed before install skip (§ New characters) · `none`: nobody starts on their own; admins start a player with `aeterna_firsthour_start` |
| `Config.existingGraceHours` | `72` | Hours after the install time during which an unrecorded character is taken as an existing one (§ New characters). 0–336 |
| `Config.expireDays` | `7` | Days after the start when an unfinished path closes with no reward. 1–30 |
| `Config.allowSkip` | `true` | The player may skip the whole path from the checklist (no reward) |
| `Config.tracker` | `'corner'` | `corner`: the small tracker shows the current step and hint · `off`: only the checklist panel |
| `Config.steps` | 5 sample steps (below) | Ordered list, 1–12 steps, schema in § Steps |
| `Config.reward` | `{ money = { account = 'cash', amount = 500 }, items = {} }` | Given once when the last step is done. Schema in § Reward |
| `Config.maxRewardMoney` | `5000` | A `reward.money.amount` (or a step's) above this is refused at start with one `error`, and the path does not start |
| `Config.checkSeconds` | `5` | How often the server re-checks `near`, `item`, `job` and `time` steps for players on the path. 2–30 |

The shipped sample steps use only kinds that work on every server: `time` (play 2 minutes), `near` (walk to a sample
point), `command` (open the first-hour checklist), `near`, `time`. A server owner replaces them.

### New characters

`startFor = 'new'` means characters first seen after install; existing characters skip (decided 2026-12-05, Orchestrator):

- On its first start the package writes the install time to server KVP `aeterna_firsthour:installedAt:v1` (unix) and
  never changes it afterwards.
- Every character that loads gets a record. A character with no record is **new** when it loads after
  `installedAt + Config.existingGraceHours`; it starts the path. A character with no record that loads inside the
  grace window is taken as **existing**: it gets a record with `state = 'existing'` and never starts on its own.
- Limit, written in the README: neither framework gives a character creation date through `AeternaCore.fw` in 0.3, so
  the package cannot see characters that existed before install. The grace window catches existing players who log in
  within it; an old character that first loads after the window looks new, and a brand-new character created inside
  the window skips. Admins correct either case with `aeterna_firsthour_start` / `aeterna_firsthour_reset`. An owner
  who installs on a fresh server sets `Config.existingGraceHours = 0`.

## Steps

### Schema

Written in the `AeternaCore.validate` format ([aeterna_core § Validation](aeterna_core.md#validation)), checked once at
start; a bad step logs one `error` with its path and the path does not start:

```lua
{ type = 'array', maxItems = 12, items = { type = 'table', fields = {
    id     = { type = 'string', maxLen = 32, pattern = '^[%w_%-]+$' },        -- unique in the list
    title  = { type = 'string', maxLen = 64 },                                -- locale key of this resource
    hint   = { type = 'string', maxLen = 64, optional = true },               -- locale key
    kind   = { type = 'string', enum = { 'time', 'near', 'item', 'job', 'command', 'event' } },
    args   = { type = 'table', optional = true, extra = true },               -- checked per kind, below
    reward = { type = 'table', optional = true, extra = false, fields = {     -- a small reward for this step
        money = { type = 'table', optional = true, fields = {
            account = { type = 'string', enum = { 'cash', 'bank' } },
            amount  = { type = 'number', integer = true, min = 1, max = 100000 } } },
        items = { type = 'array', maxItems = 4, optional = true, items = { type = 'table', fields = {
            name  = { type = 'string', maxLen = 48, pattern = '^[%w_%-]+$' },
            count = { type = 'number', integer = true, min = 1, max = 50 } } } },
    } },
}, extra = false } }
```

Locale keys in `title` and `hint` are looked up with `AeternaCore.t` in this resource's `locales/*.lua`, so an owner
adds Thai and English text next to the step. A key that is missing in both languages is shown as the key itself (core
rule) and logs one `warn` at start.

### Step kinds

| Kind | `args` | Done when (server) |
| --- | --- | --- |
| `time` | `{ seconds = 10–3600 }` | The player has been on the path, online, for that many seconds since the step began (time offline does not count) |
| `near` | `{ x, y, z = number, radius = 2–200 }` | `#(GetEntityCoords(GetPlayerPed(src)) - vec3(x, y, z)) <= radius` at a check |
| `item` | `{ name = string ≤ 48, count = 1–50 }` | `AeternaCore.fw.item.count(src, name) >= count`. In standalone `count` is unsupported: the step is skipped with one `warn` at start and shown as "not available on this server" |
| `job` | `{ names = { string ≤ 32, … ≤ 8 } }` | `AeternaCore.fw.player(src).job.name` is in `names`. Standalone: skipped as for `item` |
| `command` | `{ command = 'aeterna_firsthour_open' }` | The player opened the checklist with this package's own command, key or uikit menu entry; an automatic open never counts. The `command` step sees this package's own command only (decided 2026-12-05, Orchestrator). Any other value is refused at start |
| `event` | `{ name = string ≤ 32 }` | Another resource on the server called the server export `complete(src, stepId)` or fired the server-local event `aeterna_firsthour:complete` → `(src, stepId)`. The handler checks that `stepId` is the player's current step and that the step's `kind` is `event`; anything else is dropped at `debug` |

`near`, `item`, `job` and `time` are checked every `Config.checkSeconds` for each player on the path, only for that
player's current step. `command` and `event` complete when they happen. A step completes once; steps complete in order
(only the current step can complete).

## Progress

- **Character key** `<who>` = `cid:<citizenid>` from `AeternaCore.fw.player(src)` when it returns a player, otherwise
  `lic:<license identifier>` (`GetPlayerIdentifierByType(src, 'license')`), as in the specs README § Names.
- The path starts on `aeterna_core:fw:playerLoaded` (core bus) when `Config.startFor = 'new'` and `<who>` is a new
  character (§ New characters). It pauses on `aeterna_core:fw:playerUnloaded`: online-time counting stops, nothing is lost.
- Record (server KVP, § Storage):
  `{ v = 1, state = 'active' | 'done' | 'skipped' | 'expired' | 'existing', step = integer, startedAt = unix, stepAt = unix,
  played = integer (seconds online on the path), stepPlayed = integer, rewarded = { [stepId or '_final'] = 'given' |
  'failed:<err>' } }`.
- A record whose `state` is not `active` never starts again by itself. Admins reset it (§ Commands).
- If an owner changes `Config.steps` while players are on the path: a player's `step` index is kept when the step
  `id` at that index is unchanged; otherwise the player moves to the first step whose `id` they have not completed
  (the record keeps a list `done = { id, … }` for this) and one `info` names the character key count moved.

## Reward

```lua
Config.reward = {
  money = { account = 'cash', amount = 500 },   -- optional; 'cash' or 'bank'
  items = { { name = 'water', count = 2 } },    -- optional; ≤ 4 entries
}
```

Same schema as a step's `reward`. Amounts are default values the owner edits.

- Given once per character key: before calling the bridge the record is written with `rewarded[id] = 'giving'`; after
  the call it becomes `'given'` or `'failed:<err>'`. A record found with `'giving'` (a crash in between) is never
  retried; it becomes `'failed:unknown'` with one `warn`, so a crash cannot pay twice.
- Money: `AeternaCore.fw.money.add(src, account, amount, 'aeterna_firsthour:<stepId or final>')`. Items:
  `AeternaCore.fw.item.add(src, name, count)`. An `err` (`'unsupported'` in standalone, `'no_player'`, `'framework'`,
  …) is stored and shown to the player as the locale line `firsthour.reward.unavailable`; the path still finishes.
- The reward is given only when the player is online and loaded at the moment the last step completes. Steps never
  complete offline, so there is no offline reward.
- Repair: a reward stored as `'failed:framework'` is repaired once, from the periodic check loop, for records in any
  state (`done` and `expired` included). `rewardRev[id] = 2` marks the attempt, the status moves to `'giving'`, and
  only the money part is paid again — items are never re-given, since they may already have been given. A framework
  failure recorded after the fix already has `rewardRev`, and a crash during repair stays unpaid. Repair runs only
  when `AeternaCore.fw.ready(src)` is true (the player is loaded and can be paid); until then the record is left
  untouched and repair is tried again on the next check. Update `aeterna_core` and `aeterna_firsthour` together:
  an old firsthour on a new core can store a failed item as `failed:framework` after the money was paid.
- Adopt: when a character key `cid:<citizenid>` has no record, a record stored under `lic:<license>` (from before
  `AeternaCore.fw.player` worked) is moved to the character key and the license record deleted. Its state is kept
  (`existing` stays `existing`), and only the first character loading on that license can adopt it.

## Exports (server)

| Export | Returns | Notes |
| --- | --- | --- |
| `complete(src, stepId)` | `true` or `false, err` | For `event` steps. `err`: `'not_on_path'`, `'not_current'`, `'wrong_kind'`, `'rate'`. Counts against 10 calls / 10 s per calling resource |
| `state(src)` | `{ state, step, total, stepId }` or nil | nil when the player has no record |
| `reset(src)` | boolean | Deletes the record; the path starts again on the next load when `startFor = 'new'`. For admin tools |

Exports take a server id and never a character key; this package reads the key itself.

## Events

Server-local, fired with `TriggerEvent` (never net events), per [`docs/contracts/events.md`](../contracts/events.md):

| Event | Payload |
| --- | --- |
| `aeterna_firsthour:stepDone` | `{ src, step = <step id>, index = integer (1-based), total = integer, at = unix }` |
| `aeterna_firsthour:finished` | `{ src, at = unix, seconds = integer }` — `seconds` = online time on the path |

Heard by: `aeterna_firsthour:complete` → `(src, stepId)` (server-local, from any resource, same checks as the export);
`aeterna_core:fw:playerLoaded` and `aeterna_core:fw:playerUnloaded` (core bus).

Client-local:

| Event | Payload | Notes |
| --- | --- | --- |
| `aeterna_firsthour:hint` | `{ text = string (already translated, ≤ 120 visible chars), step = <step id> }` | Fired when a step begins and when the player opens the tracker. No kit package listens to it in 0.1; a server owner's resource may |

**Hints are shown by this package** (decided 2026-12-05, Orchestrator): a hint appears as a toast in uikit's look, drawn by this package's
own page, plus the line in the tracker. `aeterna_notify` does not listen to `aeterna_firsthour:hint`; the optional
edge to `aeterna_notify` stays in ADR 0006 but is unused in 0.1. Note: uikit 0.2 has no toast export (its spec leaves
toasts to notify), so the toast is drawn in `html/index.html` with the shared `theme.css` tokens, not through a uikit
call.

## Events (network)

| Event | Direction | Schema | Rate limit |
| --- | --- | --- | --- |
| `aeterna_firsthour:sv:hello` | client → server | none | 2 / 5000 ms |
| `aeterna_firsthour:sv:skip` | client → server | `{ confirm: boolean (must be true) }` | 1 / 5000 ms |
| `aeterna_firsthour:cl:state` | server → client | `{ state: enum, index: integer, total: integer, title: string ≤ 64, hint: string ≤ 120 optional, kind: enum, target: { x, y, z } optional (near steps only, for the tracker's distance line) }` | — |
| `aeterna_firsthour:cl:done` | server → client | `{ finished: boolean, reward: enum given/unavailable/none }` | — |

`sv:hello` asks for `cl:state` after the client starts. `title` and `hint` are translated on the server with the
player's locale (core `t`), so the client receives text, never step config.

## NUI messages

The tracker is this package's own `ui_page` (`html/index.html`, plain HTML/CSS/JS, own `html/theme.css` copy). It never
takes focus.

Lua → NUI: `aeterna:theme`, `locale`, `tracker:show { index, total, title, hint?, distance? }`, `tracker:hide`,
`tracker:done { finished, reward }`, `toast:hint { text }` (shown 6 s, one at a time, never takes focus). Text is set with `textContent` only.
NUI → Lua callbacks: none.

The full checklist (every step with done / current / later, the skip button, the reward line) is a uikit panel opened
with `exports.aeterna_uikit:open(src, spec)` on the server ([aeterna_uikit § Panels](aeterna_uikit.md#panels-server)),
so it shares uikit's focus, ESC and close rules. The skip button asks `confirm` first and sends
`aeterna_firsthour:sv:skip`.

## Commands and keys

Permanent names:

- `aeterna_firsthour_open` and `+aeterna_firsthour_open` / `-aeterna_firsthour_open` — open the checklist (key mapping,
  no default key)
- `aeterna_firsthour_start <serverId>` — console or ACE `aeterna.firsthour.admin`: starts the path for that player
  (creates an `active` record even when `startFor = 'none'`)
- `aeterna_firsthour_reset <serverId>` — console or ACE `aeterna.firsthour.admin`: deletes that player's record

uikit menu entry: `addMenuEntry({ id = 'firsthour', label = <firsthour.menu>, icon = 'list-checks', order = 20 })` while
the player is on the path.

## Storage

Server-side resource KVP of `aeterna_firsthour`, values in JSON:

| Key | Value |
| --- | --- |
| `aeterna_firsthour:progress:v1:<who>` | progress record (§ Progress), well under 2 KB |
| `aeterna_firsthour:installedAt:v1` | unix seconds of the first start (§ New characters) |

Nothing in client KVP. Nothing leaves the server except what `aeterna_pulse` sends from the two server-local events
(hashed, ADR 0006 decision 8).

## Locale keys

`firsthour.menu`, `firsthour.key.open`, `firsthour.panel.title`, `firsthour.step.done`, `firsthour.step.current`,
`firsthour.step.later`, `firsthour.step.unavailable`, `firsthour.skip`, `firsthour.skip.confirm`,
`firsthour.skipped`, `firsthour.expired`, `firsthour.finished`, `firsthour.reward.line`, `firsthour.reward.given`,
`firsthour.reward.unavailable`, `firsthour.distance` (`{m}` m), `firsthour.admin.usage`, `firsthour.admin.started`,
`firsthour.admin.reset`, plus the sample steps' `firsthour.sample.*.title` and `.hint`.

## `oss.json` capabilities

```json
{ "http": [], "commands": [],
  "registeredCommands": ["aeterna_firsthour_open", "+aeterna_firsthour_open", "-aeterna_firsthour_open",
                         "aeterna_firsthour_start", "aeterna_firsthour_reset"],
  "convars": { "read": [], "write": [] },
  "netEvents": { "server": ["aeterna_firsthour:sv:hello", "aeterna_firsthour:sv:skip"],
                 "client": ["aeterna_firsthour:cl:state", "aeterna_firsthour:cl:done"] },
  "nui": true, "db": { "tables": [], "ddl": false }, "files": { "write": [] } }
```

No HTTP hosts, no convars, no `SaveResourceFile`. Framework calls go only through `AeternaCore.fw`; this package never
names `qbx_core`, `es_extended` or `ox_inventory` (AGENTS.md rule 5, ADR 0006 decision 2).

## Tests

busted (pure logic in `shared/logic/`):

1. Config: 13 steps, a duplicate `id`, an unknown `kind`, `near` without `radius`, a reward over
   `Config.maxRewardMoney` are each refused with their path; the 5 sample steps pass.
2. Kinds: `time` counts only online seconds (fake clock, unload pauses it); `near` inside / outside radius; `item` and
   `job` with a fake `AeternaCore.fw`; `item`/`job` in standalone are skipped with one `warn`.
3. Order: only the current step completes; `complete` for a later step returns `not_current`; `complete` for a
   `near` step returns `wrong_kind`.
4. Reward once: `giving` → `given`; a record found with `giving` becomes `failed:unknown` and nothing is paid;
   `unsupported` from the fake bridge is stored and the path still finishes.
5. Lifecycle: `startFor = 'new'` starts once for a character first seen after `installedAt + existingGraceHours`; an
   unrecorded character inside the grace window gets `existing` and never starts; `installedAt` is written once; `skipped`, `done` and `expired` never restart; `expireDays` closes an
   active record; `reset` deletes it.
6. Config change: an unchanged `id` keeps the index; a removed step moves the player to the first not-done step.
7. Events: `stepDone` carries 1-based `index` and `total`; `finished` carries online `seconds`; no event fires for a
   skipped path.
8. Rate limits: `sv:skip` 1 / 5 s; `complete` 10 / 10 s per resource.

Smoke (kit-test Qbox server and the ESX Legacy server):

1. A new character starts the path; the tracker shows step 1; each sample step completes in order.
2. The last step pays the cash reward once through the bridge (check the balance in the framework); reconnect: no
   second payment.
3. Skip from the checklist: confirm, no reward, the tracker hides; reconnect: the path does not start again.
4. A test resource calls `complete(src, 'x')` for a current `event` step and for a non-current one.
5. Standalone server (no framework): the path runs; the reward line says unavailable.
6. Screenshots of the tracker and checklist in all three theme presets for the owner's visual gate.

## Self-tests (0.3)

Registered with `aeterna_core`'s self-test registry.

| name | kind | players | destructive | expect (eye) | skip-when |
| --- | --- | --- | --- | --- | --- |
| `aeterna_firsthour.config` | headless | 1 | n | — | — |
| `aeterna_firsthour.step_logic` | headless | 1 | n | — | — |
| `aeterna_firsthour.progress_store` | mock | 1 | n | — | — |
| `aeterna_firsthour.fw_reachable` | headless | 1 | n | — | — |
| `aeterna_firsthour.tracker` | eye | 1 | n | A small card in the corner shows "Self-test step 1 of 2" with a hint line; after 2 s it changes to "2 of 2", then shows "Finished" | `Config.tracker = 'off'` (reported as SKIP by the owner, reason `tracker off`) |
| `aeterna_firsthour.reward_give` | ped | 1 | y | — | — |

`progress_store` writes and reads a record under the fake key `test:a` and deletes it before reporting
(`restored = true`). `fw_reachable` reports PASS with `fw.name()` in its detail (`standalone` is a PASS). `reward_give`
pays the presser 1 cash through `AeternaCore.fw.money.add` and removes it again; it is destructive (it changes a real
player's money), calls `AeternaCore.selftest.mayWrite` first, and reports SKIP `unsupported` in standalone.
`tracker` uses a temporary two-step path shown only to the presser; it never touches the presser's real record.

## Support scope

- Tested on (pilot): FXServer Enhanced with `qbx_core` (version pinned by ADR 0006) and ESX Legacy 1.16.x, both through
  `AeternaCore.fw`; standalone for the path without rewards. What was and was not tested is listed in the README's
  pilot table (ADR 0006 decision 11).
- Not supported: QBCore, older ESX 1.x, private framework forks, rewards outside money and items.
- The package is MIT and contains no code from any framework (ADR 0006 decision 3).

## Done when

All busted cases pass, `fivem-devkit safety` reports 0 errors and 0 over-declared items, `check-kit-graph` accepts the
edges (`aeterna_core`, `aeterna_uikit`, optional `aeterna_notify`), the smoke steps pass on both test servers, the
self-tests report PASS, SKIP or MOCK, and the owner has passed the screenshots.

# aeterna_guard

Standard server-side protection patterns as one tested default: a safe way to register a net event, targeted
server-to-client messages, per-player limits on explosions and entity creation, money caps with a ledger, one audit
record format, command tiers and an integrity watchdog ([spec](../../docs/specs/aeterna_guard.md) ·
[ADR 0007](../../docs/adr/0007-nakara-guard.md) · [ADR 0006](../../docs/adr/0006-kit-0-3-framework-bridge-and-pilot.md)).

**0.2.0:** live-tested on Qbox b180 and ESX (console) for staff tooling, record codes, the disconnect message, presets and export/import, and the Tickets guard page; the ESX group bypass is not live-tested yet. It shipped first in Starter Kit 0.3 as a pilot (`0.1.0-pilot.1`, [ADR 0006](../../docs/adr/0006-kit-0-3-framework-bridge-and-pilot.md) decision 11; [the kit's pilot table](../../kits/starter/README.md#pilot)). Report breakage with the [Pilot bug](https://github.com/aeterna/nakara-oss/issues/new?template=pilot-bug.yml) template; vulnerabilities go through [SECURITY.md](../../SECURITY.md).

รูปแบบการป้องกันฝั่งเซิร์ฟเวอร์ที่ใช้กันทั่วไป รวมเป็นค่าตั้งต้นชุดเดียวที่มีเทสต์: วิธีลงทะเบียน net event อย่างปลอดภัย
ข้อความจากเซิร์ฟเวอร์ถึงผู้เล่นแบบเจาะจงตัว เพดานระเบิดและการสร้าง entity ต่อผู้เล่น เพดานเงินพร้อมบัญชีการเคลื่อนไหว
บันทึก audit รูปแบบเดียว ระดับสิทธิ์ของคำสั่ง และตัวเฝ้าความครบถ้วนของ resource

**Every check starts in `observe` (ทุกการตรวจเริ่มที่โหมดบันทึกอย่างเดียว).** Guard changes nothing for players until you
turn `enforce` on for a check in `server.cfg`. Start in `observe`, read the audit for a few days, then raise limits or
enforce.


---

## Honest limits / ข้อจำกัดที่ต้องรู้

- **Guard is not an anticheat (Guard ไม่ใช่ระบบกันโกง).** It does not detect client-side cheats (aim assistance, wall
  views, speed, menus). It checks what reaches the server: events, explosions, entity creation, money moved through the
  kit, commands.
- **Money caps cover only money moved through `AeternaCore.fw.money`.** A resource that calls the framework directly
  (`AddMoney`, `addAccountMoney`, …) is not blocked, and Guard does not see that change at all in 0.1.
- **`guard.event` protects only events registered through it.** Events registered with `RegisterNetEvent` directly are
  untouched; `fivem-devkit safety` lists the ones with no rate limit (rule `net-event-rate-limit`).
- **Limits are neutral defaults, not tuned against any attack.** A busy server may need higher values.
- The integrity watchdog records and warns only. It never starts or stops a resource and never runs a console command.
- What Guard is for and what to run beside it: [Guard is not an anticheat](../../docs/guard-is-not-an-anticheat.md).

## Install / การติดตั้ง

```cfg
ensure aeterna_core
ensure aeterna_guard          # before the resources that use the guard library

# command tiers (ACE)
add_ace group.admin aeterna.guard.admin allow
add_ace group.mod   aeterna.guard.mod allow
add_principal group.admin group.mod
```

Your own resource loads the library with:

```lua
server_scripts {
    '@aeterna_core/import.lua',      -- the library uses AeternaCore; load it first
    '@aeterna_guard/lib/server.lua', -- defines the global AeternaGuard in that resource
    'server/main.lua',
}
```

```lua
AeternaGuard.event('myres:sv:buy', {
    type = 'table',
    fields = {
        item = { type = 'string', maxLen = 32 },
        amount = { type = 'number', integer = true, min = 1, max = 10 },
    },
    extra = false,
}, {
    rate = { max = 10, windowMs = 10000 },
}, function(src, clean)
    -- clean is the validated payload, never the raw table
end)
```

The full API (`guard.event` checks and their order, `near` / `bucket`, `channel.send` / `channel.near`, `audit`, `drop`,
`command`) is in the [spec § Library API](../../docs/specs/aeterna_guard.md#library-api-aeterna_guardlibserverlua-global-aeternaguard).
No other kit package loads the library; it is for your resources.

## Modes / โหมด

Convars, read at start and on `aeterna_guard_reload`. There is no command that switches a mode at runtime, so a
compromised admin account cannot quietly turn enforcement off.

| Convar | Default | Check |
| --- | --- | --- |
| `aeterna_guard_mode` | `observe` | Default for every check below |
| `aeterna_guard_mode_event` | inherits | `guard.event`: `enforce` also stops rate and distance/bucket failures. A fake source, a schema failure and a missing ACE stop the call in both modes |
| `aeterna_guard_mode_explosion` | inherits | Explosion limits: `enforce` cancels the event |
| `aeterna_guard_mode_entity` | inherits | Entity limits: `enforce` cancels the event |
| `aeterna_guard_mode_entity_model` | inherits | Entity model allowlist (0.2): `enforce` cancels the event |
| `aeterna_guard_mode_money` | inherits | Money caps: `enforce` refuses the move |
| `aeterna_guard_mode_command` | inherits | Command rate limit. The ACE tier is enforced in both modes |
| `aeterna_guard_drop` | `false` | When `true`, a check in `enforce` whose config has `drop = true` drops the player |
| `aeterna_guard_audit_keep` | `500` | Audit records kept in memory (50–5000); the last 200 are saved to resource KVP |

## Limits / เพดาน (`config.lua`)

| Key | Default |
| --- | --- |
| `Config.event.defaultRate` | 10 calls per 10 s |
| `Config.explosion.perPlayer` | 5 per 10 s · `blockTypes = {}` |
| `Config.entity.perPlayer` | 30 per 10 s |
| `Config.money.perCall` | cash 50,000 · bank 250,000 |
| `Config.money.perWindow` | per 600 s: cash 200,000 · bank 1,000,000 |
| `Config.command.defaultRate` | 5 per 10 s per player per command |
| `Config.watchdog.resources` | `{}` (names to watch) · `intervalSec = 60` |
| `Config.entity.models` | `{}` (0.2) · model name or hash → `{ max, windowMs }` or `false` |
| `Config.entity.unlisted` | `'count'` (0.2) · `'record'` makes a model not in the list a violation |
| `Config.bypass.groups` | `{}` (0.2) · framework group → checks it bypasses, e.g. `{ admin = { '*' } }` |
| `Config.exempt` | `maxMs = 3600000` · `resources = {}` (0.2) |

`config.lua` is read when the resource starts. `aeterna_guard_reload` re-reads the mode convars only; restart
`aeterna_guard` after you change `config.lua`.

## Recommended `server.cfg` block / ค่าที่แนะนำ

Guard only reads these to report in its self-test whether they match; it never sets them.

```cfg
sv_scriptHookAllowed 0     # client ScriptHookV mods are refused
sv_entityLockdown relaxed  # client scripts may not create networked entities
```

| Convar | What it does | What it breaks |
| --- | --- | --- |
| `sv_scriptHookAllowed 0` | Clients with ScriptHookV loaded are refused | Single-player trainers players forgot to remove |
| `sv_entityLockdown relaxed` | Entities created by client scripts are refused; ambient population still spawns | Every resource that spawns vehicles, peds or objects with client-side `CreateVehicle` / `CreatePed` / `CreateObject`. Test every job, garage and prop script first. `strict` also refuses population |

## Commands and exports / คำสั่งและ export

| Command | Tier | Output |
| --- | --- | --- |
| `aeterna_guard_status` | admin | One line per check: mode, records in the last hour, last record time |
| `aeterna_guard_audit [n] [check]` | admin | Last `n` (≤ 50, default 20) records, optionally of one check |
| `aeterna_guard_reload` | console | Re-reads the mode convars |
| `aeterna_guard_exempt <id> <check> <minutes> <reason…>` | admin | Exempts one player from one check until it ends (0.2). `… <check> off` removes it; `aeterna_guard_exempt <id>` lists that player's exemptions |
| `aeterna_guard_why <id>` | admin | Explains one record (`g17a`): check, mode, action, measured value against the limit, why the check fires and which setting to change (0.2) |
| `aeterna_guard_preset <watch\|standard\|strict>` | admin | Prints the `set aeterna_guard_mode_*` and `aeterna_guard_drop` lines of a preset; changes nothing (0.2) |
| `aeterna_guard_export` | admin | Prints the current modes and limits as one `aeterna-guard:1:` code (≤ 8,192 characters) (0.2) |
| `aeterna_guard_import <code>` | console | Checks a code and prints the `server.cfg` and `config.lua` lines it holds; any bad field refuses the whole code and nothing is printed to paste (0.2) |

Exports (server): `mode(check)` → `'observe'` or `'enforce'` · `recent(n?, check?)` → up to 50 audit records ·
`record(id)` → one record or `nil` · `dropText(id?)` → the disconnect text for a record (0.2). A record
can hold the player's license; do not show it to players.

Every record also fires the server-local event `aeterna_guard:violation` (`src`, `check`, `mode`, `action`, `detail`,
`at`).

## Blocked because X → fix / ถูกบล็อกเพราะ X → แก้แบบนี้

Find the record with `aeterna_guard_audit`, then run `aeterna_guard_why <code>`: it prints the same reason and fix as
this table. "Bypass" means the ACE `aeterna.guard.bypass.<check>`, a group in `Config.bypass.groups`, or
`aeterna_guard_exempt` (section below). Rows marked **no bypass** stay blocked in both modes.

| Check | Audit `detail` says | What happened | What you can change |
| --- | --- | --- | --- |
| `event` | `bad source` | The event came from no connected player (a server-side trigger or a forged source) | Nothing to tune; find who triggers the event. **No bypass** |
| `event` | a schema error (`amount: type`, `amount: max 10`, …) | The payload did not match the event's schema | Fix the client code that sends it, or the schema in the resource that registers the event. **No bypass** |
| `event` | `ace aeterna.…` | The player lacks the ACE the event requires | `add_ace` for the right group. **No bypass** |
| `event` | `rate 10/10000` | More calls than the event's rate (`max`/`windowMs`) | The event's `rate` option or `Config.event.defaultRate`; `aeterna_guard_mode_event`; bypass |
| `event` | `far 123` / `far` | The player was farther from the event's point than `near.maxDist` | The event's `near` option; bypass |
| `event` | `bucket` | The player was in another routing bucket | The event's `bucket` option; bypass |
| `explosion` | `count 6/5` | More explosions in the window than `Config.explosion.perPlayer` | `Config.explosion.perPlayer`; `aeterna_guard_mode_explosion`; bypass |
| `explosion` | `type 7 count 1` | An explosion type listed in `Config.explosion.blockTypes` | Remove the type from `blockTypes` if your server uses it; bypass |
| `entity` | `count 31/30` | The client created more networked entities in the window than `Config.entity.perPlayer` | Raise `Config.entity.perPlayer` (ambient traffic counts; read the audit before you enforce); `aeterna_guard_mode_entity`; bypass |
| `entity_model` | `count 3/2` | More of one model than its `Config.entity.models` window | That model's entry in `Config.entity.models`; `aeterna_guard_mode_entity_model`; bypass |
| `entity_model` | `not allowed` | A model set to `false` in `Config.entity.models` | Remove the `false` entry; bypass |
| `entity_model` | `unlisted` | A model not in the list while `Config.entity.unlisted = 'record'` | Add the model, or set `unlisted = 'count'`; bypass |
| `money` | `cap_call` | One add was larger than `Config.money.perCall` for that account | `Config.money.perCall`; `aeterna_guard_mode_money`; bypass |
| `money` | `cap_window` | Adds in the window went over `Config.money.perWindow` | `Config.money.perWindow`; `aeterna_guard_mode_money`; bypass |
| `command` | `ace aeterna.…` | The caller lacks the command's tier ACE | `add_ace` for the right group. **No bypass** |
| `command` | `rate 5/10000` | More calls than `Config.command.defaultRate` | `Config.command.defaultRate`; `aeterna_guard_mode_command`; bypass |
| `watchdog` | `stopped <resource>` / `manifest changed <resource>` | A resource in `Config.watchdog.resources` stopped or its file list changed | Nothing, if you did it; otherwise check who restarted or edited it. Records only, never blocks |

A bypassed failure is still recorded, with `action = 'bypassed'` and `via ace|group|exempt` after the detail.

## Bypass and exemptions / ข้ามการตรวจสำหรับ staff (0.2)

A staff member who trips a check can be let through **for that check only**. The bypass is looked up only after a
check failed, so a player who passes every check costs nothing extra. A bypassed failure is still recorded, with
`action = 'bypassed'` and the reason (`via ace`, `via group`, `via exempt`), so every pass is visible in
`aeterna_guard_audit`.

Checks that can be bypassed: `event` (rate, distance, bucket), `explosion`, `entity`, `entity_model`, `money` (caps),
`command` (rate). A fake source, a payload that fails its schema, an event's own ACE and a command tier are **never**
bypassed.

Three ways, checked in this order:

1. ACE: `add_ace group.admin aeterna.guard.bypass allow` (every check) or `aeterna.guard.bypass.<check>` (one check).
2. Framework group: `Config.bypass.groups`. ESX reads the player's group; on Qbox use ACE (Qbox groups are ACE
   principals).
3. Temporary exemption: `aeterna_guard_exempt 12 entity 30 building the event stage`. It ends by itself, is gone after
   a restart, and every grant, removal and expiry is recorded. Other resources may call the `exempt` export only when
   `Config.exempt.resources` lists them.

## Record codes and the disconnect message / รหัสบันทึกและข้อความตอนเตะ (0.2)

Every record gets a short code (`g17a`). `aeterna_guard_audit` shows it; `aeterna_guard_why g17a` explains the record
in the server's language (`aeterna_locale`, English or Thai).

When a check drops a player (`aeterna_guard_drop` on, and `drop = true` on that check in `config.lua` or on that event's options), the player sees the code, so a
report to staff can name the record:

- en: `You were disconnected by the server's protection. Code: g17a. Contact staff: <contact>`
- th: `คุณถูกตัดการเชื่อมต่อโดยระบบป้องกันของเซิร์ฟเวอร์ รหัส: g17a ติดต่อทีมงาน: <contact>`

`Config.drop.contact` sets the contact part (a Discord invite, "open a ticket in #support"); empty leaves it out. The
whole text is capped at 250 bytes and the contact is cut first. A Thai character takes 3 bytes, so with the Thai text
keep the contact to about 30 characters (a short invite link or channel name).

## Presets, export and import / ชุดค่าตั้งต้น ส่งออก นำเข้า (0.2)

Nothing here changes a running server: each command prints lines for you to paste and restart.

| Preset | `event` | `command` | `explosion` | `money` | `entity`, `entity_model` | `aeterna_guard_drop` |
| --- | --- | --- | --- | --- | --- | --- |
| `watch` | observe | observe | observe | observe | observe | false |
| `standard` | enforce | enforce | observe | observe | observe | false |
| `strict` | enforce | enforce | enforce | enforce | observe | true |

`aeterna_guard_export` prints one code with the modes and the limits in `config.lua` (rates, caps, model list, bypass
groups, exemption length, contact). Paste it into `aeterna_guard_import` on another server, from the console, to get
the same layout back as `server.cfg` and `config.lua` lines. A code with a wrong prefix, bad base64 or JSON, an unknown
check or an out-of-range value is refused as a whole (`Import rejected (modes.event).`).

## Entity model allowlist / จำกัด entity ตาม model (0.2)

`Config.entity.models` limits how many of one model a player's client may create (`{ max = 2, windowMs = 60000 }`), or
refuses a model from clients entirely (`false`). It is per model, not per resource: for an entity a client creates the
server sees the owner and the model, not which script made it. With the list empty nothing changes. The per-player
`Config.entity.perPlayer` limit still applies on its own.

## Performance / ภาระต่อเซิร์ฟเวอร์

Measured 2026-12-09 with the dev-only [benchmark kit](../../tools/guard-bench/README.md) on a Qbox test server
(FXServer image `fxserver-enhanced` build 180, AMD Ryzen 5 5600X, no players connected), at the commit that added the
repeat counter (below). Each run lasted 30 s. "ms/s" is CPU milliseconds the guard event path used per second, the
figure to compare with a resource monitor.

| Simulated players | Events per player per second | `pass`: ms/s · µs per call · worst 50 ms batch | `flood`: ms/s · µs per call · worst 50 ms batch |
| --- | --- | --- | --- |
| 1 | 2 | 0.39 · — · 0.15 ms | 0.79 · — · 2.4 ms |
| 32 | 2 | 2.21 · 35 · 1.3 ms | 10.5 · 163 · 21.0 ms |
| 64 | 2 | 5.72 · 45 · 73.4 ms¹ | 17.1 · 134 · 22.8 ms |
| 1 | 10 | 0.87 · — · 0.31 ms | 2.53 · — · 2.7 ms |
| 32 | 10 | 5.77 · 18 · 2.6 ms | 28.1 · 88 · 13.7 ms |
| 64 | 10 | 9.82 · 15 · 5.8 ms | 49.7 · 78 · 15.4 ms |

¹ One 73 ms batch in this run; the `pass` path did not change in this commit, and the same row measured 3.5 ms/s with a
3.8 ms worst batch before it. Treat it as a one-off server pause, not a property of the check.

Before the repeat counter, `flood` cost 16.5 / 27.3 / 56.2 / 104.5 ms/s in the 32×2 / 64×2 / 32×10 / 64×10 rows (the
first 0.2 measurement, same server). A repeat of a record the library already wrote within 10 s no longer builds a
record or calls the guard resource; it adds to a count that is sent once a second (spec § 0.2 additions: repeat
counter).

- `pass`: every call passes (source, schema, rate limit) and reaches the handler. This is a normal day.
- `flood`: every call fails its rate limit in `observe`. The first failure of a player on an event in 10 s writes an audit record
  (export to the guard resource, fold check, console log); the rest add to that record's count. The bench does not
  split the remaining extra cost between those steps.
- The one-player rows have too few calls for a per-call figure: the timer's own cost over 600 batches dominates.
- Not measured: the `ace`, `near` and `bucket` checks, the explosion, entity and money checks, and network cost. See the
  kit's README for why and how to repeat the runs.

## Self-tests / การทดสอบตัวเอง

Eight rows in `aeterna_core`'s self-test runner ([spec § Self-tests](../../docs/specs/aeterna_guard.md#self-tests-03)).
None of them touches a real player's money, kicks anyone, registers a real net event or command, or changes a mode.

| Name | Kind | What it checks |
| --- | --- | --- |
| `event_pipeline` | headless | A guarded handler built with a fake source rejects a bad payload and the 11th call in the window |
| `modes_default` | headless | Every check reports the mode its convars give (names only) |
| `audit_record` | headless | One record written and read back with every field within its length |
| `money_caps` | mock | The per-call and per-window caps refuse on a fake ledger and allow a small move |
| `world_limits` | headless | The fake sender `test` over the explosion and entity limits is recorded; cancelled only in `enforce` |
| `command_tiers` | headless | A guarded admin command refuses a source without the ACE and runs for the console |
| `channel_targeted` | ped | `guard.channel.send` reaches only you once and refuses a broadcast |
| `server_cfg` | headless | Compares `sv_scriptHookAllowed` / `sv_entityLockdown` with the recommended block; always PASS, names only |

`AeternaGuard._selftestEvent` and `AeternaGuard._selftestCommand` exist only for these self-tests: they build the
same guarded handler as `guard.event` / `guard.command` without registering anything. Do not use them in your
resource.

## Capabilities

What this resource is allowed to do to your server, from [`oss.json`](oss.json). Keep this table in sync with
`oss.json`; widening a capability needs maintainer review.

| Capability | Declared |
|---|---|
| HTTP requests | none |
| `ExecuteCommand` | none |
| Registered commands | `aeterna_guard_status`, `aeterna_guard_audit`, `aeterna_guard_reload` |
| Convars read | `aeterna_guard_*`, `sv_scriptHookAllowed`, `sv_entityLockdown` |
| Convars written | none |
| Server net events (accepted from clients) | none |
| Client net events (accepted from the server) | `aeterna_guard:cl:selftestPing` (self-test `channel_targeted` only) |
| NUI | no |
| Database tables | none (no DDL) |
| Files written | none (audit and watchdog state in resource KVP) |

## Verify before you install

Every release zip is built in CI and carries a build-provenance attestation. Check both before you put it on your
server:

```sh
gh attestation verify aeterna_guard-<version>.zip --repo aeterna/nakara-oss --signer-workflow aeterna/nakara-oss/.github/workflows/release.yml
sha256sum -c SHA256SUMS --ignore-missing
```

## Tests

From the repository root:

```sh
busted --config-file=.busted
```

A dev-only red-team kit (a demo resource and a client script that sends bad calls) lives in
[`tools/guard-redteam/`](../../tools/guard-redteam/); it is never part of a release zip.

## Support scope / ขอบเขตการรองรับ

- **Supported / รองรับ:** FXServer Enhanced with `aeterna_core`; Qbox and ESX Legacy 1.16.x through `AeternaCore.fw`
  for money caps.
- **Not supported / ไม่รองรับ:** events not registered through `guard.event`; framework money calls outside
  `AeternaCore.fw`; client-side cheat detection.

## License

MIT. See [LICENSE](../../LICENSE).

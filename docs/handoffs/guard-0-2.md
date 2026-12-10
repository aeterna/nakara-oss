# Handoff — `aeterna_guard` 0.2 staff tooling (plan O)

Written by: Claude Code - Claude Opus 5.5 · 2026-12-08 · plan: the owner's plan doc (plan O) · spec: [`docs/specs/aeterna_guard.md`](../specs/aeterna_guard.md) § 0.2 additions

## Status now

| Item | State | Evidence |
| --- | --- | --- |
| G0 (Q1–Q5) | owner answered 2026-12-08, every recommendation | plan doc |
| O1 bypass (ACE · framework group · exemption) | live-tested on Qbox b180 2026-12-08 (ACE, exemption); ESX group path not live-tested (see Live test) | specs `lib_bypass_spec.lua`, `server_bypass_spec.lua`, core `fw_*_spec.lua` |
| O2 exemptions (`aeterna_guard_exempt`, exports) | live-tested on Qbox b180 2026-12-08 | `server_exempt_spec.lua` |
| O3 `fivem-devkit guard-migrate` | on `dev` (#135) | `test/commands/guard-migrate.test.js` |
| O4 entity model allowlist (`entity_model`) | live-tested on Qbox b180 2026-12-08 | `server_limits_spec.lua` |
| O5 record numbers · `aeterna_guard_why` | live-tested 2026-12-08 on ESX P3 (console) and Qbox b180 (in-game drop record `g17a`, Thai `why`) | `o5_records_spec.lua`, `why_spec.lua`, `server_commands_spec.lua` |
| O6 disconnect message (code + owner contact) | on `dev` (#140); wording approved by the owner in chat 2026-12-08; live-tested on Qbox b180 2026-12-08 with the owner in game (Thai screen matched) | `server_drop_spec.lua` |
| O7 presets · export · import | live-tested on ESX P3 2026-12-08 (console; round trip byte-identical) | `server_share_spec.lua` |
| O8 Tickets guard counts page · Discord digest | live-tested 2026-12-10 (section Live test O8): page counts matched the DB, digest arrived in `#oss-test`, `last_sent_at` set | `tickets` vitest (`pulse-guard.test.ts`, `guard-alerts.test.ts`, web `guard.test.tsx`), migration `0003_guard_alerts` |
| O9 benchmark kit + numbers | kit `tools/guard-bench` (engineer run `20261209-185028-b6d65a`); measured 2026-12-09 on P3 Qbox (fxserver-enhanced b180), numbers in the guard README § Performance | `tools/guard-bench/spec/logic_spec.lua` (busted 14/0, not in CI) |
| O10 docs | guard README "Blocked because X → fix"; `docs/guard-is-not-an-anticheat.md` (names no product; brand scan 0 hits) | owner reviews the wording in the PR |
| O12 repeat counter (flood cost) | owner chose 2026-12-09 to fix before 0.2.0; engineer runs `20261209-200435-1cafce` (code) · `20261209-201136-9eb0b7` (Q3 amendments) · two spec-only fixes; Q3 by a second model twice (round 2: no defects); re-measured on P3 Qbox b180, guard README § Performance updated; on `dev` (#143, `ce1218b`) | `o12_repeats_spec.lua` |
| O11 release 0.2.0 | version bump PR (guard `0.2.0`, core `0.3.0-pilot.2` for `fw.group`) | owner merges, promotes `dev` → `main`, runs `release.yml` for `core` then `guard` |

Every code commit carries `Delegated-Run:`; review: Q3 by a second model found one blocker (the library read the
caller resource's global `Config` for group bypass), fixed in `03911f2` before the PR.

## Resume here

State 2026-12-10: every row O1–O10 and O12 is on `dev`; O8 passed its live test; O11 is the release PR
(`release/guard-0-2-0`). Left for the owner: merge it, promote `dev` → `main`, then run `release.yml` with package
`core` and then `guard` (core first: guard's ESX group bypass needs `fw.group`). After that the plan is closed.

Optional, only if the owner asks: a cheaper repeat-counter key (truncate only, no `cleanText`), then re-measure
(Benchmark after O12: 34.6 vs 49.7 ms/s at 64×10 `flood`).

Cleanup left: worktrees `guard-o-spec`, `guard-o-w1`, `guard-o-w2` (local tips are pre-rebase, so `tools/closeout`
refuses them; content is in #135/#140) meet the 7-day rule from 2026-12-16 (`tools/closeout --stale --delete`).

Live-test tooling for a re-run (outside git): `.claude/p3-smoke/guard02w2/` (`p3-guard02w2.ps1 -fw qbox|esx
-deploy|-undo`, `stage/gdiag` with `gd_rec`, `gd_droptext`, `gd_flood`) and `.claude/p3-smoke/p3-run.ps1`
(console via the `p3run` trigger file). Method: `docs/maintainers/live-test.md` § Zero-click test. The test
containers on pik-windows are shared: check who holds the port first (org §3.3).

## Live test O8 (2026-12-10, `dev` `ce6527e`)

Zero-click except four owner steps (paste the bot token and client secret, log in, create a pair code, paste the
webhook URL). Setup: Tickets test stack on pik-windows (`C:\aeterna-tickets-test`, image built from `dev`, migrations
0001–0003 applied), P3 Qbox staged with `aeterna_core`, `aeterna_guard`, `aeterna_pulse` and `nakara_tickets` from
`dev` (`.claude/p3-smoke/o8/p3-o8.ps1 -deploy|-undo`), on docker network `aeterna-tickets-net`.

| Step | Result |
| --- | --- |
| `nakara_tickets pair <code>` on the P3 console | `Successfully paired with guild "AETERNA Game"`; server confirmed in the dashboard |
| Pulse on for the guild | `pulse_settings.enabled = t` |
| `gd_rec` from the console | `pulse_events`: `guard_count` `{check: event, n: 1}` and `{check: money, n: 1}` at 01:45:09 UTC |
| Guard page, 7 days | totals event 1, money 1; daily rows for 2026-12-10, same as the DB |
| Alerts on (event + money, 15 min, webhook in `#oss-test`) | digest at 08:50 local: `FiveM Server · event · 1` and `FiveM Server · money · 1`; `last_sent_at` 01:50:26 UTC |

Seen: two `gd_rec` runs within 10 s gave the same record ids and a count of 1 per check, because a repeat inside the
fold window does not fire `aeterna_guard:violation` again. That is the 0.2 fold design, not a loss.

Removed afterwards: P3 staging (`-undo`, off the tickets network, containers stopped), the guild's Guard alerts
(disabled, webhook cleared in Tickets) and the webhook "Guard digest (O8 test)" in `#oss-test`. Left in P3 KVP: the
`nakara_tickets` pairing and the `aeterna_pulse` salt.

**Kept as a test bench (owner 2026-12-10, relayed by the Rongroi session):** the Tickets stack and its secrets on
pik-windows, `tailscale serve :8443`, and the AETERNA Game app's redirect
`https://pik-windows.tail341cd2.ts.net:8443/auth/callback` with the Server Members and Message Content intents. Handed
to the Rongroi R5.3 test the same day. The bot token is the one the release bot uses: resetting it breaks release
posts until that env file is updated.

## Short rules for other sessions

- The guard library (`@aeterna_guard/lib/server.lua`) runs inside other resources: it must never read `Config`; ask
  the guard resource through an export (`groupBypass`, `isExempt`, `exempt`).
- A bypass never skips a fake source, a schema failure, an event's own ACE or a command tier.
- New checks start in `observe` (owner, 2026-12-08, Q2).
- Nothing in this package may hold a heuristic, tuned threshold, identity check or ban (ADR 0007 decision 3). A ban
  package (`aeterna_sanction`) is not in this plan (owner, Q3).
- Public copy never names the paid competitor; say "paid runtime anticheat" (owner, Q4).
- Since O5 the library hands records to the guard with `exports.aeterna_guard:append(record) -> id`; the
  `aeterna_guard:record` event is only the fallback. Specs that count records read `GuardAudit`, not emitted events.
- Event and command rate records carry `limit` and `windowMs` but no `value`: `AeternaCore.rateLimit` has no count.
- The kick text comes from the guard resource (`exports.aeterna_guard:dropText(id)`), never from the rule text.
- `fivem-devkit check` reads `Config.` / `AeternaCore.` / `AeternaGuard.` inside locale strings as global reads:
  name settings as "event.defaultRate in config.lua" instead.

## Owner's open items

- Merge the O11 release PR, promote `dev` → `main`, run `release.yml` for `core` then `guard`.
- Tickets deploy needs migration `0003_guard_alerts` (adds table `guard_alerts`); alerts stay off until a guild turns
  them on.
- ESX group bypass live test, once ESX Legacy runs on Lua 5.5 (b180+): `exports.aeterna_core:fw_group(src)` returns
  the player's group and `Config.bypass.groups` lets that group through (see Live test).
- Decide the default `Config.entity.perPlayer` (30 per 10 s) before anyone runs `entity` in `enforce`: one player on
  Qbox went over it 1,172 times in 8 minutes from ambient population alone (see Live test). This is the 0.1 default,
  not a 0.2 change.

## Live test (2026-12-08, branch `8cc4161`)

Method: `docs/maintainers/live-test.md`. Servers on pik-windows: `aeterna-p3-qbox` (:30150, FXServer b180, Qbox) and
`aeterna-esx-test` (:30160, b177, ESX Legacy reporting 1.16.3). Test copies only: `aeterna_core` + `aeterna_guard` from
the branch, a throwaway diagnostics resource `gdiag` and the `p3run` console runner, guard config set to
`bypass.groups = { admin = { '*' } }`, `exempt.resources = { 'gdiag' }`, `entity.models = { mp_m_freemode_01 = false,
mp_f_freemode_01 = false, adder = { max = 1, windowMs = 60000 } }`, mode `observe`. The owner was in game on Qbox.

| Time (UTC) | Step | Result |
| --- | --- | --- |
| 08:09 | boot, Qbox and ESX (b180) | `aeterna_core`, `aeterna_guard`, `gdiag` started, no script error. ESX itself fails on b180 (Lua 5.5), known |
| 08:10 | `aeterna_core_selftest`, Qbox | guard rows `event_pipeline`, `modes_default` (with `entity_model`), `audit_record`, `server_cfg`, `world_limits`, `command_tiers` PASS · FAIL 0 |
| 08:10 / 08:11 | `GetHashKey` vs `GetEntityModel`, b180 and b177 | both signed 32-bit integers: `adder` = `-1216765807` from both; `mp_f_freemode_01` = `-1667301416` |
| 08:11 | boot, ESX b177 | all started, `[fatal]` 0 · the FiveM client refuses b177 as outdated, so no ESX player could join |
| 08:32 | `fw_group`, Qbox player | `nil` (Qbox adapter returns nil by design); `groupBypass` `false` |
| 08:32 | event rate fail, no bypass | blocked (handler ran 1 of 2) |
| 08:33 | `add_ace group.admin aeterna.guard.bypass.event allow` | `bypassed … via ace`; after `remove_ace`, blocked again |
| 08:33 | `aeterna_guard_exempt 1 event 1 …` (console) | `grant 60s by console` audit; `isExempt` true; rate fail → `bypassed … via exempt` |
| 08:33 | `exports.aeterna_guard:exempt` from `gdiag`, Thai reason | `grant 30s by gdiag: live test ทดสอบ`; `exemptions` count 2 |
| 08:34 | after expiry | `expired` audit for both; `isExempt` false; count 0; rate fail blocked again |
| 08:35 | client-created `adder` twice (rule max 1) | second: `entity_model … count 2/1` |
| 08:35 | client-created ped `mp_f_freemode_01` (rule `false`, negative hash) | `entity_model … not allowed` |
| 08:35 | client-created `zentorno` (unlisted, `count`) | no `entity_model` record |
| 08:36 | `entity_model` exemption, then the ped again | `entity_model bypassed … not allowed via exempt` |

Seen, not measured further: the player's own ped (`mp_m_freemode_01`, rule `false`) gave no `entity_model` record at
join; the cause was not measured. Not tested live: the ESX group path (client refuses b177; ESX fails on b180).
`xPlayer.getGroup` in ESX 1.16 is `function self.getGroup() return self.group end`
(`es_extended/server/classes/player/base.lua`), which the adapter's `pcall(xPlayer.getGroup, xPlayer)` calls correctly.

Cleanup: test copies restored from backups, `gdiag`, `p3run`, the server.cfg lines and the temporary desktop shortcut
removed, all three test containers stopped. No rcon was opened.

## Live test W2 (2026-12-08, branch `d85002d`)

Server: `aeterna-p3-esx` on pik-windows (:30160), because :30150 was in use by the rongroi R9 run
(owner-approved). ESX itself fails to load on this build (`es_extended` const-variable errors, the known
b180+/Lua 5.5 issue); `aeterna_core`, `aeterna_guard`, `p3run` and the throwaway `gdiag` started cleanly, and
none of the checks below goes through the framework. Config change for the test: `Config.drop.contact` = a Thai
test text. Commands went through the `p3run` trigger file; no rcon was opened.

| UTC | Step | Result |
| --- | --- | --- |
| 10:36 | `gd_rec`: `AeternaGuard.audit` without and with `measure` | `append` returned ids `g7`, `g8` (string) to the caller resource |
| 10:37 | `aeterna_guard_why g7` / `g8` / `g999` / no arg | g7: header, detail, cause, fix lines, no measure line; g8: `measured 60000 of 50000 in 600 s`; g999: not found; usage |
| 10:36 / 10:41 | `exports.aeterna_guard:dropText` (en, then `aeterna_locale th` + restart) | en 168 bytes with code and contact; th exactly 250 bytes, valid UTF-8, code sentence intact, contact cut on a character boundary (`… #supp`); no-code variant also 250 bytes |
| 10:37 | `aeterna_guard_preset watch` / `standard` / `strict` / `nope` | 6 mode lines + drop line each, values as in the spec table; usage on a bad name; nothing applied |
| 10:38 | `aeterna_guard_export` | `aeterna-guard:1:…` 944 chars; decodes to the live modes, drop and config |
| 10:38–10:39 | `aeterna_guard_import`: own export · numeric model keys + Thai contact · bad mode · bad JSON · bad prefix · bad base64 · no arg | prints `set` lines + `Config.*` lines (numeric keys as `[-1216765807] = false`); rejected `(modes.event)`, `(json)`, `(prefix)`, `(base64)`; usage |
| 10:40 | export again after the imports | byte-identical to the first export: import changed nothing |
| 10:41 | `aeterna_guard_why g8` and `status` in Thai | Thai measure line `วัดได้ 60000 จาก 50000 ใน 600 วินาที`; records survived `restart aeterna_guard` |
| 10:43 | Tickets migrations `0000`–`0003` on a throwaway `postgres:17-alpine` | all apply; `guard_alerts` columns/defaults/FK cascade as in `schema.ts`; FK refuses an unknown guild |

Findings:
- With the Thai locale the code sentence takes ~150 of the 250 bytes, so a contact over about 30 Thai/Latin
  characters gets cut. Behaviour matches the spec (contact cut first); the README should tell owners to keep
  `Config.drop.contact` short (an invite link).
- `tickets/packages/db/migrations/meta/0003_snapshot.json` is missing (0000–0002 have one). The runtime migrator
  only needs the journal, but the next `drizzle-kit generate` would diff against the 0002 snapshot and emit
  `guard_alerts` again. Fixed in `4364e9d` (snapshot generated by drizzle-kit on win, dispatch
  `20261208-104446-c5cc31`; re-run `20261208-104536-a543ee` says `No schema changes`).

In-game part on Qbox b180 (`aeterna-p3-qbox`, :30150 after the R9 run ended), `aeterna_locale th`,
`aeterna_guard_drop true`, the owner in game:

| UTC | Step | Result |
| --- | --- | --- |
| 12:00:21 | `gd_group` | player 1, `bypassed(event)=false` |
| 12:00:38 | `gd_flood 1`: one guarded event, rate 1 per 60 s, enforce, `drop = true`, called twice | handler ran 1 of 2; record `g17a event dropped rate 1/60000` written before the drop |
| 12:00:38 | owner's screen | Thai disconnect message with code `g17a` and the contact text; owner: "ตรงตามที่คาด" |
| 12:01:08 | `aeterna_guard_why g17a` | Thai: `event enforce dropped`, detail, cause and fix lines; no measure line (rate records carry no count, per spec) |
| 12:01:19 | `gd_group` | `players online: 0` |

Seen on the way, not new: ambient population again went over the 0.1 entity default (`count 59/30` records for
player 1); this is the open owner item above.

Still open: O8 against the full Tickets stack (needs the bot token, client secret and a test webhook from the
owner). Cleanup: both servers restored from `prev-guard02w2` (`-undo`), `gdiag`/`p3run`/server.cfg lines removed,
all four containers stopped, `guard02w2.tar` deleted, throwaway Postgres removed. No rcon was opened.

## Benchmark (2026-12-09, branch `feat/guard-o-w3`)

Server: P3 Qbox container `aeterna-p3-qbox` (image `game-server-fxserver-enhanced:b180`), AMD Ryzen 5 5600X, no
players. Staged with `.claude/p3-smoke/guardbench/p3-guardbench.ps1` (outside git; backup + `-undo`), commands through
`p3-run.ps1` (no rcon). Results: guard README § Performance.

Raw result lines (server console, prefix `[aeterna_guard_bench]` removed; two runs repeated after `busy`):

```text
micro calls=100000 cpu_ms=14722.079 us_per_call=147.221
micro calls=100000 cpu_ms=14625.020 us_per_call=146.250
result players=1 perSecond=2 scenario=pass calls=60 handled=60 cpu_ms=12.996 ms_per_s=0.433 us_per_call=216.600 worst_tick_ms=0.136 ticks=600
result players=32 perSecond=2 scenario=pass calls=1920 handled=1920 cpu_ms=73.534 ms_per_s=2.451 us_per_call=38.299 worst_tick_ms=1.127 ticks=600
result players=64 perSecond=2 scenario=pass calls=3840 handled=3840 cpu_ms=104.156 ms_per_s=3.472 us_per_call=27.124 worst_tick_ms=3.790 ticks=600
result players=1 perSecond=10 scenario=pass calls=300 handled=300 cpu_ms=27.142 ms_per_s=0.905 us_per_call=90.473 worst_tick_ms=0.435 ticks=600
result players=32 perSecond=10 scenario=pass calls=9600 handled=9600 cpu_ms=188.420 ms_per_s=6.281 us_per_call=19.627 worst_tick_ms=3.386 ticks=600
result players=64 perSecond=10 scenario=pass calls=19200 handled=19200 cpu_ms=279.952 ms_per_s=9.332 us_per_call=14.581 worst_tick_ms=7.596 ticks=600
result players=1 perSecond=2 scenario=flood calls=60 handled=60 cpu_ms=28.529 ms_per_s=0.951 us_per_call=475.483 worst_tick_ms=0.597 ticks=600
result players=32 perSecond=2 scenario=flood calls=1920 handled=1920 cpu_ms=495.139 ms_per_s=16.505 us_per_call=257.885 worst_tick_ms=9.988 ticks=600
result players=64 perSecond=2 scenario=flood calls=3840 handled=3840 cpu_ms=819.653 ms_per_s=27.322 us_per_call=213.451 worst_tick_ms=14.434 ticks=600
result players=1 perSecond=10 scenario=flood calls=300 handled=300 cpu_ms=110.124 ms_per_s=3.671 us_per_call=367.080 worst_tick_ms=1.661 ticks=600
result players=32 perSecond=10 scenario=flood calls=9600 handled=9600 cpu_ms=1684.722 ms_per_s=56.157 us_per_call=175.492 worst_tick_ms=16.042 ticks=600
result players=64 perSecond=10 scenario=flood calls=19200 handled=19200 cpu_ms=3135.953 ms_per_s=104.532 us_per_call=163.331 worst_tick_ms=18.780 ticks=600
```

Findings for the owner:

1. **Fixed by O12 (see § Benchmark after O12).** ~~The `flood` path costs about 10× the `pass` path~~ (163–258 µs against 15–38 µs per call at 32–64 players).
   A rate-limited call in `observe` writes a record through the `append` export, then folding scans recent records and
   the record is logged. One client sending 1,000 guarded events a second would cost the server about 0.2 s of CPU
   per second (estimate from the measured per-call figure, not measured directly). Possible follow-up: count repeats
   in the library before calling the export. That is a code change to `packages/guard`, not in this plan; the owner
   decides.
2. **`AeternaCore.rateLimit` scans every timestamp in the window on each call**, so a limit with a large `max` costs
   more per call (micro run: 147 µs per call with 100,000 entries). With the default limits (`event` 10, `command` 5 per 10 s) a window holds at most 5–10
   entries per player.

## Benchmark after O12 (2026-12-09, branch `feat/guard-o-flood`)

Same server, commands and kit as § Benchmark. Two runs: `0efefcd` (repeat counter without the Q3 amendments) and
`8125252` (final, numbers in the README). The amendments put `cleanText` of subject and detail in the cache key, which
costs part of the gain (64×10 `flood`: 34.6 ms/s at `0efefcd`, 49.7 at `8125252`). A cheaper key (truncate only) is a
possible follow-up; the owner decides. The micro figure (137–158 µs) is the rate-limit window scan of finding 2,
not changed here.

Final `8125252` (prefix removed):

```text
micro calls=100000 cpu_ms=13741.459 us_per_call=137.415
result players=1 perSecond=2 scenario=pass calls=60 handled=60 cpu_ms=11.733 ms_per_s=0.391 us_per_call=195.550 worst_tick_ms=0.145 ticks=600
result players=32 perSecond=2 scenario=pass calls=1920 handled=1920 cpu_ms=66.407 ms_per_s=2.214 us_per_call=34.587 worst_tick_ms=1.276 ticks=600
result players=64 perSecond=2 scenario=pass calls=3840 handled=3840 cpu_ms=171.501 ms_per_s=5.717 us_per_call=44.662 worst_tick_ms=73.447 ticks=600
result players=1 perSecond=10 scenario=pass calls=300 handled=300 cpu_ms=26.227 ms_per_s=0.874 us_per_call=87.423 worst_tick_ms=0.311 ticks=600
result players=32 perSecond=10 scenario=pass calls=9600 handled=9600 cpu_ms=173.001 ms_per_s=5.767 us_per_call=18.021 worst_tick_ms=2.614 ticks=600
result players=64 perSecond=10 scenario=pass calls=19200 handled=19200 cpu_ms=294.663 ms_per_s=9.822 us_per_call=15.347 worst_tick_ms=5.788 ticks=600
result players=1 perSecond=2 scenario=flood calls=60 handled=60 cpu_ms=23.792 ms_per_s=0.793 us_per_call=396.533 worst_tick_ms=2.411 ticks=600
result players=32 perSecond=2 scenario=flood calls=1920 handled=1920 cpu_ms=313.530 ms_per_s=10.451 us_per_call=163.297 worst_tick_ms=20.986 ticks=600
result players=64 perSecond=2 scenario=flood calls=3840 handled=3840 cpu_ms=513.693 ms_per_s=17.123 us_per_call=133.774 worst_tick_ms=22.766 ticks=600
result players=1 perSecond=10 scenario=flood calls=300 handled=300 cpu_ms=76.023 ms_per_s=2.534 us_per_call=253.410 worst_tick_ms=2.703 ticks=600
result players=32 perSecond=10 scenario=flood calls=9600 handled=9600 cpu_ms=842.121 ms_per_s=28.071 us_per_call=87.721 worst_tick_ms=13.723 ticks=600
result players=64 perSecond=10 scenario=flood calls=19200 handled=19200 cpu_ms=1492.120 ms_per_s=49.737 us_per_call=77.715 worst_tick_ms=15.387 ticks=600
```

Intermediate `0efefcd`:

```text
micro calls=100000 cpu_ms=15781.711 us_per_call=157.817
result players=1 perSecond=2 scenario=pass calls=60 handled=60 cpu_ms=12.856 ms_per_s=0.429 us_per_call=214.267 worst_tick_ms=0.457 ticks=600
result players=32 perSecond=2 scenario=pass calls=1920 handled=1920 cpu_ms=67.253 ms_per_s=2.242 us_per_call=35.028 worst_tick_ms=1.214 ticks=600
result players=64 perSecond=2 scenario=pass calls=3840 handled=3840 cpu_ms=91.708 ms_per_s=3.057 us_per_call=23.882 worst_tick_ms=2.232 ticks=600
result players=1 perSecond=10 scenario=pass calls=300 handled=300 cpu_ms=26.477 ms_per_s=0.883 us_per_call=88.257 worst_tick_ms=0.655 ticks=600
result players=32 perSecond=10 scenario=pass calls=9600 handled=9600 cpu_ms=169.810 ms_per_s=5.660 us_per_call=17.689 worst_tick_ms=1.061 ticks=600
result players=64 perSecond=10 scenario=pass calls=19200 handled=19200 cpu_ms=272.508 ms_per_s=9.084 us_per_call=14.193 worst_tick_ms=5.186 ticks=600
result players=1 perSecond=2 scenario=flood calls=60 handled=60 cpu_ms=23.266 ms_per_s=0.776 us_per_call=387.767 worst_tick_ms=3.594 ticks=600
result players=32 perSecond=2 scenario=flood calls=1920 handled=1920 cpu_ms=245.635 ms_per_s=8.188 us_per_call=127.935 worst_tick_ms=2.626 ticks=600
result players=64 perSecond=2 scenario=flood calls=3840 handled=3840 cpu_ms=392.119 ms_per_s=13.071 us_per_call=102.114 worst_tick_ms=4.384 ticks=600
result players=1 perSecond=10 scenario=flood calls=300 handled=300 cpu_ms=61.354 ms_per_s=2.045 us_per_call=204.513 worst_tick_ms=0.889 ticks=600
result players=32 perSecond=10 scenario=flood calls=9600 handled=9600 cpu_ms=615.307 ms_per_s=20.510 us_per_call=64.094 worst_tick_ms=10.531 ticks=600
result players=64 perSecond=10 scenario=flood calls=19200 handled=19200 cpu_ms=1038.683 ms_per_s=34.623 us_per_call=54.098 worst_tick_ms=14.931 ticks=600
```

## Rollback

Revert the squash commit of the PR on `dev`. No storage, KVP key or convar was renamed; the new convar
`aeterna_guard_mode_entity_model` and config keys default to "change nothing".

## Log

| When | What |
| --- | --- |
| 2026-12-08 | G0 answered; spec 0.2 (`23b896b`), core `fw.group` doc (`e3ac44e`) |
| 2026-12-08 | W1: 5 engineer lanes on agy (L1a `20261208-134642-9871e3`, L1b `20261208-134642-39c84a`, L2 `20261208-134926-d51576` after a `diff-too-large` refusal, L3 `20261208-134517-425d9a`, L4 `20261208-134516-6605d3`) |
| 2026-12-08 | Integration on `feat/guard-o-w1`; fix runs F1 (`20261208-135134-643850`), F2 (`20261208-135134-99593c`); Q3 review; fix runs G1 (`20261208-135728-9ce67d`), G2 (`20261208-135728-83c3a7`), F3 |
| 2026-12-08 | Rebased on `dev` (`8cc4161`); live test on Qbox b180 with the owner in game (section Live test) |
| 2026-12-08 | W2 contracts (`811983f`, O6 amendment `97bbb17`, Q3 follow-ups); lanes on agy split after `diff-too-large` refusals: L5a `20261208-164731-c8dec6` (+ fixes `165200-686e60`, `165445-12d4c1`), L5b `20261208-165705-cb8dff` (+ fixes `170130-f18743`, `…`), L6 `20261208-170504-bd066c` (+ fix `170902-273375`), L8w-a `164539-3d786a`, L8w-b `164824-a7e209`, L8s-a `164652-975677`, L8s-b `165010-c1fcdd` (+ fixes, `170902-879b36`, `171350-55682a`) |
| 2026-12-08 | Q3 review of O5 + O8 (second model): no blocker; 8 findings fixed (drop keeps measure, rate value dropped, export of `guard_alerts`, `last_sent_at` reset, changed-field audit, page state, web test) |
| 2026-12-08 | Owner approved the O6 disconnect wording in chat |
| 2026-12-08 | L7 `20261208-171209-45356d`; Q3 of O6 + O7: no blocker, fixed numeric model keys, Thai contact length, sanitised error key, export cap (`171813-1cb415`) |
| 2026-12-08 | Local CI on `3c5def1` (Mac): `npm run ci` exit 0 · busted 1702/0 · check 0 · kit graph 0 · safety 0 errors (2 pre-existing warnings) · DCO OK · tickets on win (`776c3e8`, dispatch `20261208-101143`…): typecheck 0 · web build 0 · vitest 86 files / 467 tests. `npm run ci` on win fails only on busted (win has Lua 5.1, fleet handoff) |
| 2026-12-08 | Live test W2, console part, on `aeterna-p3-esx` (section Live test W2); two findings (Thai contact length note, missing drizzle snapshot) |
| 2026-12-08 | Live test W2, in-game drop on Qbox b180 with the owner (record `g17a`, Thai screen matched); servers restored |
| 2026-12-08 | Paused by the owner; resume steps in section Resume here |
| 2026-12-09 | #135 merged (`ac82330`); W2 rebased, local CI green (Mac + win), README/changelog for O5–O7, PR #140 opened |
| 2026-12-09 | #140 merged (`c42735f`). W3: spec O9–O10 (`41e0eac`), bench kit L9 `20261209-185028-b6d65a` (first try refused: branch not pushed), O10 docs, benchmark on P3 Qbox 11:55–12:06 server-log time (14 runs; 2 repeated after `busy`), server restored |
| 2026-12-09 | #142 merged (`2fc5171`). Owner chose to fix the flood cost before 0.2.0: spec O12 (`f1b35fb`), runs `20261209-200435-1cafce` + `20261209-200720-6f390c` (test), Q3 (4 findings) → amendments spec (`f6525a7`), runs `20261209-201136-9eb0b7` + `20261209-202319-a7969c` (test), Q3 round 2 no defects; bench twice on P3 Qbox, server restored |
| 2026-12-09 | #143 merged (`ce1218b`). Paused by the owner; resume steps in section Resume here (O8 → O11) |
| 2026-12-10 | Cleanup via `tools/closeout` (owner approved): pause/w3/flood + 32 delegate runs. O8 live test passed (section Live test O8); test bench kept. O11 release PR: guard 0.2.0, core 0.3.0-pilot.2 |

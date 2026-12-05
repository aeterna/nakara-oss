# Cross-package events (Starter Kit 0.3)

The events one `aeterna_*` package fires for another to hear. A package may listen to an event only along an edge in
ADR 0006 decision 5 (optional edges: local events only). Payloads are plain tables; every field below is present
unless marked optional. Adding a field is allowed in a minor version; renaming or removing one is not.

Written by: Claude Code - Claude Opus 5.5 (2026-12-05) · Related: ADR 0006, ADR 0007

## Server side

| Event | Fired by | Payload | Heard by |
| --- | --- | --- | --- |
| `aeterna_core:fw:playerLoaded` (local bus) | `aeterna_core` | `src` | firsthour, pulse, guard (gate does not listen (decided 2026-12-05, Orchestrator)) |
| `aeterna_core:fw:playerUnloaded` (local bus) | `aeterna_core` | `src` | firsthour, pulse, guard |
| `aeterna_core:fw:moneyChanged` (local bus) | `aeterna_core` | `{ src, account = 'cash' \| 'bank', delta = integer (negative for a removal), reason = string, balance = number }`, fired after each successful `fw.money.add`/`remove` (decided 2026-12-05, Orchestrator) | guard |
| `aeterna_firsthour:stepDone` | `aeterna_firsthour` | `{ src, step = string, index = integer, total = integer, at = unix }` | pulse |
| `aeterna_firsthour:finished` | `aeterna_firsthour` | `{ src, at = unix, seconds = integer }` | pulse |
| `aeterna_gate:approved` | `aeterna_gate` | `{ identifier = string, by = 'tickets' \| 'console', at = unix }` (no player source: may arrive while the player is offline) | pulse |
| `aeterna_gate:revoked` | `aeterna_gate` | `{ identifier = string, at = unix }` | pulse |
| `aeterna_guard:violation` | `aeterna_guard` | `{ src, check = string, mode = 'observe' \| 'enforce', action = 'recorded' \| 'blocked' \| 'dropped', detail = string (≤ 200 chars, no payload dump), at = unix }` | pulse (count only) |

`aeterna_pulse` hears the firsthour, gate and guard events along optional, local-events-only edges to those three
packages (decided 2026-12-05, Orchestrator). `aeterna_core:fw:*` events travel on the core bus (`AeternaCore.on`). The others are `TriggerEvent` on the server,
never net events: a client cannot fire them.

## Client side

| Event | Fired by | Payload | Heard by |
| --- | --- | --- | --- |
| `aeterna_firsthour:hint` | `aeterna_firsthour` | `{ text = string, step = string }` | none in 0.1: firsthour shows the hint as its own toast; notify does not listen (decided 2026-12-05, Orchestrator) |

## Tickets bridge (ADR 0006 decision 7)

| Name | Direction | Payload |
| --- | --- | --- |
| `sendEvents('pulse', events)` | game server → Tickets | array of `{ type, player = sha256hex (per-player types only), at = unix, data = table (≤ 1 KB) }`; see the type table below |
| `sendEvents('gate', events)` | game server → Tickets | array of `{ type = 'link_code', code = string, player = sha256hex, name = string, at = unix }` |
| action `gate.approve` | Tickets → game server | `{ identifier = string }`; result `data = { stored = 'discord' \| 'license', identifier = string }` (the identifier actually stored, so Tickets can revoke it later) (decided 2026-12-05, Orchestrator) |
| action `gate.revoke` | Tickets → game server | `{ identifier = string }` |

### Pulse event types

`player` is required on per-player types and absent on aggregate types (decided 2026-12-05, Orchestrator). Tickets refuses a per-player
event without `player` and an aggregate event with one.

| `type` | Kind | `player` | `data` |
| --- | --- | --- | --- |
| `join` | per-player | required | optional `{ fw }` |
| `leave` | per-player | required | `{ seconds }` |
| `firsthour_step` | per-player | required | `{ step, index, total }` |
| `firsthour_done` | per-player | required | `{ seconds }` |
| `gate_approved` | per-player | required | none |
| `guard_count` | aggregate | absent | `{ check, n }` |

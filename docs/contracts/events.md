# Cross-package events (Starter Kit 0.3)

The events one `aeterna_*` package fires for another to hear. A package may listen to an event only along an edge in
ADR 0006 decision 5 (optional edges: local events only). Payloads are plain tables; every field below is present
unless marked optional. Adding a field is allowed in a minor version; renaming or removing one is not.

Written by: Claude Code - Claude Opus 5.5 (2026-12-05) · Related: ADR 0006, ADR 0007

## Server side

| Event | Fired by | Payload | Heard by |
| --- | --- | --- | --- |
| `aeterna_core:fw:playerLoaded` (local bus) | `aeterna_core` | `src` | firsthour, gate, pulse, guard |
| `aeterna_core:fw:playerUnloaded` (local bus) | `aeterna_core` | `src` | firsthour, pulse, guard |
| `aeterna_firsthour:stepDone` | `aeterna_firsthour` | `{ src, step = string, index = integer, total = integer, at = unix }` | pulse |
| `aeterna_firsthour:finished` | `aeterna_firsthour` | `{ src, at = unix, seconds = integer }` | pulse |
| `aeterna_gate:approved` | `aeterna_gate` | `{ identifier = string, by = 'tickets' \| 'console', at = unix }` (no player source: may arrive while the player is offline) | pulse |
| `aeterna_gate:revoked` | `aeterna_gate` | `{ identifier = string, at = unix }` | pulse |
| `aeterna_guard:violation` | `aeterna_guard` | `{ src, check = string, mode = 'observe' \| 'enforce', action = 'recorded' \| 'blocked' \| 'dropped', detail = string (≤ 200 chars, no payload dump), at = unix }` | pulse (count only) |

`aeterna_core:fw:*` events travel on the core bus (`AeternaCore.on`). The others are `TriggerEvent` on the server,
never net events: a client cannot fire them.

## Client side

| Event | Fired by | Payload | Heard by |
| --- | --- | --- | --- |
| `aeterna_firsthour:hint` | `aeterna_firsthour` | `{ text = string, step = string }` | notify (optional edge: shows a toast when present) |

## Tickets bridge (ADR 0006 decision 7)

| Name | Direction | Payload |
| --- | --- | --- |
| `sendEvents('pulse', events)` | game server → Tickets | array of `{ type = 'join' \| 'leave' \| 'firsthour_step' \| 'firsthour_done' \| 'gate_approved' \| 'guard_count', player = sha256hex, at = unix, data = table (optional, ≤ 1 KB) }` |
| `sendEvents('gate', events)` | game server → Tickets | array of `{ type = 'link_code', code = string, player = sha256hex, name = string, at = unix }` |
| action `gate.approve` | Tickets → game server | `{ identifier = string }` |
| action `gate.revoke` | Tickets → game server | `{ identifier = string }` |

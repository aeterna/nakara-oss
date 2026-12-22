# aeterna_pulse

Play-session events for retention numbers in the AETERNA Starter Kit 0.3 ([spec](../../docs/specs/aeterna_pulse.md) · [ADR 0006](../../docs/adr/0006-kit-0-3-framework-bridge-and-pilot.md)). Pulse answers "do players come back?": it records small session events, replaces the player's identity with a salted hash, and sends them in batches to the paired Tickets instance.

**Pilot:** this package is part of Starter Kit 0.3, released as a pilot (pre-release `0.1.0-pilot.1`) without a full live test ([ADR 0006](../../docs/adr/0006-kit-0-3-framework-bridge-and-pilot.md) decision 11). What was tested and what was not: [the kit's pilot table](../../kits/starter/README.md#pilot). Report breakage with the [Pilot bug](https://github.com/aeterna/nakara-oss/issues/new?template=pilot-bug.yml) template; vulnerabilities go through [SECURITY.md](../../SECURITY.md).

## What it does

- **Records sessions, not profiles.** `join`, `leave`, first-hour steps, Gate approvals and Guard counts are small events. There are no per-player profiles, leaderboards or cohort exports in 0.1.
- **No raw identifiers leave the server.** Each event carries a SHA-256 hash of the license identifier, salted per server. The salt stays on the game server.
- **Queue state.** `exports.aeterna_pulse:queued()` and `exports.aeterna_pulse:lastSend()` (server) return how many events wait and what happened to the last batch.
- **Sends through Tickets.** Batches go out with `exports.nakara_tickets:sendEvents('pulse', batch)`; Pulse has no HTTP, no database tables and no client scripts of its own.
- **Off by default.** Nothing is recorded or sent until the owner pairs Tickets and sets `aeterna_pulse_enabled true`.

## Install

```cfg
ensure aeterna_core
ensure nakara_tickets          # paired (ADR 0003)
ensure aeterna_pulse
set aeterna_pulse_enabled true
```

Keep `aeterna_pulse` in `nakara_tickets`' `config.json` `eventsAllowlist` (the default). `aeterna_firsthour`, `aeterna_gate` and `aeterna_guard` are optional: Pulse listens only to their server-local events and works with any of them absent.

## Configuration

The enabled switch is a server convar: `aeterna_pulse_enabled` (`false` by default).

`config.lua` ships these defaults:

| Key | Default | Meaning |
|---|---|---|
| `Config.flushSeconds` | `60` | Send a batch at least this often while events are waiting, in seconds (at most `600`) |
| `Config.batchMax` | `200` | Events per batch (the bridge's limit, ADR 0006 decision 7) |
| `Config.batchBytes` | `60000` | A batch is cut before its JSON passes this size (bridge limit 64 KB) |
| `Config.queueMax` | `2000` | Events kept in memory while Tickets is unreachable; the oldest leave first, with one `warn` per flush |
| `Config.minSessionSeconds` | `30` | A `leave` after a shorter session is still sent; Tickets ignores sessions under this for "median session" (it is passed in `data`) |
| `Config.firsthour` | `true` | Forward first-hour steps and finishes |
| `Config.gate` | `true` | Forward Gate approvals |
| `Config.guardCounts` | `true` | Forward Guard violation counts per check |

## What is recorded

| Type | When | `data` |
|---|---|---|
| `join` | A character loaded (or `playerJoining` in standalone) | `{ fw = 'qbx' \| 'esx' \| 'standalone' }` |
| `leave` | Logout or drop after a `join` of the same source | `{ seconds = integer }` session length |
| `firsthour_step` | `aeterna_firsthour:stepDone` | `{ step, index, total }` |
| `firsthour_done` | `aeterna_firsthour:finished` | `{ seconds }` |
| `gate_approved` | `aeterna_gate:approved` | none |
| `guard_count` | Every flush, per check with records in the window | `{ check, n }`; aggregate, so no `player` field |

Per-player events use the envelope `{ type, player, at, data? }`; `at` is when the event happened, not when it was sent. `guard_count` is `{ type, at, data }` with no player. A server stop sends no `leave` for players who were online: Tickets closes an open session at the next `join` of the same hash or after 12 hours.

## Identity and hashing

- `player` is the lowercase hex of `SHA-256(salt .. ':' .. license)`, where `license` is the full `license:<hex>` identifier. A player with no license identifier is not recorded.
- The salt is 32 bytes from Node's `crypto.randomBytes`, created on the first start with Pulse enabled and stored in server KVP `aeterna_pulse:salt:v1` as hex. It is never logged, printed, sent or included in a self-test report.
- The same player always gets the same hash on the same server, so Tickets can count returns. Two servers have different salts and therefore different hashes. Deleting the salt key makes every player look new.
- **Pseudonymous, not anonymous.** Tickets cannot recover the license from the hash without the salt, which only the game server holds. The game server owner can recompute a hash from a license, so this is pseudonymous data, not anonymous data. The [privacy template](../../tickets/deploy/PRIVACY-TEMPLATE.md) still needs the owner's policy text; legal review has not been done (ADR 0006 decision 8).

## Batching and stopping

Pulse keeps events in an in-memory queue. Every `Config.flushSeconds`, or as soon as the queue holds `Config.batchMax` events, the oldest events are sent up to `Config.batchMax` and `Config.batchBytes`. A successful send removes them; a failure keeps them at the front and doubles the wait up to 10 minutes. A batch Tickets refuses as invalid (`400`) is dropped with one `error`.

**Queued events are lost when the resource stops.** Pulse attempts one last send on `onResourceStop` without waiting for the result; anything still queued after that is gone. Nothing is written to disk or KVP for the queue.

## Commands

- `aeterna_pulse_status` — console or ACE `aeterna.pulse.admin`: enabled state, queue length, last send time and result.
- `aeterna_pulse_hash <serverId | license identifier>` — console only (source 0): prints the Pulse hash of an online player or of a `license:` identifier. It never prints the salt.

## Erasing one player

Tickets stores only the salted hash, so it cannot match a Discord user to Pulse rows through `deleteUserData`. Those rows leave through `purgeExpired`. To erase one player before then:

1. On the game server console, run `aeterna_pulse_hash <serverId>` for an online player, or `aeterna_pulse_hash license:<hex>` for a license identifier. Copy the 64-character hash it prints.
2. In the Tickets Retention page, open "Erase a player", paste the hash and confirm. This calls `DELETE /api/v1/guilds/:guildId/pulse/players/:playerHash` and deletes that hash's events and player row for every game server of the guild.
3. The hash can come back if the player plays again. To stop a player being recorded, remove them from the server; Pulse has no per-player opt-out in 0.1.

The salt is not printed by any of these steps.

## Support scope

- **Tested target:** FXServer Enhanced with Qbox and ESX Legacy 1.16.x; standalone for `join`/`leave`.
- **FXServer Legacy:** a target but **untested** until a Legacy server is available. Pulse uses only `playerJoining`/`playerDropped` through core's framework events, identifier lookup, server KVP, an export and Node's `crypto`; it has no Prometheus endpoint, metrics convar, HTTP handler or build-specific native.
- **Not supported:** sending to anything but the paired Tickets instance and per-player analytics.

## Capabilities

What this resource is allowed to do to your server, from [`oss.json`](oss.json). Keep this table in sync with `oss.json`; widening a capability needs maintainer review.

| Capability | Declared |
|---|---|
| HTTP requests | none |
| `ExecuteCommand` | none |
| Registered commands | `aeterna_pulse_status`, `aeterna_pulse_hash` |
| Convars read | `aeterna_pulse_enabled` |
| Convars written | none |
| Server net events (accepted from clients) | none |
| Client net events (accepted from the server) | none |
| NUI | no |
| Database tables | none (no DDL) |
| Files written | none |

Pulse uses `aeterna_core` helpers and sends only through the `nakara_tickets` export; it names no framework resource.

## Tests

From the repository root:

```sh
busted --config-file=.busted
```

`spec/config_spec.lua` loads `config.lua` and checks every shipped default against the spec.

## License

MIT. See [LICENSE](../../LICENSE).

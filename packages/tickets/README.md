# nakara_tickets

FiveM game bridge for Nakara Tickets. Connects an FXServer instance to a Nakara Tickets Discord bot / API instance over outbound HTTP.

**Pilot:** this package ships with Starter Kit 0.3, released as a pilot (pre-release `0.2.0-pilot.1`) without a full live test ([ADR 0006](../../docs/adr/0006-kit-0-3-framework-bridge-and-pilot.md) decision 11). What was tested and what was not: [the kit's pilot table](../../kits/starter/README.md#pilot). Report breakage with the [Pilot bug](https://github.com/aeterna/nakara-oss/issues/new?template=pilot-bug.yml) template; vulnerabilities go through [SECURITY.md](../../SECURITY.md).

See [ADR 0003](../../docs/adr/0003-nakara-tickets.md) for architecture and protocol design.

## Features

- Outbound-only HTTP long-polling over global `fetch` (no open server ports, works behind proxies).
- One-time console pairing via `nakara_tickets pair <code>` (`source == 0` enforced).
- HMAC-SHA256 request signing with nonce replay prevention and timestamp skew protection.
- Built-in actions: `player.info`, `player.teleport`, `player.revive`, and `player.give_item`.
- Action extensibility via `exports.nakara_tickets:registerAction(name, schema, fn)`.
- In-memory and KVP action deduplication (repeated actions return previous result without re-execution).

## Built-in Actions

| Action | Required Resource | Exact Framework Call | Description |
|---|---|---|---|
| `player.info` | Standalone (`aeterna_core` optional) | `exports.aeterna_core.fw_player(playerId)` (optional) | Retrieves online player info (name, ping, coords, job). With `aeterna_core` started, adds character `citizenid` and the full `job` table (`name`, `label`, `grade`, `gradeLabel`, `onDuty`). |
| `player.teleport` | Standalone | `SetEntityCoords(ped, x, y, z, ...)` | Teleports player to configured spot from `teleportSpots`. |
| `player.revive` | `qbx_medical` | `exports.qbx_medical.Revive(playerSrc)` | Revives player when downed or dead. Off by default. |
| `player.give_item` | `ox_inventory` | `exports.ox_inventory.CanCarryItem` then `exports.ox_inventory.AddItem` | Gives an allowed item up to configured max count. Off by default. |

Under repo hard rule 5, `qbx_medical` and `ox_inventory` are touched only when `GetResourceState` returns `'started'` and the action is enabled in `config.json`. Neither is listed as a resource dependency.

## Configuration

`config.json`:
- `enabledActions`: list of allowed action names (e.g. `["player.info", "player.teleport"]`). `player.revive` and `player.give_item` are off by default.
- `teleportSpots`: map of named locations `{ "hospital": { "x": ..., "y": ..., "z": ... } }`.
- `giveItem`:
  - `allow`: map of allowed item names to their maximum allowable count per action, e.g. `{ "bandage": 5, "water": 10 }`. Empty `{}` by default.
- `logPrefix`: prefix for console messages.

Convars:
- `nakara_tickets_api`: Base URL of the Nakara Tickets API server (e.g. `https://tickets.example.com`).

## Known issues

- On FXServer the console shows `Uncaught TypeError: Invalid state: Reader released` at pairing and every 30 s (heartbeat).
  FXServer's embedded Node logs it for every `fetch` that sends a request body; the request and its response complete
  normally. See `docs/maintainers/live-test.md`.

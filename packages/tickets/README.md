# nakara_tickets

FiveM game bridge for Nakara Tickets. Connects an FXServer instance to a Nakara Tickets Discord bot / API instance over outbound HTTP.

**Pilot:** this package is a pilot (pre-release `0.2.0-pilot.3`) without a full live test ([ADR 0006](../../docs/adr/0006-kit-0-3-framework-bridge-and-pilot.md) decision 11). It is released on its own and is not in the Starter Kit zip. What was tested and what was not: [the kit's pilot table](../../kits/starter/README.md#pilot). Report breakage with the [Pilot bug](https://github.com/aeterna/nakara-oss/issues/new?template=pilot-bug.yml) template; vulnerabilities go through [SECURITY.md](../../SECURITY.md).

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
- `rongroi`: case-notice forwarding switches (`forward`, `sendReason`), both off by default. See [Rongroi case notices](#rongroi-case-notices).

Convars:
- `nakara_tickets_api`: Base URL of the Nakara Tickets API server (e.g. `https://tickets.example.com`).
- `nakara_tickets_rongroi_retention_days`: how long the bot keeps a forwarded case notice, an integer from 1 to 365 days (default 30).

## Rongroi case notices

While `nakara_rongroi` is started, `nakara_tickets` can forward the Kit's two server-side case events to the
Tickets bot as `rongroi` events. `nakara_rongroi:caseOpened` sends the case id, who opened it (`openedBy`), the
time the pairing code expires and the retention days; `nakara_rongroi:caseSubmitted` sends the case id and the
evidence counts only. No player identifier, finding or report text is copied.

Both switches are off by default in `config.json`:

- `rongroi.forward`: set to `true` to forward the two events while `nakara_rongroi` is started.
- `rongroi.sendReason`: set to `true` to add the `opened` notice's free-text `reason` (at most 200 characters).

The Kit's retention setting is its own KVP and cannot be read from another resource, so a forwarder sets
`nakara_tickets_rongroi_retention_days` (integer 1–365, default 30). The exact field list is
[ADR 0008](../../docs/adr/0008-rongroi-case-notices-in-tickets.md) decision 3.

## Known issues

- On FXServer the console shows `Uncaught TypeError: Invalid state: Reader released` at pairing and every 30 s (heartbeat).
  FXServer's embedded Node logs it for every `fetch` that sends a request body; the request and its response complete
  normally. See `docs/maintainers/live-test.md`.

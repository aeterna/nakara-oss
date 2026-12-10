# ADR 0008 — Rongroi case notices in Nakara Tickets (`nakara_tickets` → `nakara_rongroi`)

- Status: accepted (the owner passed the plan's G0 and decisions D1–D5 on 2026-12-10)
- Date: 2026-12-10
- Related: ADR 0001 (Rongroi Server Kit: in-game staff view, retention, data controller); ADR 0003 (Nakara Tickets);
  ADR 0006 decision 7 (`POST /bridge/v1/events`); `packages/rongroi/README.md` (server-side events)
- Written by: Claude Code - Claude Opus 5.5

## Context

Server staff who use the Rongroi Server Kit (`nakara_rongroi`) learn about a new PC-check case only while they are
in game. Staff asked for a Discord notice when a case is opened or a report arrives, and for a way to look a case up
from Discord. The Kit already emits two server-side events that carry what such a notice needs:

- `nakara_rongroi:caseOpened(caseId, { src, openedBy, reason, expiresAt })`
- `nakara_rongroi:caseSubmitted(caseId, { found, notFound, unmeasured, declined, submittedAt })`

Nakara Tickets already runs a Discord bot for these servers and already takes signed event batches from the game
(ADR 0006 decision 7). The owner decided (2026-12-08, plan Q4) to add the feature to the Tickets bot instead of
running a second bot.

Two rules stood in the way. `AGENTS.md` hard rule 5 forbids resource packages from depending on each other, and
ADR 0006 decision 5 opens `nakara_tickets` only to `aeterna_gate` and `aeterna_pulse`. ADR 0001 places the case view
in game, with each server as the data controller, so any copy of case data outside the server needs a stated limit.

## Decision

1. **One new edge, one direction.** `nakara_tickets` may listen to the two `nakara_rongroi:*` server events above,
   only while `GetResourceState('nakara_rongroi') == 'started'`. It never lists `nakara_rongroi` as a dependency in
   `fxmanifest.lua`, never calls its exports and never sends it events. `nakara_rongroi` does not change and does
   not know `nakara_tickets` exists. No other `nakara_*` edge is opened by this decision.

2. **Off until the owner turns it on, twice.** The game side forwards nothing unless `config.json` has
   `rongroi.forward = true` (default `false`). The bot posts and stores nothing unless the guild has a case channel
   set in the dashboard. Events that reach a guild with no channel are dropped without being stored.

3. **What may leave the server.** A forwarded event carries only:

   | Field | From |
   | --- | --- |
   | `caseId` | the event (32 lowercase hex) |
   | `type` | `opened` or `submitted` |
   | `openedBy` | `opened` only: `staff:<server id>` or `resource:<name>`, as the Kit records it |
   | `at` | the time the listener saw `opened`, or `submittedAt` for `submitted` |
| `expiresAt` | `opened` only: when the pairing code expires |
   | `found`, `notFound`, `unmeasured` | `submitted` only: the evidence counts (non-negative integers) |
| `declined` | `submitted` only: `true` when the player declined the check (the counts are then 0) |
   | `retentionDays` | convar `nakara_tickets_rongroi_retention_days` (1 to 365, default 30). The Kit's own setting is a KVP that another resource cannot read, so an owner who shortens the Kit's retention sets this convar to the same number |
   | `reason` | `opened` only, and only when `config.json` has `rongroi.sendReason = true` (default `false`) |

   Every time (`at`, `expiresAt`) is milliseconds since the Unix epoch, as the Kit records it.

   It never carries the player's server id, name, license or other identifier, an IP or address, a finding, a rule
   name or anything from the report. `reason` is off by default because it is free text written by another resource
   and may name the player.

4. **The bot answers from what it was sent.** The backend keeps one summary row per `(game server, caseId)` with the
   fields above. `/rongroi case <code>` reads that row; it does not ask the game server, so it works while the game
   server is offline and needs no change to `game_actions`. A row is deleted `min(retentionDays, 30)` days after its
   last event. Because a row holds no identifier, a player's delete request in the Kit (`deletePlayerData`) has no
   copy to reach in Tickets.

5. **Short codes.** Notices show the first 8 hex characters of `caseId`. `/rongroi case <code>` accepts 8 to 32 hex
   characters and answers only when exactly one stored case starts with them in that guild.

6. **Who can see.** A new guild setting `rongroi_viewer_role_ids` lists the roles that may run `/rongroi case`. The
   case channel and viewer roles are edited on the dashboard settings page, which stays staff-only like the other
   guild settings. Members with Administrator or Manage Server always may, as with ticket staff
   today. Every notice ends with a line telling staff to open the full case in game with `/rongroi`.

7. **Wording stays evidence, not verdict.** Notices and command replies show counts and state only. They never say
   a player is clean, cheating, safe or suspicious, and never add a score (`aeterna-rongroi` `AGENTS.md` rules 3
   and 9).

## Consequences

- `AGENTS.md` hard rule 5 names this edge as an exception.
- Work, in the plan's order: the game-side listener in `packages/tickets` (config switches, field filter, tests),
  then the backend in `tickets/` (event kind `rongroi`, one migration for the summary table and the guild setting,
  the retention sweep, the channel notice, the slash command, the dashboard field, `openapi.yaml`). The two lanes
  touch different directories and can run in parallel.
- The privacy template a server publishes (ADR 0001) should mention that, when the owner turns this on, case codes,
  who opened a case and the evidence counts are copied to the server's Discord.
- A state change the Kit does not emit (a case deleted early, a report replaced) is not seen by the bot until the
  row expires.

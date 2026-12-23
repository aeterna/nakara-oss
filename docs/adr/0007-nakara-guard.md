# ADR 0007 — Nakara Guard (`aeterna_guard`): server-side protection patterns, and what stays private

- Status: accepted (the owner passed the plan's G0 and decision D6 on 2026-12-05 and merged it in PR #115 on 2026-12-06)
- Date: 2026-12-05
- Amended: 2026-12-23, decision 2 (devkit lints: what exists and what was not built); Claude Code - Claude Opus 5.6
- Related: ADR 0006 (bridge, edges, pilot); `SECURITY.md`; `packages/devkit/docs/safety.md`; `docs/specs/aeterna_guard.md`
- Written by: Claude Code - Claude Opus 5.5

## Context

Server owners ask most about the same server-side failures: net events that trust the client, money created by a
spammed event, entity and explosion floods, and admin commands any player can run. The Nakara City team handles
these with patterns that are not specific to one city. The owner decided on 2026-12-05 (plan D6) to publish those
**patterns** as a new package written from scratch on `aeterna_core`, and to keep the city's own detection private.

Publishing protection code tells attackers how a server defends itself. The patterns below are already common
knowledge in FiveM security guides; their value is a correct, tested default. Anything whose value depends on being
secret stays out.

## Decision

1. **Written fresh, from a spec.** `aeterna_guard` is written from `docs/specs/aeterna_guard.md`. No file, constant,
   threshold, event name or identifier is copied from the team's private code. Before release the maintainer compares
   the package against the private code on the maintainer's machine and confirms no constant, threshold or name
   matches; the result is recorded in the handoff, not in the pull request.

2. **What the package contains.**

   | Module | What it does |
   | --- | --- |
   | `guard.event(name, schema, opts, handler)` | Registers a server net event that runs, in order: a real player source, a rate limit, payload validation (`AeternaCore.validate`), an ACE check (`AeternaCore.can`) when `opts.ace` is set, and a distance or routing-bucket check when `opts.near` is set. A rejected call never reaches the handler and is recorded. |
   | `guard.near(src, coords, maxDist)` · `guard.sameBucket(a, b)` | Helpers for handlers that check position or routing bucket themselves. |
   | `guard.channel` | Server-to-client messages addressed to one player or a list, instead of broadcasting to everyone. |
   | Explosion and entity limits | Per-player limits on `explosionEvent` and `entityCreating`, with an owner-editable list of explosion types to block. |
   | `guard.money` | A ledger and detector for money moved through `AeternaCore.fw.money`: per-call and per-window caps, no overdraft, and a record of every change. It listens to `aeterna_core:fw:moneyChanged` and, in enforce mode, registers the one pre-check hook `AeternaCore.fw.setMoneyCheck(fn)`. |
   | `guard.audit` · `guard.drop(src, reason)` | One audit record format and one place that drops a player, so every kick is recorded with its reason. |
   | Command tiers | Registers commands with an ACE tier (`aeterna.guard.<tier>`) and a rate limit, so an admin command is never open to every player. |
   | Integrity watchdog | Warns when a listed resource stops, or a listed resource's file list changes at runtime. |
   | Observe and enforce | Rate limits, distance and routing-bucket checks, explosion and entity limits and the money detector have `observe` (record only) and `enforce` (block or drop). The default is `observe`. The switch is a convar the owner sets. The real-source check, payload validation and ACE checks are always enforced: a handler never sees an invalid payload, and an ACE check guards access that existed before Guard. |
   | Recommended convars | A documented `server.cfg` block: `sv_entityLockdown relaxed` and `sv_scriptHookAllowed 0`, with what each one breaks (checked in the lane N live test). `sv_authMinTrust` stays out until measured. |
   | Devkit lints | The existing rule `net-event-rate-limit` (`fivem-devkit safety`): a server net event with no rate limit. The two lints first planned here, `guard-required` (no rate limit or validation) and `client-surface` (a client-callable event that changes money or items), were not built (amended 2026-12-23). |

3. **What stays private** (never in this repo, its issues, pull requests or docs): anticheat heuristics and
   thresholds; combat and damage forensics; the team's entity census; bait or decoy names of any kind; ban scoring;
   the team's red-team catalogue; account and identity checks.

4. **Honest limits, written in the README.** `guard.money` only covers code that moves money through
   `AeternaCore.fw.money`. A resource that calls `AddMoney` or `addAccountMoney` on the framework directly is not
   blocked and not seen: Guard sees only changes made through `AeternaCore.fw.money`. If Guard's pre-check hook raises
   an error, the money move goes ahead and the error is recorded (fail open; confirmed in lane D). Guard is not an anticheat and does
   not detect client-side cheats.

5. **Security reports.** `SECURITY.md` covers `aeterna_guard`. A report of a way past Guard is first assessed for its
   effect on servers running Guard, including the team's own, and fixed before details are public.

6. **Testing.** Each module has busted specs. A dev-only red-team script (not shipped in releases) calls each guarded
   path with bad input and checks that it is rejected. Guard registers its own F9 self-tests (eight checks, listed in
   the spec).

## Consequences

- Owners get one tested way to write a safe net event and one place to see what was blocked.
- Attackers can read how Guard checks events. The checks are standard; the secret parts stay private (decision 3).
- Observe mode by default means Guard changes nothing for players until the owner turns enforce on.

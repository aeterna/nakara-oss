# Handoff — `aeterna_guard` 0.2 staff tooling (plan O)

Written by: Claude Code - Claude Opus 5.5 · 2026-12-08 · plan: Claude Doc "Plan — nakara-oss: ยกระดับ aeterna_guard
จากบทเรียน FiveGuard" (owner's doc) · spec: [`docs/specs/aeterna_guard.md`](../specs/aeterna_guard.md) § 0.2 additions

## Status now

| Item | State | Evidence |
| --- | --- | --- |
| G0 (Q1–Q5) | owner answered 2026-12-08, every recommendation | plan doc |
| O1 bypass (ACE · framework group · exemption) | code on `feat/guard-o-w1`, not live-tested | specs `lib_bypass_spec.lua`, `server_bypass_spec.lua`, core `fw_*_spec.lua` |
| O2 exemptions (`aeterna_guard_exempt`, exports) | code on `feat/guard-o-w1`, not live-tested | `server_exempt_spec.lua` |
| O3 `fivem-devkit guard-migrate` | code on `feat/guard-o-w1` | `test/commands/guard-migrate.test.js` |
| O4 entity model allowlist (`entity_model`) | code on `feat/guard-o-w1`, not live-tested | `server_limits_spec.lua` |
| W2 (O5–O8), W3 (O9–O11) | not started | plan doc |

Every code commit carries `Delegated-Run:`; review: Q3 by a second model found one blocker (the library read the
caller resource's global `Config` for group bypass), fixed in `03911f2` before the PR.

## Short rules for other sessions

- The guard library (`@aeterna_guard/lib/server.lua`) runs inside other resources: it must never read `Config`; ask
  the guard resource through an export (`groupBypass`, `isExempt`, `exempt`).
- A bypass never skips a fake source, a schema failure, an event's own ACE or a command tier.
- New checks start in `observe` (owner, 2026-12-08, Q2).
- Nothing in this package may hold a heuristic, tuned threshold, identity check or ban (ADR 0007 decision 3). A ban
  package (`aeterna_sanction`) is not in this plan (owner, Q3).
- Public copy never names the paid competitor; say "paid runtime anticheat" (owner, Q4).

## Owner's open items

- Merge the PR into `dev` (and later `dev` → `main` for release 0.2.0, plan O11).
- Live test on the kit-test FXServer (`docs/maintainers/live-test.md`) before calling O1/O2/O4 tested:
  1. ESX Legacy 1.16.x: `exports.aeterna_core:fw_group(src)` returns the player's group name (`xPlayer.getGroup()`).
  2. `GetHashKey('<model>')` and `GetEntityModel(entity)` compare equal after signed-32 normalisation.
  3. `aeterna_guard_exempt <id> entity 1 test` lets a test client over the entity limit through with a `bypassed`
     record, and the grant expires with an `expired` record.

## Rollback

Revert the squash commit of the PR on `dev`. No storage, KVP key or convar was renamed; the new convar
`aeterna_guard_mode_entity_model` and config keys default to "change nothing".

## Log

| When | What |
| --- | --- |
| 2026-12-08 | G0 answered; spec 0.2 (`23b896b`), core `fw.group` doc (`e3ac44e`) |
| 2026-12-08 | W1: 5 engineer lanes on agy (L1a `20261208-134642-9871e3`, L1b `20261208-134642-39c84a`, L2 `20261208-134926-d51576` after a `diff-too-large` refusal, L3 `20261208-134517-425d9a`, L4 `20261208-134516-6605d3`) |
| 2026-12-08 | Integration on `feat/guard-o-w1`; fix runs F1 (`20261208-135134-643850`), F2 (`20261208-135134-99593c`); Q3 review; fix runs G1 (`20261208-135728-9ce67d`), G2 (`20261208-135728-83c3a7`), F3 |

# Changelog

All notable changes to `aeterna_guard` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.2.1] - 2026-12-22

- No code change. Released again so that every package of Starter Kit 0.4 comes from one commit.

## [0.2.0] - 2026-12-10

Needs `aeterna_core` 0.3.0-pilot.2 or later for the ESX group bypass (`AeternaCore.fw.group`); with an older core
that path finds no group and the other bypass routes still work. Live-tested on Qbox b180 and ESX (console) between
2026-12-08 and 2026-12-10; the ESX group bypass is not live-tested yet.


- Repeat counter (spec § 0.2 additions: repeat counter, O12): a repeat of a record the library wrote within 10 s
  adds to a count sent once a second through the new export `bump`, instead of building a record and calling `append`
  each time. Records, ids, drop texts and `aeterna_guard_why` are unchanged; a drop always writes its own record. The
  `flood` benchmark row at 64 players × 10 events/s went from 104.5 to 49.7 ms/s. Agent: AGY CLI -
  gemini-4-hydrogen-medium (code) · Claude Code - Claude Opus 5.5 (spec, README, changelog).
- Staff tooling (spec § 0.2): bypass of a failed mode check through the ACE `aeterna.guard.bypass[.<check>]`, a
  framework group (`Config.bypass.groups`, ESX through `AeternaCore.fw.group`) or a temporary exemption
  (`aeterna_guard_exempt`, exports `exempt` / `isExempt` / `exemptions` / `unexempt`); bypassed failures are recorded
  with `action = 'bypassed'`. New check `entity_model` (per-model allowlist, `Config.entity.models` and
  `Config.entity.unlisted`, mode convar `aeterna_guard_mode_entity_model`, starts in `observe`). Agent: AGY CLI -
  gemini-4-hydrogen-medium (code) · Claude Code - Claude Opus 5.5 (spec, README, changelog).
- Record codes and `aeterna_guard_why <id>` (export `record`); the disconnect message shows the record code and
  `Config.drop.contact` (export `dropText`, 250-byte cap, contact cut first); `aeterna_guard_preset`
  (`watch` / `standard` / `strict`), `aeterna_guard_export` and `aeterna_guard_import` print paste-ready lines and change
  nothing at run time. Agent: AGY CLI - gemini-4-hydrogen-medium (code) · Claude Code - Claude Opus 5.5 (README,
  changelog).

## [0.1.0-pilot.1] - 2026-12-06

- Fixed audit records throwing on FXServer b177/b180 when `GetPlayerName` rejects the console (source 0), the
  self-test fake source or a fake sender; the record's `name` is now empty when the id is not a connected player.
  The `money_caps` self-test now marks its mock state restored through `reportSelftest`'s fifth argument so
  `aeterna_core` accepts the row. Agent: OpenCode CLI - deepseek-v4.1-flash-free.
- First `aeterna_guard` for Starter Kit 0.3 (pilot): the server library `AeternaGuard` (`guard.event`, position and
  bucket helpers, `guard.channel`, `guard.audit`, `guard.drop`, command tiers), explosion and entity limits, money caps
  and ledger through `AeternaCore.fw.money`, the integrity watchdog, one audit ring buffer kept in resource KVP, the
  `aeterna_guard_status` / `aeterna_guard_audit` / `aeterna_guard_reload` commands, the `mode` and `recent` exports and
  eight self-tests. Every check starts in `observe`. Agent: OpenCode CLI - deepseek-v4.1-flash (code) · Claude Code -
  Claude Opus 5.5 (README, changelog).

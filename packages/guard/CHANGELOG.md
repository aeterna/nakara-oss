# Changelog

All notable changes to `aeterna_guard` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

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

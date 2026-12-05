# Changelog

All notable changes to `aeterna_guard` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## Unreleased

- First `aeterna_guard` for Starter Kit 0.3 (pilot): the server library `AeternaGuard` (`guard.event`, position and
  bucket helpers, `guard.channel`, `guard.audit`, `guard.drop`, command tiers), explosion and entity limits, money caps
  and ledger through `AeternaCore.fw.money`, the integrity watchdog, one audit ring buffer kept in resource KVP, the
  `aeterna_guard_status` / `aeterna_guard_audit` / `aeterna_guard_reload` commands, the `mode` and `recent` exports and
  eight self-tests. Every check starts in `observe`. Agent: OpenCode CLI - deepseek-v4.1-flash (code) · Claude Code -
  Claude Opus 5.5 (README, changelog).

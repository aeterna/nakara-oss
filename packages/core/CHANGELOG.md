# Changelog

All notable changes to `aeterna_core` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.4.0-pilot.2] - 2026-12-26

### Fixed

- ESX and Qbox: `AeternaCore.fw.money.add`, `money.remove`, `item.add` and `item.remove` answer `false, 'no_player'` and
  change nothing when the player has left. On ESX they could report success while ESX still held that player for its
  final save; Qbox normally clears the player at once. `fw.ready` answers `false` for such a player. Writes in a
  `playerDropped` handler still work until the handler first waits (`Wait`, an awaited query); after that the player is
  gone. The read functions work as before.

### Tested

- FXServer for FiveM Enhanced b180, from the console, with stub ESX, Qbox and `ox_inventory` resources that still hold a
  player with no connection: 0.4.0-pilot.1 changed the cash and the items, this version answers `no_player` and changes
  nothing. Not tested: a real player who disconnects from a real ESX or Qbox server.

## [0.4.0-pilot.1] - 2026-12-22

### Added

- `AeternaCore.env` (server): `edition()` (`enhanced`, `legacy`, `unknown`), `gamename()` and `voice()` (`channels`,
  `pma`, `none`).
- `AeternaCore.session(src)` and `AeternaCore.sessionValid(src, session)` (server): FiveM Enhanced gives a server ID to
  the next player at once, so code that waits before it pays or sends reads the session first and checks it after.
- Self-tests `aeterna_core.fw_player` and `aeterna_core.fw_money_roundtrip`. The second adds and removes 1 cash, so it
  runs only with destructive tests turned on.
- `aeterna_core:fw:playerLoaded` also fires for players who are online when core starts.

### Fixed

- ESX: money, items and player data never go to the previous owner of a server ID while ESX still saves them.
- ESX without `ox_inventory`: item metadata cannot be stored; core now says so in the console.

## [0.3.0-pilot.3] - 2026-12-22

### Fixed

- ESX: `AeternaCore.fw` could not find a player, read a group, or read and change money and ESX inventory items on a
  real server. ESX methods are now called the way ESX defines them, and functions that crossed a FiveM export are
  accepted.
- Qbox: `AeternaCore.fw.money.add` and `.remove` always answered `false, 'framework'`. They now use the `qbx_core`
  exports `AddMoney` and `RemoveMoney`.
- ESX: a `false` answer from `addAccountMoney` or `removeAccountMoney` is reported as `'framework'`, and the reason
  is passed on.
- ESX with `ox_inventory`: adding or removing cash before the player's inventory exists answers `'no_player'` instead of
  reporting success.
- ESX: the bridge fetches ESX again after `es_extended` restarts.

### Added

- `AeternaCore.fw.ready(src)` and export `fw_ready`: true when the player is loaded and can receive money and items
  now. ESX announces a loaded player before `ox_inventory` has created the inventory.

### Notes

- On ESX, saved data of kit packages that use a character key is now stored per character instead of per license.

## [0.3.0-pilot.2] - 2026-12-10

### Added

- `AeternaCore.fw.group(src)` and export `fw_group`: the player's framework group, read only: ESX Legacy
  `xPlayer.getGroup()`; `qbx` and standalone return `nil` (Qbox staff go through ACE). Used by `aeterna_guard`
  0.2.0 for its group bypass.

## [0.3.0-pilot.1] - 2026-12-06

### Fixed

- `AeternaCore.can` no longer throws for an id that is not a connected player: `IsPlayerAceAllowed` errors on
  FXServer (e.g. `2147483646` in aeterna_guard's command_tiers self-test), so the native call is wrapped and an
  error answers `false`.

### Added

- Eye review: role A can answer `seen` to a single eye card, and core then sends one review card
  (`aeterna_core:cl:eyeReview`) for every held row, answered once through `answerEyeReview` with
  `pass`/`mismatch`/`skip`.
- fw bridge adapters and money hooks: `aeterna_core:fw:moneyChanged` after each successful
  `AeternaCore.fw.money.add`/`remove`, and one pre-check hook through `AeternaCore.fw.setMoneyCheck` /
  `exports.aeterna_core:fw_set_money_check` (refusal returns `false, 'refused'`; a hook error fails open with one
  `warn` per resource).

## [0.2.0] - 2026-11-23

### Added

- Suggested default keys for the kit's openers (ADR 0004 decision 10, amended 2026-11-22) through
  `AeternaCore.defaultKey`: menu F5, phone M, radial F3, inventory panel F2, test menu F9, notification actions Y/U,
  call answer/hang up PAGEUP/PAGEDOWN. New convar `aeterna_keys` (`off`, or `+cmd=KEY` entries) lets the owner change
  or clear them.

### Fixed

- An eye test that skipped (with a reason) or failed before `ready` ended as a timeout: the server dropped every
  owner result for eye tests (seen live: notify `sound_plays`, phonekit `eye_lock` and `ring_cover`). `skip` and
  `fail` are now accepted before `ready`; `pass`, `mock` and anything after `ready` are still dropped.
- New `AeternaCore.kvp.del(name, version)`: deletes the same key `get`/`set` use, from `import.lua` alone.
- `AeternaCore.can` refused every player on FXServer Enhanced: `IsPlayerAceAllowed` returns the number `1` there,
  and the check compared it with `true` (measured on a live server). New `AeternaCore.yes(v)` accepts `true` or `1`;
  every kit package now uses it (or the same rule) for BOOL natives.
- Key mapping labels are English whatever `aeterna_locale` is (new `AeternaCore.keyLabel`): the GTA key settings menu
  has no Thai glyphs, so Thai labels showed as boxes on a live server.
- `busy().since` and the `busy: <phase> since <n> s` detail now count whole seconds; the server passed milliseconds.
- The focus handlers that `import.lua` adds to every package (`focusLost`, `focusPaused`, `focusResumed`) now act only
  when `aeterna_core` fired the event, so another resource cannot clear a package's NUI focus.

### Added

- Self-test fields `kind`, `side`, `players`, `destructive`, `expect`, `ask`, `timeout`, `skipWhen`, and the result
  states SKIP, GAP, MOCK and MISSING ([spec 0.2](../../docs/specs/aeterna_core.md#02-additions), ADR 0005).
- Runs: `startRun`, `runStatus`, `cancelRun`, `busy`, `listSelftests`, `declareNoSelftests`; one run at a time; phases;
  per-test timeouts; `runProgress` / `runDone` events.
- Client-side and two-player tests (`aeterna_core:cl:selftest`, `:sv:selftestResult`, `:sv:eyeAnswer`), eye checks
  answered through `answerEye`.
- Destructive gate (`aeterna_core_allow_destructive`, refused on a server listed publicly).
- Server-local and client-local registration events for resources with an optional edge, and `aeterna_core:hello`.
- Focus overlay: `requestFocus({ overlay = true })`, `focusPaused` / `focusResumed`, `focusPausedOwner()`.
- Theme presets: `themePreset()` (`aeterna_theme_preset`) and `AeternaCore.themeMessage()`.
- Client test started (server): before a `ped`, `eye`, `side = 'client'` or two-player test goes out, core fires the
  server-local `aeterna_core:selftestStarted` → `(runId, name, ctx)`, and it fires the server-local
  `aeterna_core:selftestEnd` → `(runId, name)` for every test that ends (pass, timeout, owner stopped, player left).
- Write guard: server export `selftestMayWrite(runId, name)` and `AeternaCore.selftest.mayWrite(runId, name)`; a test
  not declared destructive that calls it is FAIL `undeclared destructive`.
- `ped` and client-side `headless`/`mock` tests may carry `expect` (what the presser must do); core sends it to the
  client for every client test that sets it and passes it as `ctx.expect` in the client-local `aeterna_core:selftest`.
  It stays optional for those kinds and required for `eye`.

### Changed

- `aeterna_core_selftest` runs only from the server console (source 0). Upgrade: run it from the console or txAdmin;
  the `aeterna.core.selftest` ACE is no longer read.

## [0.1.0] - 2026-11-18

### Added

- Shared `@aeterna_core/import.lua` API (`log`, `on`/`off`/`emit`, Thai-aware `text`, `t`/`lang`, `time`, `validate`, `rateLimit`, `can`, `kvp`, and `key`).
- Client NUI focus coordinator (`requestFocus`, `releaseFocus`, `focusOwner`, and `aeterna_core:focusLost`) and `themeHref` export.
- Server self-test registry and runner (`addSelftest`, `reportSelftest`, `runSelftests`, and `aeterna_core_selftest`).
- English and Thai locale tables (`locales/en.lua`, `locales/th.lua`) and busted test suite (`spec/core_spec.lua`).

# Changelog: AETERNA Starter Kit

The kit as a whole. Each package keeps its own changelog in `packages/<name>/CHANGELOG.md`.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.4.0-pilot.2] - 2026-12-26

Pilot pre-release. The zip now holds `aeterna_core` 0.4.0-pilot.2. The other packages are the same releases as in
0.4.0-pilot.1, so a server that runs 0.4.0-pilot.1 only needs to replace `aeterna_core`.

### Fixed

- `aeterna_core` no longer adds or removes money and items for a player who has left.

## [0.4.0-pilot.1] - 2026-12-22

Pilot pre-release. Supports ESX 1.16 and Qbox 1.24 (older ESX 1.3 to 1.15 and Qbox 1.23 are compatible), on FiveM
Enhanced and FiveM Legacy; ESX on Enhanced waits for an ESX release that runs on Lua 5.5
([ADR 0009](../../docs/adr/0009-supported-frameworks-editions-and-evidence.md)). Update every package together:
`aeterna_phonecall` needs `aeterna_core` 0.4. Details are in each package's changelog.

### Read before you update

- **ESX with several characters:** each character now gets its own personal stash. The shared one stays with the first
  character that opens its stash after the update (`aeterna_invkit`).
- **Players stuck in the first-hour path** at "Open your checklist" can go on (`aeterna_firsthour`).

### Added

- A support table that is built from test reports, for each package, framework and FiveM edition
  ([README.md](README.md#pilot)).
- A guide for every package in [docs/guides/packages](../../docs/guides/packages/).
- Hunger and thirst on ESX. Edition, voice and session helpers in `aeterna_core`.

### Changed

- The ESX recipe targets FiveM Legacy, and stops `esx_loadingscreen` because `aeterna_loading` is the loading screen.

## [0.3.0-pilot.1] - 2026-12-06

Pilot pre-release (ADR 0006 decision 11). Versions: the twelve 0.2 packages are `0.3.0-pilot.1`, the five new
packages `0.1.0-pilot.1`, `nakara_tickets` and the devkit `0.2.0-pilot.1`. Packages that move to `AeternaCore.fw`
need `aeterna_core` 0.3 (ADR 0006 decision 12). What was tested and what was not: the pilot table in
[README.md](README.md#pilot). The zip holds the 15 resources of `resources.cfg`; `aeterna_gate` and `aeterna_pulse`
need `nakara_tickets` and are released on their own.

### Added

- Five new packages, taking the kit from 12 to 17 resources:
  - `aeterna_firsthour`: a config-driven first-hour path for new players, with steps, hints and a small reward.
  - `aeterna_thai`: Thai fonts and a Thai word breaker for NUI pages.
  - `aeterna_guard`: server-side protection patterns; every check starts in `observe` and records without blocking.
  - `aeterna_gate`: whitelist by Discord application, with a link-code fallback. Needs `nakara_tickets` paired and
    `aeterna_gate_enabled true`.
  - `aeterna_pulse`: play-session events for retention numbers, sent to Tickets. Needs `nakara_tickets` paired and
    `aeterna_pulse_enabled true`.
- `resources.cfg` lists the three default new packages (`aeterna_firsthour`, `aeterna_guard`, `aeterna_thai`), the
  commented optional `aeterna_gate` and `aeterna_pulse` lines, and the ACE lines for each package's spec.

### Changed

- `aeterna_core` owns the kit's only framework bridge (`AeternaCore.fw`); the other packages use it instead of calling
  `qbx_core` directly, so the kit works after either `qbx_core` or `es_extended` (ESX Legacy 1.16.x, ADR 0006).
- Upgrade from 0.2: a Qbox server needs no config change. Packages that use `AeternaCore.fw` need `aeterna_core` 0.3.
- ESX note: run FXServer b177. ESX Legacy 1.16.4 fails on Lua 5.5, which is b180 and later.

## [0.2.0] - 2026-11-23

Versions: `aeterna_core`, `aeterna_uikit`, `aeterna_layout`, `aeterna_notify`, `aeterna_invkit`, `aeterna_hudkit` and
`aeterna_phonekit` 0.2.0; new at 0.1.0: `aeterna_testkit`, `aeterna_radial`, `aeterna_loading`, `aeterna_phonecall`
and `aeterna_camera`.

### Added

- Five new packages, taking the kit from 7 to 12 resources:
  - `aeterna_testkit`: an in-game self-test menu (F9, ACE `aeterna.testkit.run`) that runs every package's
    self-tests, asks a person to check what only eyes can judge, and writes a JSON and Markdown report.
  - `aeterna_radial`: a radial menu other resources add slots to (F3 on keyboard).
  - `aeterna_loading`: a loading screen that shows the real loading stages.
  - `aeterna_phonecall`: phone numbers, text messages and voice calls, as apps inside `aeterna_phonekit`. Calls use
    `pma-voice` where it is started.
  - `aeterna_camera`: camera and gallery apps inside the phone. Taking photos needs `screenshot-basic`.
- Default keys for the kit's openers: F5 menu, M phone, F3 radial (keyboard), F2 inventory panel, F9 test menu, Y/U
  toast actions, PageUp/PageDown answer or hang up a call. Players' own bindings always win. Owners change or turn
  them off with `setr aeterna_keys` (see `resources.cfg`).
- Theme presets: `setr aeterna_theme_preset asphalt|paper|night-market`.
- Self-tests in every package, registered with `aeterna_core` and run from `aeterna_testkit`.
- A combined release, `aeterna-starter-kit-0.2.0.zip` (tag `aeterna-starter-kit@0.2.0`), holding all 12 resources and
  `resources.cfg`. Unzip into `resources/` (you get `resources/[aeterna_kit]/`), then copy `[aeterna_kit]/resources.cfg` into `server.cfg`. Packages can still be
  downloaded one by one.
- Optional dependencies, detected at run time and never listed in a manifest: `ox_inventory`, `pma-voice`,
  `screenshot-basic`.

### Changed

- `resources.cfg` lists all 12 resources and the ACE lines for announcements, self-tests, calls, camera and the test
  menu.
- Keys: the 0.1 advice to bind every key yourself is replaced by the defaults above.

### Tested

- FXServer Enhanced b177 with `qbx_core`, one player.

### Not verified on a live server

- `aeterna_phonecall`: an SMS between two players.
- `aeterna_phonecall`: a call between two players.
- `aeterna_phonecall`: a busy line.
- `aeterna_testkit`: the player B card.

These four rows need two players and were not run. Until someone runs them, expect them to be the first place a
problem shows up; the test menu reports them as GAP without a second player.

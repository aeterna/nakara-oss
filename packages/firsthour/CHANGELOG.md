# Changelog

All notable changes to `aeterna_firsthour` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.2.0-pilot.1] - 2026-12-22

### Fixed

- **The shipped sample path could not be finished.** Nothing completed the "Open your checklist" step, so no player got
  the final reward. Opening the checklist by command, key or the F5 menu now completes it, and players who are stuck go
  on from there. A path older than `Config.expireDays` stays closed; an admin can reset it.
- A standalone server skips `item` and `job` steps instead of stopping at them.
- A reward is never paid to another player who got the same server ID. What was not paid is paid to the right player
  later, once.
- Restarting the resource keeps every online player on the path and saves the played time.
- The self-test `reward_give` reports its result instead of ending as a timeout.
- A missing locale key is reported at start. `nui_callback_strict_mode` is on.

## [0.1.0-pilot.2] - 2026-12-22

- Pay reward money once to players whose reward failed because of the `aeterna_core` framework bridge bug. Items
  are not given again. Update `aeterna_core` and `aeterna_firsthour` together.
- On ESX, move progress saved under the license to the first character that loads.

## [0.1.0-pilot.1] - 2026-12-06

- Fix the `progress_store` self-test to report its restored state to `aeterna_core` instead of only in the detail text, and use an `aeterna_uikit` menu icon for the checklist panel. Agent: OpenCode CLI - deepseek-v4.1-flash-free.
- First `aeterna_firsthour` skeleton for Starter Kit 0.3 (pilot): manifest, capability manifest, config defaults with the five sample steps and reward, Thai and English locales, README, changelog and a config spec. Agent: OpenCode CLI - deepseek-v4.1-flash.

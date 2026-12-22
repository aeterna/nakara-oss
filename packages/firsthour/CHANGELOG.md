# Changelog

All notable changes to `aeterna_firsthour` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.1.0-pilot.2] - 2026-12-22

- Pay reward money once to players whose reward failed because of the `aeterna_core` framework bridge bug. Items
  are not given again. Update `aeterna_core` and `aeterna_firsthour` together.
- On ESX, move progress saved under the license to the first character that loads.

## [0.1.0-pilot.1] - 2026-12-06

- Fix the `progress_store` self-test to report its restored state to `aeterna_core` instead of only in the detail text, and use an `aeterna_uikit` menu icon for the checklist panel. Agent: OpenCode CLI - deepseek-v4.1-flash-free.
- First `aeterna_firsthour` skeleton for Starter Kit 0.3 (pilot): manifest, capability manifest, config defaults with the five sample steps and reward, Thai and English locales, README, changelog and a config spec. Agent: OpenCode CLI - deepseek-v4.1-flash.

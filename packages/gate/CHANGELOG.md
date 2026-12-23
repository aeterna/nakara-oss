# Changelog

All notable changes to `aeterna_gate` follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [0.1.0-pilot.2] - 2026-12-22

### Fixed

- `aeterna_gate_approve link:XXXX-XXXX` accepts the code as the connect screen shows it, with the dash.

## [0.1.0-pilot.1] - 2026-12-06
- Expired link codes are swept from server KVP every ten minutes.
- `playerConnecting` captures the connecting source before `Wait(0)`, so approved players are no longer checked as source 0 and refused.
- First Gate release (Kit 0.3 pilot): connect-time KVP check, link-code fallback, `gate.approve`/`gate.revoke`, console commands and five F9 self-tests.

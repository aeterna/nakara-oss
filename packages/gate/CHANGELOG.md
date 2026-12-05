# Changelog

All notable changes to `aeterna_gate` follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## Unreleased
- Expired link codes are swept from server KVP every ten minutes.
- `playerConnecting` captures the connecting source before `Wait(0)`, so approved players are no longer checked as source 0 and refused.
## [0.1.0] - 2026-12-05
- First Gate release (Kit 0.3 pilot): connect-time KVP check, link-code fallback, `gate.approve`/`gate.revoke`, console commands and five F9 self-tests.

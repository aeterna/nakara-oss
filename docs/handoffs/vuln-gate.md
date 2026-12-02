# Handoff — vulnerability gate (AETERNA AGENTS §11.6)

> Agent: Claude Code - Claude Opus 5.5 · 2026-12-02

## Status
- This PR adds `.github/workflows/vuln.yml` (lockfiles on every PR, relay + tickets images, daily 08:23 Thai time) and a scan-before-push step in `tickets-release.yml`. Gate settings come from the shared action `aeterna/.github/actions/vuln-scan` (pinned sha): severity HIGH,CRITICAL · ignore-unfixed · exit-code 1.
- relay and the tickets runtime stage run `apt-get upgrade` behind an `APT_REFRESH` build-arg (UTC date) and delete the npm bundled in the Node base image (the runtime only runs `node`).
- The released `ghcr.io/aeterna/nakara-tickets:0.1.1` still carries 17 fixable findings (6 Debian, 11 in the bundled npm, 1 CRITICAL). Images built from this branch scan at 0.

## Short rules for other sessions
- A red `vuln` run means something with a published fix is in a lockfile or image: bump it the same day. Never lower the severity or set exit-code 0; the only escape is a path-scoped, expiry-dated `.trivyignore.yaml` entry the owner approves.
- New Dockerfiles: same `ARG APT_REFRESH` + `apt-get upgrade` pattern; every shipped build passes `--build-arg APT_REFRESH=$(date -u +%F)`.

## Owner's open items
1. Review and merge this PR into `dev`.
2. Promote `dev` → `main`, then release **tickets 0.1.2** (environment `release`) so users get an image without the 17 findings.
3. Optional: make `vuln (lockfiles)` a required check (ruleset change in `.github/rulesets/`).

## Rollback
- Revert this PR; images go back to the cached base layers (the findings return).

## Log
1. 2026-12-02 — org audit found no image gate and no daily scan here; tickets 0.1.1 scanned (17 fixable); this PR opened (#114).

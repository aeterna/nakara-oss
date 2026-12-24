# Handoff — vulnerability gate (AETERNA AGENTS §11.6)

> Agent: Claude Code - Claude Opus 5.5 · 2026-12-02 · closed by Claude Code - Claude Opus 5.6 · 2026-12-24

## Status
- Live on `dev` and `main` since 2026-12-23 (#114, promoted in #180): `.github/workflows/vuln.yml` (lockfiles on every PR, relay + tickets images, daily 08:23 Thai time) and a scan-before-push step in `tickets-release.yml`. Gate settings come from the shared action `aeterna/.github/actions/vuln-scan` (pinned sha): severity HIGH,CRITICAL · ignore-unfixed · exit-code 1.
- relay and the tickets runtime stage run `apt-get upgrade` behind an `APT_REFRESH` build-arg (UTC date) and delete the npm bundled in the Node base image (the runtime only runs `node`).
- `ghcr.io/aeterna/nakara-tickets` **0.1.2** and **0.2.0-pilot.3** were released on 2026-12-23 and scanned at 0 fixable HIGH/CRITICAL. 0.1.1 keeps its findings, so self-hosters should move to 0.1.2.
- Not tested yet: either release against a real Discord server and game server.

## Short rules for other sessions
- A red `vuln` run means something with a published fix is in a lockfile or image: bump it the same day. Never lower the severity or set exit-code 0; the only escape is a path-scoped, expiry-dated `.trivyignore.yaml` entry the owner approves.
- New Dockerfiles: same `ARG APT_REFRESH` + `apt-get upgrade` pattern; every shipped build passes `--build-arg APT_REFRESH=$(date -u +%F)`.

## Owner's open items
1. Optional: make `vuln (lockfiles)` a required check (ruleset change in `.github/rulesets/`).

## Kept on purpose
- Branch `release/tickets-0.1` and its rulesets stay for further 0.1.x fixes.

## Rollback
- Revert #114; images go back to the cached base layers (the findings return).

## Log
1. 2026-12-02 — org audit found no image gate and no daily scan here; tickets 0.1.1 scanned (17 fixable); this PR opened (#114).
2. 2026-12-23 — #114 merged after a fix to the scope step (`git diff | grep -q` can fail under `pipefail`; the diff is now read into a variable first). Base image refreshed to Node 22.24.0 (#178). Promoted in #180; tickets 0.2.0-pilot.3 and 0.1.2 released.

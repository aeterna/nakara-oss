# Handoff: Starter Kit 0.4 pilot

Written by Claude Code - Claude Opus 5.6, 2026-12-22. Decisions: [ADR 0009](../adr/0009-supported-frameworks-editions-and-evidence.md).

## State

- **Released 2026-12-22**: 18 releases from `main` `1a373d79` (17 resources and `aeterna-starter-kit@0.4.0-pilot.1`), after PR #171
  into `dev` and promotion PR #172. Commit, checksum and attestation were checked for all 18, and every recipe URL answers.
- The owner reviewed the guides and changelogs before the promotion.
- Tested from the console on real servers, commit `a6ac6fd`, 0 failures and 0 script errors in each:

| Cell | Server | PASS | SKIP | GAP | MOCK |
| --- | --- | --- | --- | --- | --- |
| `qbox-gta5enhanced` | `qbx_core` 1.24.1, b180 | 42 | 18 | 57 | 7 |
| `qbox-gta5` | `qbx_core` 1.24.1, 38435 | 41 | 21 | 55 | 7 |
| `esx-gta5` | ESX release 1.16.4 (reports 1.16.3), 38435 | 41 | 22 | 54 | 7 |

- **`aeterna_core` 0.4.0-pilot.2 released 2026-12-26**, alone, from `main` `238346da`: the fix of PR #193. The table above was run again with it: see the log.
- **`aeterna-starter-kit` 0.4.0-pilot.2** (2026-12-26): the same packages with `aeterna_core` 0.4.0-pilot.2. No other package was
  released again: the kit zip may now take unchanged packages from their older releases (ADR 0005, amendment 2026-12-26).
- Not tested: a real player in any cell, so also `fw_player`, `fw_money_roundtrip` and `reward_give`; `aeterna_gate` and
  `aeterna_pulse` (they need a paired `nakara_tickets`); NUI strict mode in a game client; phone calls with `pma-voice`.
- `esx-gta5enhanced` waits for an ESX release that runs on Lua 5.5.

## Rules for the next session

- A change in a package after `a6ac6fd` needs a version bump or a new run of the cells: the table compares versions, not code.
- Run a cell: build the zips with `.github/scripts/build-release.mjs <package> <dir>` for every package the recipe names, then
  `node tools/kit-smoke/run.mjs --cell <cell> --kit-dir <dir>`. One cell at a time; exit 3 is usually HTTP 429, wait and repeat.
- Then `tools/kit-evidence/write.mjs` and `tools/kit-evidence/tables.mjs --write`.
- FXServer for FiveM Legacy quits when stdin is closed (`docker run -d -i`) and leaves the `gamename` convar unset.
- The Legacy image `game-server-fxserver-legacy:38435` was built on the test host from the base of the Enhanced image.

## Open work

1. **Check the first daily `pages` run** after 2026-12-22: the scheduled run on `dev` should start a second run on `main`, and
   both should end green. Every daily run had failed since at least 2026-11-27, because the schedule runs on `dev` and the
   `github-pages` environment accepts `main` only. Releases made by our own workflows start no `pages` run (GitHub ignores
   `GITHUB_TOKEN` events), so `tools/release-all.sh` starts one at the end.
2. **A real player** in each cell: `fw_player`, `fw_money_roundtrip`, `reward_give`, and a first-hour repayment.
3. **Guides** for `aeterna_guard` and `aeterna_thai`, and pictures for all of them. The owner reviews each picture.
4. **`tools/release-all.sh`** prints its success line from the GitHub release. npm listed the devkit about 8 minutes later, so the
   script should wait for npm before it says so.
5. **`esx-gta5enhanced`**, when ESX runs on Lua 5.5. **Garage and the vehicle bridge** are planned for Kit 0.5 and wait for
   the owner's word.

## Known limits

- The kit zip 0.4.0-pilot.1 holds `aeterna_core` 0.4.0-pilot.1; use 0.4.0-pilot.2 or newer.
- `aeterna_invkit`: turning ESX multicharacter off again leaves the per-character stashes out of reach until it is on.
- `aeterna_firsthour`: a payment that already waits inside the framework when the player leaves cannot be recalled; paths older
  than `expireDays` stay closed until an admin resets them.
- `fivem-devkit doctor` without `--target` still ignores `exec` files and `[category]` contents.

## Log

- Engineers: `aeterna-delegate` runs (trailers `Delegated-Run`), then, after every quota engine ran out, agent engineers the
  owner approved on 2026-12-22 (trailers `Exempt: Pik-approved agent engineer`). Review by another model in three parts; its
  findings are fixed in the commits after `a94e1e7`.
- 2026-12-22, close: the release script stopped after 5 of 18 for a reason that was not found, and the second run finished the
  rest. The local worktrees and branches of this work were backed up and removed.
- 2026-12-22, follow-up: PR #174 and #176, promotion PR #175. The site shows 0.4 with a support table built from the evidence
  files. `fivem-devkit@0.3.0-pilot.1` (`doctor --target enhanced`) was released from `main` `fa6576f` with
  `tools/release-all.sh --only devkit`; checksum, attestation and the npm package were checked, and npm `latest` stays 0.2.0.
- 2026-12-26, `aeterna_core` 0.4.0-pilot.2: the owner ordered a release of this package alone. Only PR #193 changed in
  `packages/core` since 0.4.0-pilot.1. Departed player on FXServer b180 with stub ESX, Qbox and `ox_inventory`: the old version
  changed cash and items, the new one answers `no_player`. The three cells were run again, because the support table drops every
  row whose `aeterna_core` differs. A bump of `aeterna_core` also changes the version named in `tools/kit-smoke/test/`
  (`plan.test.mjs`, `run.test.mjs`). Agent: Claude Code - Claude Opus 5.6.
- 2026-12-26, release: PR #198 into `dev`, promotion PR #199, `tools/release-all.sh --only core` (run 51874716472). A fresh public
  download matches SHA256SUMS, its attestation and the source on `main`; both recipes and both site pages name the new version.
  Agent: Claude Code - Claude Opus 5.6.
- 2026-12-26, kit zip 0.4.0-pilot.2: the owner chose to release the zip alone. `tools/kit-zip/compare.mjs` (engineer run
  20261226-081951-034bb4) compares each released zip with `packages/<name>`. Built from the real releases before the merge, and a
  changed `.lua` file in `packages/uikit` was refused. The packages are the ones the three cells ran on 2026-12-26.
  Agent: Claude Code - Claude Opus 5.6.

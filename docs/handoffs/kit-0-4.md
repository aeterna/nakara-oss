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

None of this is started. The first two matter most to people who find the kit today.

1. **Site.** `site/starter-kit/index.html` still presents 0.2.0 and the 0.3 pilot. Add 0.4 and the support table.
2. **`pages` workflow.** Every daily run has failed since at least 2026-11-27: the schedule runs on `dev`, the default branch, and the
   `github-pages` environment accepts `main` only. The run on a release event starts the workflow again on `main`; the
   schedule needs the same. No `pages` run was seen on `main` after the releases of 2026-12-22, so check the release event too.
3. **A real player** in each cell: `fw_player`, `fw_money_roundtrip`, `reward_give`, and a first-hour repayment.
4. **Devkit release.** `doctor --target enhanced` is on `main`, but `package.json` still says 0.2.0, which npm already has.
5. **`tools/release-all.sh`** stops at a version that was released from an older commit. This time the owner ran a copy without
   `fivem-devkit@0.2.0` and `nakara-tickets@0.2.0-pilot.2`. It should skip such versions when they are not in the kit zip.
6. **Pictures** for the guides in `docs/guides/packages/`. The owner reviews each one.
7. **`esx-gta5enhanced`**, when ESX runs on Lua 5.5. **Garage and the vehicle bridge** are planned for Kit 0.5 and wait for
   the owner's word.

## Known limits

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

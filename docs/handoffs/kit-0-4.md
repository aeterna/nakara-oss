# Handoff: Starter Kit 0.4 pilot

Written by Claude Code - Claude Opus 5.6, 2026-12-22. Decisions: [ADR 0009](../adr/0009-supported-frameworks-editions-and-evidence.md).

## State

- Versions are bumped for `0.4.0-pilot.1` (17 resources; the kit zip needs every package from one commit). Nothing is released.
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

## Owner

1. Review the guides in `docs/guides/packages/` (public text, no pictures yet) and the "Read before you update" part of
   `kits/starter/CHANGELOG.md`.
2. Promote `dev` to `main`, then `tools/release-all.sh`. Until the releases exist, the recipe URLs on `main` do not download.

## Known limits

- `aeterna_invkit`: turning ESX multicharacter off again leaves the per-character stashes out of reach until it is on.
- `aeterna_firsthour`: a payment that already waits inside the framework when the player leaves cannot be recalled; paths older
  than `expireDays` stay closed until an admin resets them.
- `fivem-devkit doctor` without `--target` still ignores `exec` files and `[category]` contents.

## Log

- Engineers: `aeterna-delegate` runs (trailers `Delegated-Run`), then, after every quota engine ran out, agent engineers the
  owner approved on 2026-12-22 (trailers `Exempt: Pik-approved agent engineer`). Review by another model in three parts; its
  findings are fixed in the commits after `a94e1e7`.

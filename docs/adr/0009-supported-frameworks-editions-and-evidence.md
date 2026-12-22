# ADR 0009 — Starter Kit 0.4: supported frameworks and FiveM editions, and what "tested" means

- Status: proposed (accepted when the owner merges it)
- Date: 2026-12-22
- Related: ADR 0005 and ADR 0006 (their decisions stay in force unless this ADR names one it changes); `AGENTS.md`
  hard rule 5; `docs/specs/aeterna_core.md` § 0.4; `docs/contracts/kit-evidence.md`; PR #167 (the bridge fix)
- Written by: Claude Code - Claude Opus 5.6

## Context

Two different things are called "Legacy". **ESX Legacy** is the current line of the ESX framework. **FiveM Legacy** is
FiveM on the original GTA V, next to **FiveM Enhanced**. This ADR writes "ESX" for the framework and always writes
"FiveM Legacy" or "FiveM Enhanced" for the edition.

- Of the top 24 Thai servers, 18 run ESX (our survey, 2026-12-05). The kit has never been tested on FiveM Legacy.
- Until `aeterna_core` 0.3.0-pilot.3 the bridge could not change money on a real ESX or Qbox server. The kit's table
  said "F9 FAIL 0" all along: the reward test was skipped and the money cap test ran on a mock. "No failure" had been
  read as "tested".
- FiveM Enhanced differs in ways that reach the kit
  ([Cfx.re, Legacy vs Enhanced](https://docs.fivem.net/docs/developers/legacy-vs-enhanced/), read 2026-12-22): a server
  ID is free again as soon as its player leaves; Mumble is deprecated in favour of server-side voice channels; NUI
  callbacks are strict by default; `stream_enhanced` replaces `stream` when it exists; key-value databases must be
  migrated; Asset Escrow is not implemented yet.
- Upstream today: ESX 1.16.4 fails on Lua 5.5 (FXServer b180). The `v1.17.0` branch has a fix for the loop variables
  and no release. `qbx_core` 1.24.1 runs on b180.

## Decision

1. **Four cells.** The kit is tested in four combinations, named by framework and the server's `gamename` value:

   | Cell | Framework | Edition |
   | --- | --- | --- |
   | `qbox-gta5enhanced` | Qbox | FiveM Enhanced |
   | `esx-gta5enhanced` | ESX | FiveM Enhanced |
   | `qbox-gta5` | Qbox | FiveM Legacy |
   | `esx-gta5` | ESX | FiveM Legacy |

   A cell with no current evidence is shown as not tested. It is never left out of the table. The kit may be released
   while a cell is not tested, as long as the table says so.

2. **Supported versions.** This replaces the "Supported targets" sentence of ADR 0006 decision 2.

   | Framework | Full: tested on a server | Compatible: tested against pinned source in CI only | Not supported |
   | --- | --- | --- | --- |
   | ESX (`es_extended`) | 1.16 and later | 1.3 to 1.15 | 1.1, 1.2, private forks |
   | Qbox (`qbx_core`) | 1.24 and later | 1.23 | older |
   | QBCore | — | — | all versions, in 0.4 |

   - "And later" covers a new minor version only after its own test run. Until then the table says not tested.
   - 1.3 is the floor because `1.3.0-final` is the oldest tag in the official ESX repository.
   - The bridge checks that a method exists before it calls it. It never decides from a version number.
   - `add` and `remove` calls that return nothing count as success and only `false` counts as failure, because ESX up to
     1.15 returns nothing on success (read in the 1.9.4, 1.13.5 and 1.15.2 sources; 1.16.4 returns `true`).
   - ESX on FiveM Enhanced waits for an upstream ESX release that runs on Lua 5.5. The public recipe never installs an
     unreleased branch. Kit 0.4 may be released before that; the cell then says it waits for upstream.
   - FXServer b177 is a target of Kit 0.3 only (ADR 0006 amendment 2026-12-07, items 4 and 5, stay as they are for 0.3).
     In 0.4 the `esx-gta5` cell replaces it: the FiveM client refuses b177 as outdated (`docs/handoffs/guard-0-2.md`), so
     no player can join. The b177 image, recipe and `doctor` warning stay until Kit 0.3 stable is out; lanes C and D add
     the new cells beside them.
   - The exact framework version and FXServer build of each cell are pinned in `kits/starter/evidence/targets.json`.

3. **Packages ask what the server can do, not which edition it is.** `aeterna_core` gives `AeternaCore.env`, and it is
   the only `aeterna_*` package that reads `gamename`. Voice is the first capability: `channels` on FiveM Enhanced, `pma` when `pma-voice`
   is started on FiveM Legacy, otherwise `none`.

4. **Work that waits must check the connection again.** `AeternaCore.session(src)` returns an id for this connection that
   is never used twice. Code that keeps a server ID across a wait, a database call or a timer keeps the session with it
   and calls `AeternaCore.sessionValid(src, session)` before it writes, pays or sends. This holds on both editions.

5. **Rules every kit package follows for both editions.**
   - Lua that runs on 5.4 and 5.5: no assignment to a loop variable.
   - A package with an NUI page sets `nui_callback_strict_mode 'true'`, so both editions behave the same.
   - A state bag value another machine reads is replicated explicitly.
   - A package that ships streamed files ships `stream_enhanced` too. No kit package ships any today.
   - A package that keeps data in KVP is covered by one migration guide.

6. **"Tested" comes from a file, not from a person typing it.** Each run writes an evidence file for its cell
   (`docs/contracts/kit-evidence.md`). The site and the kit README build their tables from those files, and CI fails when
   a table does not match. A package in a cell has one of three levels:

   | Level | Shown as | Needs |
   | --- | --- | --- |
   | `player` | Tested with a real player | a passing test that ran on a real game client, and every required test passed |
   | `console` | Tested from the console | at least one passing test |
   | `none` | Not tested | everything else |

   - Only PASS rows count. SKIP, MOCK and GAP rows never raise a level. The table prints how many there were. A test on a
     simulated player or a stub framework is a MOCK.
   - A package with a FAIL or MISSING row is `none` in that cell. A cancelled or incomplete run gives no evidence.
   - Some tests are **required** because "no failure" means little without them: reading a player and changing money for
     `aeterna_core`, and paying the reward for `aeterna_firsthour`. While one has not passed, the table says so in words
     beside the level, for example "Tested from the console; money not tested".
   - Evidence counts only for the package version and the `aeterna_core` version it ran with. A new version of either
     starts at `none`.
   - "Compatible" is a statement about source code. It is never shown as tested.

7. **Test servers.** Two FiveM Legacy servers (ESX and Qbox) are added on the maintainer's test host and run only during a
   test. Cells boot one at a time with a pause between them. An HTTP 429 from the license server is a tool problem: the
   run is repeated, and it is neither a pass nor a fail. No person joins the game for a release test (ADR 0006
   amendment 2026-12-07); `player` evidence comes from outside servers that send their F9 report.

8. **Kit 0.3 stable waits for the bridge fix.** The withheld rewards count as lost data under the ADR 0006 amendment of
   2026-12-07, item 1. The 14 days start again on 2026-12-22, when `aeterna_core` 0.3.0-pilot.3 and `aeterna_firsthour`
   0.1.0-pilot.2 were released, so the earliest date is 2027-01-05. The other exit rules do not change.

9. **Not in 0.4.** QBCore, `aeterna_garage` and a vehicle bridge. The garage reads and writes the framework's own vehicle
   tables, which rule 5 does not allow today, so it needs its own ADR. It is planned for 0.5, after at least one outside
   server runs 0.4.

10. **Two ESX details, from the package audit of 2026-12-22.**
    - `aeterna_hudkit` may listen to the local client event `esx_status:onTick` for hunger and thirst. ESX core sets no
      state bag for them. It is read only, there is no dependency and no export call, and a state bag value wins when
      both exist.
    - On ESX with `esx_multicharacter`, `aeterna_invkit` gave all characters of one account the same personal stash,
      because it refused the `:` in the identifier. Each character now gets its own. The stash that already exists stays
      with the first character that opens its personal stash afterwards; no item is moved or deleted.
      A server that later turns multicharacter off, or runs standalone, opens that existing stash again (same account).

## Consequences

- `AGENTS.md` rule 5 points here for the supported versions.
- `docs/specs/aeterna_core.md` § 0.4 and `docs/contracts/kit-evidence.md` fix the interfaces, so these lanes can run in
  parallel. No two lanes write the same file.

  | Lane | Builds | Writes in |
  | --- | --- | --- |
  | A | `env`, `session`, and the self-tests `fw_player` and `fw_money_roundtrip`, which the 0.3 spec lists and nobody built | `packages/core/` except the files of lane B |
  | B | pinned-source tests for ESX 1.3 to 1.15 and `qbx_core` 1.23, and the adapter fixes they need | `packages/core/server/fw/`, `packages/core/spec/fw_*` |
  | C | `fivem-devkit doctor --target enhanced`: warns about `.fxap` files, assignment to a loop variable, `stream` without `stream_enhanced`, use of Mumble natives, and a server ID kept across a wait without a session check | `packages/devkit/` |
  | D | `aeterna_testkit.report/2`, the evidence writer, the four recipes and runners, `targets.json` | `packages/testkit/`, `tools/kit-smoke/`, `recipes/`, `kits/starter/evidence/` |
  | E | the table builder and its CI check | `site/`, `kits/starter/README.md`, `.github/scripts/` |

- After the lanes, one more step moves the existing packages over: `session` where work waits, strict NUI callbacks, and
  `aeterna_phonecall` on `env.voice()`.
- Every "supported" line in the package READMEs is rewritten once the evidence files exist. Until then the pilot table
  in `kits/starter/README.md` stays as it is, with its correction of 2026-12-22.
- A release that changes a package's version shows that package as not tested until the cells run again. That is the
  cost of the rule, and it is intended.

## Alternatives

- **Support ESX 1.16 and later only.** Less work, but servers on an older ESX could not use the kit. The ten ESX methods
  the bridge calls have the same names in 1.3, 1.4, 1.9, 1.13, 1.15 and 1.16.
- **Skip the FiveM Legacy servers.** Then the kit may not say it supports FiveM Legacy.
- **Keep the hand-written table.** That table is how the bridge bug stayed hidden.
- **Do not restart the 14 days**, by reading a withheld reward as something other than lost data. The stable release would
  then carry a fix that has been out for less than 14 days.

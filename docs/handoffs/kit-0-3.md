# Starter Kit 0.3 handoff (pilot)

> Kit 0.4.0-pilot.1 was released on 2026-12-22 and is the current pilot: [kit-0-4.md](kit-0-4.md).

Status 2026-12-06: **closed through P4.** Starter Kit 0.3 is released as 20 pilot pre-releases from `main` `b2fbd613` (promotion PR #125); P5 (pilot bug loop) is open and waits for reports. Written by
Claude Code - Claude Opus 5.5 (Orchestrator). Plan and live status table: the owner's plan doc "Nakara OSS — next"
(sections "ตรวจแผน" and "Pilot release"). ADRs: [0006](../adr/0006-kit-0-3-framework-bridge-and-pilot.md),
[0007](../adr/0007-nakara-guard.md). Event contract: [`docs/contracts/events.md`](../contracts/events.md).

## Where it stands

| Phase | What | State |
|---|---|---|
| P0 | ADR 0006 · ADR 0007 · event contract · specs · kit graph rows | merged into `dev` 2026-12-06 (PR #115, squash `3ecc3630`) |
| P0 code (W0) | Tickets schema + migration `0002_kit03` + route mounts + i18n sections + openapi; bridge `POST /bridge/v1/events` + `sendEvents`; `AeternaCore.fw` interface + conformance spec; devkit `doctor`/`scan` registration | done (W0a–W0d engineer runs, PR #115); local CI on `dece62fd` all pass |
| P0 infra | ESX Legacy 1.16.x test server on pik-windows next to kit-test :30150 | up 2026-12-05: `aeterna-esx-test` :30160, ESX Legacy 1.16.4 on image b177 (ESX fails on b180, Lua 5.5), `[fatal]` 0; shared AETERNA test key |
| P1 | lanes A B D1 D2 E F G H H′ I J K N L | done on branch `feat/kit03-p1` (engineer runs, one commit per run with `Delegated-Run`; 93 Delegated + 15 Exempt docs commits since P0). H3: ICU 79.1 word list (owner approved the download) + tests |
| P2 | merge, full CI once, one PR into `dev`, Guard constant comparison against the private code (maintainer's machine) | full local CI passed once on `fd0048ad` (npm run ci · busted 1591/0 · nui 74/0 · kit graph · capability · DCO · tickets tsc · tickets vitest 452/452). PR #116 rebased onto `dev` after #115 (tree unchanged). Guard constant comparison: done 2026-12-06, no private constant reused (Log) |
| P3 | pilot smoke on Qbox + ESX (recipe install, clean start, F9 no FAIL, one player joins) | console part done 2026-12-06 on `fix/kit03-p3` `6e864548`: both recipes reinstalled fresh, every resource started, `[fatal]` 0, script errors 0, `aeterna_testkit_run` FAIL 0 · MISSING 0 on Qbox and ESX; waits for one player join + F9 Run all (the maintainer, Qbox :30150) |
| P4 | pilot release `-pilot.1`, pre-release, npm dist-tag `pilot` | released 2026-12-06: 20 GitHub pre-releases (17 `aeterna_*`, `fivem-devkit@0.2.0-pilot.1`, `nakara-tickets@0.2.0-pilot.1`, `aeterna-starter-kit@0.3.0-pilot.1`), all tagged on `main` `b2fbd613` (promotion PR #125); npm `pilot` = 0.2.0-pilot.1, `latest` stays 0.1.2 |
| P5 | bug loop → `pilot.N` → stable (`0.3.0` / `0.1.0` / `0.2.0`) | open: rules in [ADR 0006](../adr/0006-kit-0-3-framework-bridge-and-pilot.md) § Amendment 2026-12-07 (devkit leaves alone; no person joins the game, `tools/kit-smoke` gate). Earliest kit exit 2026-12-20; no outside server seen yet (issues 0). W0 2026-12-07: devkit pilot dogfood in nakara-city `dev` (#3394, earliest devkit exit 2026-12-14); `tools/kit-smoke` gate (Qbox + ESX on pik-windows: PASS 42 · FAIL 0 · MISSING 0, no player) and `tools/release-all.sh` merged into `dev` 2026-12-10 (#129 `5ae154e`, #130 `7351662`, #131 `ced5aea`). `aeterna_core@0.3.0-pilot.2` released 2026-12-10 (new `fw.group`, not a blocking fix, so the 14-day count does not restart) |

## Rules for other sessions

- Packages stop calling `qbx_core` directly once `AeternaCore.fw` lands; new code uses `AeternaCore.fw`.
- New Tickets tables go into the one `0002_kit03` migration while P0 is open. Do not add another migration on `dev`
  until it merges.
- Never copy code from `qbx_core`, `es_extended`, `ox_inventory`, `ox_lib` or `oxmysql` (GPL/LGPL); call exports.
- `aeterna_guard`: nothing from the private anticheat, census, forensics, bait names, ban scoring or red-team
  catalogue goes into this repo (ADR 0007 decision 3).

## Waiting on the owner

- Delete the empty remote branch `feat/testkit-run-as` (the dropped testkit `--as` change).
- Leaving pilot (`0.3.0` / `0.1.0`) needs the owner's word once ADR 0006 decision 11's conditions
  hold: no blocking report open for 14 days and at least one outside server running the kit.

## P5: how to resume

- Intake: issues from the "Pilot bug" template (title `[pilot] `, label `bug`). Triage by the template's impact field:
  server does not start or data lost → fix the same day; other breakage on Qbox or ESX → next `pilot.N`; text or
  layout → backlog. Vulnerabilities come through `SECURITY.md`, never as issues.
- A `pilot.N` release: bump the affected packages' `fxmanifest.lua` versions and changelog sections (and the specs that
  pin a version: `packages/notify/spec/notify_02_spec.lua`, `packages/thai/spec/manifest_spec.lua`), update the recipe
  URLs and the kit README tables, promote, then release in the order in `docs/maintainers/SETUP.md` § Pre-release.
  The maintainer's release script is outside git (`.claude/p4/release-pilot.sh`): it skips releases whose tag already
  exists on the target commit, so a stopped run can be started again.
- Test servers on the maintainer's Windows host (outside git, scripts in `.claude/p3-smoke/`): `aeterna-p3-qbox`
  (:30150, b180) and `aeterna-p3-esx` (:30160) with their databases, **stopped** 2026-12-06 with data kept; start them
  again to reproduce a report. Still on that host: earlier installs moved aside as `C:\aeterna-p3\<fw>.run*-*` and the
  ox_inventory test patch (`*.orig` beside the patched files). No temporary access is open (the `p3run` trigger
  resource was removed).
- Follow-ups that wait on something outside this repo:
  - ESX Legacy 1.16.4 fails on Lua 5.5 (b180+): the ESX recipe stays on b177 until upstream ESX runs on Lua 5.5.
  - ox_inventory: when a release after 2.48.2 ships, drop the four bridge-file tasks from `recipes/qbox/recipe.yaml`.
  - Character creation in game with `qbx_idcard` (recipe dependency of qbx_core 1.24.1) is not measured.
  - Two-player rows (player B) are GAP in every run so far.
  - Client rows (ped, eye check, player B; 23 rows) stay GAP in `tools/kit-smoke`: an automatic client join was
    tried 2026-12-07 and FiveM's anti-tamper refuses any launch not started from the shell or a browser. We do not
    work around it, so these rows are not a blocking gate.

## Not yet tested on a real FXServer (written before P3; the F9 runs since cover the self-test rows, the items below stay open)

Every item passes its spec on plain Lua or Node only. Method: [`docs/maintainers/live-test.md`](../maintainers/live-test.md).

- `sendEvents` of `nakara_tickets` is an async JS export. Whether a Lua caller (gate, pulse) gets a table back or a
  promise-like value is not measured.
- `aeterna_guard` entity limits: `NetworkGetEntityOwner` inside `entityCreating`, and how `sv_entityLockdown relaxed`
  changes what reaches the handler.
- `aeterna_guard` `near` with a real `vector3` from `GetEntityCoords` (the spec fakes `type()`).
- The red-team client script in `tools/guard-redteam/` runs a server command through client `ExecuteCommand`; whether
  the server sees the source as the player is not measured.
- `aeterna_firsthour` checklist panel through `aeterna_uikit` (menu entry, skip confirm, refresh on state change).
- Ped self-tests whose result the server sends to the client (`aeterna_firsthour.reward_give`,
  `aeterna_guard.channel_targeted`): core fires `selftestStarted` before it sends the test to the client, so the
  client may get the result first. Guard buffers it per run; firsthour reports it on arrival. Whether core accepts
  that early report is not measured.
- `nakara_tickets` SLA resolve time uses the ticket's current `closed_at`; time a reopened ticket spent closed is not
  subtracted in 0.1 (by design, written in `queries/sla.ts`).

## Rollback

The 0.2 releases stay published. The recipe pins versions, so a server can go back to 0.2. Nothing on `dev` changes
until the P0 pull request merges.

## Log

- 2026-12-05 — Plan, scrutiny (S1–S14) and pilot decision in the owner's plan doc. G0 passed; D1 ESX, D2 Discussions
  first, D3 rewrite onboarding from ideas, D4 Safe Scan CLI first, D5 all lanes at once, D6 publish Guard per
  ADR 0007, D7 no release batches (pilot), D8 targets as proposed. ADR 0006, ADR 0007 and the event contract drafted.
- 2026-12-05 — Supported Qbox pin set to `qbx_core` 1.23.x (the kit-test record shows 1.24.1 failing on FXServer
  Enhanced). The owner allowed the rongroi FiveM license key as the shared AETERNA test key for every test server.
- 2026-12-05 — ESX test server up on pik-windows :30160 (b177). ESX 1.16.4 fails on b180 (Lua 5.5 const loop
  variables); ADR 0006 decision 11 now requires Lua 5.5 safe kit code and a `doctor` warning. Machine notes:
  `nakara-oss/.claude/esx-test-server/README.md` (outside git).
- 2026-12-05 — Specs drafted for the five packages and the core bridge (`docs/specs/`). The Orchestrator decided the
  28 open questions the drafts raised (owner decides fonts, the font name question and the word-list pin). Changes
  outside the specs: pulse gains optional local-event edges to firsthour, gate and guard (ADR 0006 decision 5, kit
  graph); Guard's observe mode never relaxes the real-source, payload and ACE checks (ADR 0007); core adds
  `aeterna_core:fw:moneyChanged` and `AeternaCore.fw.setMoneyCheck` (lane D); migration `0002_kit03` makes
  `game_actions.ticket_id` nullable with an `application_id`; `nakara_tickets` adds `isPaired()` and `listActions()`.
- 2026-12-05 — Follow-up rulings: a `gate.*` action may have neither `ticket_id` nor `application_id` (it carries the
  identifier), so a revoke queued by `deleteUserData` survives the application's deletion; ADR 0007 decision 4 now
  says Guard does not see framework-direct money changes; the money pre-check fails open with a record; firsthour's
  "new character" test uses an install-time grace window (`Config.existingGraceHours`, 72) because no framework gives
  a creation date through the bridge; firsthour draws its own hint toast (uikit has no toast export).
- 2026-12-05 — W0 landed in PR #115: W0a core fw (second run; the first had a load error and load-time detection),
  W0b devkit commands, W0c bridge events, W0d schema (migration files regenerated with drizzle-kit: the run's snapshot
  was a 49-line stub). Local CI on `dece62fd` passes. Fixed a real CI bug in `tickets.yml` (a `grep -q` pipe under
  pipefail could skip the tickets job). Next: owner merges; then P1 lanes.
- 2026-12-05 — P1 started on `feat/kit03-p1` (the owner said "Start P1 now" before PR #115 merged, so P1 stacks on
  P0). Lanes ran in parallel through `aeterna-delegate` (OpenCode, `deepseek-v4.1-flash` mostly); each run's diff was
  read line by line before apply, and a run whose tests left a red commit says so in the commit ("Known red") with a
  fix lane right after. The Orchestrator wrote only docs: openapi paths for each new route group (the route test
  requires them), the Guard README and changelog, and this file. Two runs (N2f, F4c2) ended with no patch after two
  900 s attempt timeouts and an HTTP 404 from the provider; both relaunched unchanged (an engine error, not a test
  failure).
- 2026-12-05 — P1 lanes all in except H3. The large self-test lanes (N2f guard, F4c2 firsthour) timed out again while the
  briefs asked for many files at once; split into small runs naming exact files and line ranges, each finished. The first
  guard self-test swapped server natives at runtime (safety caught it); replaced by internal builders
  `AeternaGuard._selftestEvent` / `_selftestCommand` that register nothing. Full local CI once on `fd0048ad`: every
  command exit 0. Draft PR #116 opened (stacked on #115). Next: owner merges #115, then #116 (retarget to `dev`), then
  P3 smoke on the Qbox and ESX test servers.
- 2026-12-05 — H3: the owner said yes to the ICU download. `thaidict.txt` from ICU release-79.1 (git blob
  854b36e6, Unicode License v3) turned into `packages/thai/html/thai/words.js` (26,383 words, 625 KB; comments and one
  entry over 40 characters removed, sorted) with `LICENSE-words.txt` and a NOTICE entry (Exempt: generated data).
  Tests with the real list from engineer run 20261205-135410-94d7b0 (`spec/words.test.js`, in `test:nui`). Full local
  CI again on `028b689e`: every command exit 0 (busted 1591/0 · nui 85/0 · tickets vitest 452/452 · safety 0 errors).
- 2026-12-05 — The owner chose to keep the full ICU 79.1 word list (26,383 words, 625 KB). Spec § Dictionary updated.
- 2026-12-06 — The owner said merge: PR #115 squash-merged into `dev` (`3ecc3630`, owner's-own-PR bypass; every
  required check green). `feat/kit03-p1` rebased onto it with `git rebase --onto` (113 commits, tree byte-identical to
  `44a51a31`); PR #116 now targets `dev`.
- 2026-12-06 — Guard constant comparison against the private code (`nakara-city` `origin/dev` `3fca5dab1`, read on
  the maintainer's machine; nothing copied): explosions 5 per 10 s here vs a different private value; entities 30 per
  10 s vs a different private value; event default 10 per 10 s vs a different private default; no money caps per call
  or per window exist privately (the one equal number, 200,000, is a private per-day income cap in another unit and
  meaning). Only the 10 s window is shared, a common default. The 94 string literals in `packages/guard` that also
  appear privately are FiveM natives, event names and plain words (`explosionEvent`, `entityCreating`, `string`, …).
  No kit package name collides with a private resource.
- 2026-12-06 — P3 smoke, first pass. Machine scripts outside git in `nakara-oss/.claude/p3-smoke/` (install,
  check, re-image, trigger-file runner `p3run`, diagnostics patch). Each recipe was played on a fresh
  `C:\aeterna-p3\<fw>` with its own MariaDB, the kit zips built from `dev` `51de6941` (pilot releases do not exist yet)
  and the recipe's `server.cfg` with the txAdmin variables filled.
  Recipe gaps found (fix run R5): `download_github` of ox_lib / oxmysql / ox_inventory source tags has no built
  `web/build` / `dist`; the `qbx_core` tag is `v1.23.0`; ox_inventory 2.44.0 needs `qbx_vehicles` ≥ 1.2.0; no CFX default
  resources; ox_lib / es_extended need `add_ace resource.<r> command.*`; Qbox lacks `qbx:enableBridge` /
  `qbx:acknowledge`; ESX starts four menus instead of `[core]`. On b180 (Lua 5.5) `qbx_core` 1.23.0 and ox_inventory
  2.44.0 fail with const loop-variable errors, like ESX: both recipes need b177.
  Kit, b177, both frameworks: every kit package started, `[fatal]` 0, script errors 0. `aeterna_testkit_run`
  (console): PASS 37 · FAIL 6 · GAP 55–56 (need a player) · MISSING 1. Root causes, measured with a print patch on
  the test server copy only: real natives `GetPlayerName` / `IsPlayerAceAllowed` throw "Expected an numeric client
  id" for ids that are not connected players (0, the fake source, `'test'`), which broke Guard `event_pipeline`,
  `audit_record`, `world_limits` (Guard `writeRecord`) and `command_tiers` (core `AeternaCore.can`); Guard
  `money_caps` and firsthour `progress_store` are mock rows that never pass `{ restored = true }` to
  `reportSelftest`; `aeterna_thai` registers no self-test; firsthour's menu icon `list-checks` is not a uikit icon.
  The specs passed because their native stubs return nil. Fix runs R1 guard · R2 core · R3 firsthour · R4 thai
  (`files` row only; `fonts_load`, `breaker`, `render` later) · R5 recipes. The rcon method of `live-test.md` got no
  reply from the container; the trigger-file runner worked.
  Release prep found: `aeterna_thai` and `aeterna_guard` CHANGELOGs have no `## 0.1.0` section, so `build-release`
  refuses them (the smoke build used a temporary heading, not committed).
- 2026-12-06 — P3 smoke, second pass on `fix/kit03-p3` `6e864548` (R1–R5 applied; local CI all exit 0: `npm run ci`,
  busted 1611/0, NUI, kit graph, capability, DCO, `node --test recipes/test/`). Both servers reinstalled fresh by
  `p3-install2.ps1` following the fixed recipes (first-pass installs moved aside to `C:\aeterna-p3\<fw>.run1-*`, not
  deleted), kit zips rebuilt from the branch (thai/guard with the temporary heading again), b177 on both.
  Boot: Qbox 44 started · ESX 42 started · nothing failed to start · `[fatal]` 0 · script errors 0. Console
  `aeterna_testkit_run`: Qbox PASS 42 · MOCK 7 · GAP 56 · SKIP 17 · FAIL 0 · MISSING 0 (run `r1-ur3z`); ESX PASS 42 ·
  MOCK 7 · GAP 55 · SKIP 18 · FAIL 0 · MISSING 0 (run `r1-bg5n`). The six first-pass FAILs now PASS (Guard
  `event_pipeline`, `audit_record`, `world_limits`, `command_tiers`) or MOCK (Guard `money_caps`, firsthour
  `progress_store`); `aeterna_thai.files` PASS. Left for P3: one player joins Qbox and presses F9 → Run all (ped and
  eye rows). Temporary access still open: `p3run` trigger resource on both test servers (remove after the join test).
  Seen, not kit bugs: qbx_core warns about optional tables it does not ship; ESX starts `esx_whitelist`
  (check it does not block the ESX join if one is tested). Agent: Claude Code - Claude Opus 5.5.
- 2026-12-06 — One Pass at the end (the maintainer: "edit all Pass presses down to one Pass at the end"), branch
  `feat/testkit-one-pass`. Contract in `docs/specs/aeterna_core.md` § Eye review and `docs/specs/aeterna_testkit.md`
  § Eye-check card / § Review card: role-A eye cards count down `Config.eye.watchSeconds` (default 6) and answer
  `seen`; core holds those rows and, after the last role-A eye test, sends one review card; one Pass settles every
  row (missing row, 120 s, A leaves, cancel → GAP). Role B unchanged. Code from engineer runs C1 (core), T1 (testkit),
  T2 (review fixes). Live on the P3 Qbox server (b180, ox_inventory #1987 patch on the test copy): the maintainer ran
  F9 → Run all and pressed Pass once — report `r1-maum` PASS 88 · MOCK 10 · SKIP 21 · GAP 3 (player B) · FAIL 0, all
  28 eye rows PASS through the review card (`testkit.save` SKIP only because the swap emptied `reports/`). Seen in the
  same log, not kit: qbx_core 1.24.1 needs `qbx_idcard` (SCRIPT ERROR at character create) and logged
  `character.lua:38 unable to execute a query` — recipe follow-up. Agent: Claude Code - Claude Opus 5.5.
- 2026-12-06 — Recipes for b180, branch `fix/recipes-b180` (engineer run `20261206-113322-23ede8`). Qbox recipe:
  FXServer b180, `qbx_core` 1.24.1, `oxmysql` 2.14.4, `ox_inventory` 2.48.2 plus the four upstream Lua 5.5 bridge
  files from commit `e93310a` (ox_inventory #1987; remove those four tasks when a release after 2.48.2 ships),
  `qbx_idcard` (GPL-3.0) and `MugShotBase64` (MIT) pinned to commits, and an empty `playerskins` table written by the
  recipe (our own SQL) for qbx_core's character preview. ESX recipe stays on b177 until upstream ESX runs on Lua 5.5.
  Fresh install on P3 Qbox by `p3-install4.ps1` following the new recipe (previous install moved aside to
  `C:\aeterna-p3\qbox.run4-113911`, not deleted), kit zips built from the branch (= dev `2a0ca444`; thai/guard with the
  temporary heading again). Boot: 27 started (MugShotBase64 and qbx_idcard included) · `[fatal]` 0 · script errors 0;
  first boot also logged `Failed to load resource aeterna_gate … nakara_tickets not found` (gate is downloaded, not
  ensured; not fatal). Console `aeterna_testkit_run` `r1-le4g`: PASS 42 · MOCK 7 · GAP 56 · SKIP 17 · FAIL 0. Local CI
  on `810212d0`: all eight commands exit 0. `p3run` removed from the Qbox server again. Not yet measured: character
  create in game with `qbx_idcard` (the next join will show it). Agent: Claude Code - Claude Opus 5.5.
- 2026-12-06 — P4 release prep, branch `release/kit03-pilot1`. Versions: the twelve 0.2 kit packages
  `0.3.0-pilot.1`, the five new packages `0.1.0-pilot.1`, `nakara_tickets` (resource + server app) and the devkit
  `0.2.0-pilot.1`, matching the recipes' pinned URLs. Every Unreleased changelog section became the pilot.1 section
  (firsthour, gate and pulse folded their never-released 0.1.0 section in); kit changelog `0.3.0-pilot.1`.
  `release.yml` and `tickets-release.yml` mark a pre-release version as a GitHub pre-release (`--latest=false`);
  npm publish uses `--tag <pre-release id>`; release notes get a Pilot banner; `build-kit-zip.mjs` accepts a
  pre-release kit version. New `.github/ISSUE_TEMPLATE/pilot-bug.yml` (label `bug`; no new label created). Pilot
  notice in all 19 package READMEs, the kit README pilot table (tested and not tested, per package, with run ids)
  and a pilot block on the TH/EN starter-kit pages. Local: `build-release.mjs` builds all 19 packages and
  `build-kit-zip.mjs` (offline) builds `aeterna-starter-kit-0.3.0-pilot.1.zip`. The release commit itself was not
  smoke-tested on the test servers (versions, docs and workflows only). Agent: Claude Code - Claude Opus 5.5.
- 2026-12-06 — P4 released. Prep PR #124 merged into `dev` (`1833ec79`), promotion PR #125 merged into `main`
  (merge commit `b2fbd613`; `ci`, `tickets`, `org-checks`, `pages` success). The owner ran the release script (outside
  git) twice: the first run stopped silently after 11 releases (no failed run; a transient `gh` error under `set -e`
  is the likely cause, not confirmed), the second skipped the 11 and made the other 9. Checked afterwards: 20
  releases, each `isPrerelease` true and `isLatest` false, every tag on `b2fbd613`; the stable latest is still
  `aeterna-starter-kit@0.2.0`; npm dist-tags `latest` 0.1.2 · `pilot` 0.2.0-pilot.1; image
  `ghcr.io/aeterna/nakara-tickets:0.2.0-pilot.1` readable anonymously; every release URL in both recipes downloads;
  the kit zip matches its SHA256SUMS and `gh attestation verify` exits 0. Next: P5 bug loop. Agent: Claude Code -
  Claude Opus 5.5.
- 2026-12-06 — Closed through P4. ADR 0006 and ADR 0007 marked accepted (both merged in #115). P3 test containers
  stopped with data kept. Worktrees of #119–#126 closed out (manifest in the maintainer's workspace
  `backups/branch-cleanup-2026-12-06/`). P5 resume notes above. Agent: Claude Code - Claude Opus 5.5.
- 2026-12-07 — P5 exit plan. The owner chose how the pilot ends (plan "Nakara OSS — Release pilot → latest", D1–D4 all
  option a) and that no person joins the game to test a release. Written into ADR 0006 § Amendment 2026-12-07. Devkit
  README says how to try the pilot (`@pilot`). Measured that day: issues 0, pilot.1 asset downloads 2–10 each (our own
  P3 installs), npm `0.2.0-pilot.1` 116 downloads in 7 days (source not checked). Next: `tools/kit-smoke`,
  `tools/release-all.sh`, devkit dogfood in nakara-city. Agent: Claude Code - Claude Opus 5.5.
- 2026-12-07 — P5 W0. Devkit pilot dogfood merged in nakara-city (#3394). `tools/kit-smoke` (PR #131): runner from
  engineer runs + `win/host-setup.ps1` (Exempt, the only step that handles the host key and database login); zero-touch
  run on pik-windows Qbox PASS 42 · FAIL 0 · SKIP 17 · GAP 56 · MOCK 7 · MISSING 0 and ESX PASS 42 · FAIL 0 · SKIP 18 ·
  GAP 55 · MOCK 7 · MISSING 0. Client auto-join spike closed (anti-tamper refuses; not bypassed). The optional testkit
  `--as` change was dropped unapplied. Agent: Claude Code - Claude Opus 5.5.
- 2026-12-10 — The owner said merge: #129, #130 and #131 rebased onto `dev` (strict checks) and squash-merged
  (`5ae154e`, `7351662`, `ced5aea`; `ci`, `tickets`, `org-checks` success on each head). The six kit-smoke engineer
  runs are marked merged (pr 131) and their worktrees and branches removed; the work branches went through
  `tools/closeout`. Open in P5: devkit exit from 2026-12-14, kit exit from 2026-12-20 (needs an outside server),
  then W1–W3 of the release plan. Agent: Claude Code - Claude Opus 5.5.
- 2026-12-18 — devkit leaves the pilot as `0.2.0`, alone (ADR 0006 amendment 2). The owner said so on 2026-12-18. Evidence: nakara-city
  `dev` pins `0.2.0-pilot.1` and its CI passed (run 50204944667, `eda0b6466`); the repository has had no issue, so no blocking report.
  Beyond the pilot it adds `guard-migrate` (new command) and the `info` mark in reports. The kit itself stays a pilot. npm publish waits
  for the owner's approval of the `release` environment. Agent: Claude Code - Claude Opus 5.5.
- 2026-12-18: the devkit part of P5 is done: `fivem-devkit@0.2.0` released from `main` `8d8ce0c` (run 50227424314), npm
  `latest` = 0.2.0. The kit part of P5 is unchanged. Agent: Claude Code - Claude Opus 5.5.
- 2026-12-22 — Framework bridge fix (PR #167, squash `f0403e77`; the owner said merge): `AeternaCore.fw` could not change
  money on a real ESX or Qbox server and found no player on ESX. F9 "FAIL 0" never covered it (`reward_give` was skipped,
  `money_caps` ran on a mock). Checked on FXServer b180 with stub frameworks and simulated players; FXServer Legacy, a real
  player and the first-hour repayment on a live server are not tested. Prepared `aeterna_core` 0.3.0-pilot.3 and
  `aeterna_firsthour` 0.1.0-pilot.2; both recipes point to them. Owner: merge, promote `dev` to `main`, then approve
  `release` for `core`, then `firsthour`. Open: the kit zip 0.3.0-pilot.1 still holds the old two packages.
  Agent: Claude Code - Claude Opus 5.6.
- 2026-12-27 — The CI step that downloads the pinned ESX and Qbox files tries again on a 5xx, a 429 or a network error, at
  most 4 times per file (PR #212, owner's order; `tools/fw-upstream/download.mjs`). One HTTP 503 had failed the `lua (busted)`
  job twice that day. If the step is still red after its tries, GitHub is down: rerun the job later, do not change the pins.
  A new test folder under `tools/` must be added to `ci.yml` by name as well as to `test:tools`, or CI does not run it.
  Not seen yet: a real 503 since the change. Agent: Claude Code - Claude Opus 5.6.

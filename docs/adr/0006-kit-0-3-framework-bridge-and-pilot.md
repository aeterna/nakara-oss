# ADR 0006 — Starter Kit 0.3: a framework bridge (Qbox and ESX), five new packages, and a pilot release

- Status: accepted (the owner passed the plan's G0 on 2026-12-05 and merged it in PR #115 on 2026-12-06)
- Date: 2026-12-05
- Related: ADR 0003 (Nakara Tickets), ADR 0004 and ADR 0005 (all decisions stay in force unless this ADR names one it
  changes), ADR 0007 (Nakara Guard); this repo's `AGENTS.md` hard rules 3, 4 and 5; `docs/handoffs/kit-0-3.md`;
  plan "Nakara OSS — next" (owner's review copy, with its scrutiny section S1–S14)
- Written by: Claude Code - Claude Opus 5.5

## Context

Starter Kit 0.2 shipped on 2026-11-23 with twelve packages. Every package that needs a player's name, job or money
calls `qbx_core` directly. Research for the next plan (2026-12-05) found:

- Of the top 24 Thai FiveM servers, 18 run ESX and none runs Qbox. A Qbox-only kit misses most Thai servers.
- Server owners search most for help getting a server up, onboarding new players, whitelisting through Discord and
  knowing whether players come back. Those categories have few maintained open-source answers. HUDs and inventories
  are saturated.
- The repo gets about 9 unique visitors in 14 days and about 4 downloads per release, most of them our own CI.

The owner decided on 2026-12-05: support ESX (plan D1), build every piece at once (D5), and release as a **pilot**:
a minimal smoke test, then every package at once, fixing what other servers report.

Facts from this repo (`origin/dev` `73d9e468`) that shape the decisions:

- Seven packages call `qbx_core` directly: `aeterna_radial`, `aeterna_phonekit`, `aeterna_phonecall`,
  `aeterna_notify`, `aeterna_invkit`, `aeterna_camera`, and `nakara_tickets` (`player.info`).
- Rule 5 lets a package touch `es_extended` **read only** (names and identifiers). A bridge that adds or removes
  money through ESX goes past that.
- ESX Legacy (`es_extended` 1.16.x, GPL-3.0) differs from Qbox: money accounts are `money`, `bank` and
  `black_money`; job grade is a number; it ships its own inventory. Older ESX 1.x and private forks differ again.
- `nakara_tickets` talks to the Tickets app over signed outbound HTTP: pairing, heartbeat, a long-poll for actions
  and an action result. There is no way for a resource to send data up except as an action result.
- The Tickets database has one schema (`tickets/packages/db/src/schema.ts`) and drizzle migrations with a journal.
  Three lanes adding tables at once would each create `0002_*` and collide.
- `qbx_core`, `ox_inventory` and `es_extended` are GPL-3.0; `ox_lib` and `oxmysql` are LGPL-3.0.

## Decision

1. **The bridge lives in `aeterna_core` as `fw`.** Server-side API from `@aeterna_core/import.lua`:

   | Call | Returns | Notes |
   | --- | --- | --- |
   | `AeternaCore.fw.name()` | `'qbx' \| 'esx' \| 'standalone'` | Picked once at start: `qbx_core` started → `qbx`; else `es_extended` started → `esx`; else `standalone`. `setr aeterna_framework` overrides. |
   | `AeternaCore.fw.player(src)` | `{ src, citizenid, name, job = { name, label, grade, gradeLabel, onDuty } } \| nil` | `citizenid` is qbx `citizenid` or ESX `identifier`. `grade` is always a number. `nil` when the player is not loaded. |
   | `AeternaCore.fw.money.get(src, account)` | `number \| nil` | `account` is `'cash'` or `'bank'`. ESX `money` is `cash`. Other accounts are not part of the API. |
   | `AeternaCore.fw.money.add(src, account, amount, reason)` | `ok, err` | `amount` is a positive integer. `err` is one of `'no_player'`, `'bad_amount'`, `'bad_account'`, `'unsupported'`, `'framework'`. |
   | `AeternaCore.fw.money.remove(src, account, amount, reason)` | `ok, err` | As above, plus `'insufficient'`. Never overdraws. |
   | `AeternaCore.fw.item.count(src, name)` / `fw.item.add` / `fw.item.remove` | `number` / `ok, err` | Through `ox_inventory` when started, else the framework's own inventory; `'unsupported'` in standalone. |
   | Event `aeterna_core:fw:playerLoaded` (local bus) | `src` | Fired once per load, from `QBCore:Server:PlayerLoaded`/`esx:playerLoaded`, or on `playerJoining` in standalone. |
   | Event `aeterna_core:fw:playerUnloaded` (local bus) | `src` | On logout or `playerDropped`. |

   Every adapter (qbx, esx, standalone) passes one shared spec suite (`packages/core/spec/fw_conformance_spec.lua`)
   against fakes of each framework. Standalone returns a player built from the FiveM name and license, no job, and
   `'unsupported'` for money and items.

2. **Rule 5, extended for the bridge.** Only `aeterna_core` may call `es_extended` and `qbx_core` exports beyond read
   access, only inside `packages/core/**/fw/**`, only when `GetResourceState` says the resource is started, and never
   as a dependency. Other packages stop calling `qbx_core` and go through `AeternaCore.fw`. `AGENTS.md` rule 5
   changes with this ADR. Supported targets are **ESX Legacy 1.16.x** and **qbx_core 1.23.x** (the set the kit is tested on; the kit-test record shows `qbx_core` 1.24.1 with `ox_lib` 3.4x and `cfxlua-require` 1.0.x failing on FXServer Enhanced, so 1.24.x waits for its own test); older ESX 1.x,
   QBCore and private forks are not supported (stated in each README's support scope).

3. **Adapters call; they never copy.** Adapters call public exports at runtime. No code from `qbx_core`,
   `es_extended`, `ox_inventory`, `ox_lib` or `oxmysql` is copied into this repo, and no release bundles them. The
   recipe downloads them from upstream. Each README says the package is MIT and contains no GPL code.

4. **New packages (all 0.1.0, pilot).** Names were checked against the private resource list on 2026-12-05.

   | Package | What it does | ADR / spec |
   | --- | --- | --- |
   | `aeterna_firsthour` | A config-driven first-hour path for new players: steps, hints and a small reward | `docs/specs/aeterna_firsthour.md` |
   | `aeterna_thai` | Thai fonts for NUI pages and a Thai word breaker for UI text | `docs/specs/aeterna_thai.md` |
   | `aeterna_guard` | Server-side protection patterns | ADR 0007, `docs/specs/aeterna_guard.md` |
   | `aeterna_gate` | Whitelist by Discord application: a connect-time check with a link-code fallback | `docs/specs/aeterna_gate.md` |
   | `aeterna_pulse` | Play-session events sent to Tickets for retention numbers | `docs/specs/aeterna_pulse.md` |

5. **Edges.** ADR 0005 decision 2's table gains these rows; the existing rows stay.

   | Package | May depend on |
   | --- | --- |
   | `aeterna_firsthour` | `aeterna_core`, `aeterna_uikit`; `aeterna_notify` optional, local events only |
   | `aeterna_thai` | — (`aeterna_core` optional, local events only: self-test registration) |
   | `aeterna_guard` | `aeterna_core` |
   | `aeterna_gate` | `aeterna_core`, `nakara_tickets` |
   | `aeterna_pulse` | `aeterna_core`, `nakara_tickets`; `aeterna_firsthour`, `aeterna_gate`, `aeterna_guard` optional, local events only |

   `nakara_tickets` is the only `nakara_*` package an `aeterna_*` package may depend on.
   `.github/scripts/check-kit-graph.mjs` gets the same rows.

6. **Tickets changes go through one schema change.** One migration (`0002_kit03`) adds every new table for Gate,
   Pulse and the audit/SLA work. Route files are mounted in `routes/index.ts` once, web text keys are added to
   `apps/web/src/i18n.ts` once, and `openapi.yaml` gets every new path once. This is done before the feature lanes
   start, so each lane writes only its own route, query and page files.

7. **The bridge gains an upstream event endpoint.** `POST /bridge/v1/events` takes a signed batch (at most 200 events,
   64 KB), uses the same HMAC, nonce and skew checks as the other bridge routes, and is rate limited per game server.
   `nakara_tickets` exports `sendEvents(kind, events)`; the invoking resource must be in an allowlist in
   `config.json` (default `["aeterna_pulse", "aeterna_gate"]`). Gate approvals travel down as a normal bridge action
   (`gate.approve`, `gate.revoke`) registered with `exports.nakara_tickets:registerAction`.

8. **Players' data.** v0.1–v0.3 still create no game-server database tables (ADR 0004 decision 8). Gate keeps
   approved identifiers in server KVP (`SetResourceKvp`), which players cannot edit. Pulse sends a SHA-256 of the
   license identifier with a per-server salt, never the raw identifier. Tickets keeps Pulse events 90 days by default
   and Gate applications until deleted; both are covered by the existing `deleteUserData` and `purgeExpired`.
   Gate's application form carries consent text and asks whether the applicant is under 20 (the Thai age of
   majority); an under-20 applicant needs a guardian's consent field before staff can approve. Each README links a
   privacy template the owner fills in. Legal review of the template has not been done.

9. **Safe defaults.** `aeterna_guard` starts in observe mode (records, never kicks) until the owner turns enforce on.
   `aeterna_gate` and `aeterna_pulse` do nothing until the owner pairs Tickets and turns them on.

10. **Devkit commands.** `fivem-devkit doctor` (server checks) and `fivem-devkit scan` (a resource folder scan for
    loaders and risky code) are registered in the devkit CLI once, before the lanes start. `scan` keeps the
    "nothing vouches" rule: there is no allowlist; findings carry context (a `load` of the resource's own file is a
    lower-severity finding than a `load` of fetched text); escrowed `.fxap` files are reported as "not scanned", never
    as clean.

11. **Pilot release.** The owner chose to release without a full live test (2026-12-05):
    - Before release: full CI on one commit (busted, vitest, `fivem-devkit check` and `safety`, the kit graph check,
      Trivy), the attestation, and a smoke test on the kit-test Qbox server and an ESX Legacy server, both installed
      with the recipe: clean start, F9 "Run all" with no FAIL, one player joins.
    - **Lua 5.5.** FXServer Enhanced b180 (2026-12-03) runs Lua 5.5, where a `for` loop variable is constant. Kit code
      must never assign to a loop variable, and runs on b177 and b180. ESX Legacy 1.16.4 itself fails on b180
      (`es_extended` and `esx_lib` assign to loop variables; measured on the ESX test server 2026-12-05), so the ESX
      smoke runs on b177 and the ESX README says so; `fivem-devkit doctor` warns on ESX with a Lua 5.5 server.
    - Version tags carry `-pilot.N` (`aeterna_core@0.3.0-pilot.1`, new packages `0.1.0-pilot.1`, Tickets
      `0.2.0-pilot.1`, devkit `0.2.0-pilot.1`). GitHub releases are marked pre-release; npm uses dist-tag `pilot`.
    - Every README and the site show a "Pilot" notice and a per-package table of what was tested and what was not.
    - Reports come in through a "Pilot bug" issue template; vulnerabilities go through `SECURITY.md`. A report that
      blocks a server from starting, loses data or is a vulnerability is fixed the same day; other breakage on a
      supported framework goes into the next `pilot.N`.
    - The packages leave pilot (`0.3.0` and `0.1.0`) when no such report has stayed open for 14 days and at least one
      outside server runs them, and the owner says so.
    - The 0.2 releases stay published; the recipe pins versions so an owner can go back.

12. **Upgrade from 0.2.** Packages that move to `AeternaCore.fw` need `aeterna_core` 0.3. `kits/starter` gets a
    0.2 → 0.3 note: what changed, and that a Qbox server needs no config change.

## Amendment 2026-12-07: leaving the pilot

The owner chose these on 2026-12-07 (plan "Nakara OSS — Release pilot → latest", D1–D4). They refine decision 11.

1. **Count the 14 days from the latest pilot.** A report that blocks a server from starting, loses data or is a
   vulnerability resets the count: it starts again on the day the `pilot.N` that fixes it is released. Other reports
   go into the next `pilot.N` and do not reset it.
2. **The devkit leaves the pilot on its own.** `@aeterna_game/fivem-devkit` is a tool for code, not a server resource,
   so "an outside server runs it" does not fit. It leaves when `nakara-city` CI passes with the pilot version, no
   blocking report has stayed open for 7 days, and the owner says so. It is then released alone as `0.2.0`; it is not
   in the kit zip.
3. **If no outside server is found by day 14, keep waiting** and review every 14 days. Dropping that criterion needs
   a new owner decision written here.
4. **ESX.** The stable kit release goes ahead while ESX Legacy 1.16.4 still fails on Lua 5.5 (b180+). The kit's
   tested-on table says ESX needs FXServer b177 until upstream fixes it; the kit code itself runs on b177 and b180.
5. **No person joins the game to test a release.** The smoke test in decision 11 ("F9 Run all with no FAIL, one player
   joins") becomes an automated gate, `tools/kit-smoke`: a fresh recipe install on Qbox (b180) and ESX (b177), a
   clean start (every `ensure`d resource started, `[fatal]` 0, script errors 0) and `aeterna_testkit_run` from the
   console with FAIL 0 and MISSING 0. Client-side self-tests run only if an automated client can join; otherwise they
   are reported as GAP. Eye-check cards and player-B tests stay GAP and do not block. The report is attached to the
   release pull request. The owner's part is the T4 steps only: saying the pilot is over, merging, and approving the
   `release` environment.
6. **Stable versions are new releases.** Leaving the pilot means releasing `0.3.0` / `0.1.0` / `0.2.0` through the same
   workflows from one `main` commit. A pilot version is never moved to the npm `latest` dist-tag by hand.

## Consequences

- ESX servers can use the kit, at the cost of testing two frameworks on every release.
- Seven existing packages change at their framework call sites. Their specs mark the change "Changed in 0.3".
- Tickets becomes required for Gate and Pulse. The "15 minutes to a running server" path does not need them.
- A pilot reaches people sooner and with fewer tests; the notice, the safe defaults and the pinned recipe limit the
  harm, and reports drive the fixes.

## Alternatives considered

- **Qbox only.** Less work; misses most Thai servers. Rejected by the owner (D1).
- **A separate bridge package.** Every package would need another edge, and core already owns shared server helpers.
- **A full live test before release.** Rejected by the owner for this release (pilot).

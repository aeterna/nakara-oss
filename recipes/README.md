# txAdmin recipes: Qbox and ESX with the AETERNA Starter Kit 0.3

Two txAdmin custom recipes that install a supported framework, the AETERNA Starter Kit 0.3 pilot and
`nakara_cargen_fix`, with every download pinned to a release tag or commit. Each recipe keeps its txAdmin `server.cfg`
template next to `recipe.yaml`.

| Recipe | Framework | Pinned upstream |
| --- | --- | --- |
| [`qbox/`](qbox/recipe.yaml) | `qbx_core` 1.24.1 | `qbx_vehicles` 1.4.2 · `ox_lib` 3.40.3 · `oxmysql` 2.14.4 · `ox_inventory` 2.48.2 + Lua 5.5 bridge fix at e93310a · `qbx_idcard` and `MugShotBase64` at a commit |
| [`esx/`](esx/recipe.yaml) | `esx_core` 1.16.4 | `oxmysql` 2.14.3 · `ox_lib` 3.40.3 |

## Requirements

- txAdmin with a MySQL/MariaDB database. The recipe runs `connect_database` and imports the framework SQL.
- **Qbox recipe:** FXServer **b180** (Lua 5.5). The FiveM client refuses b177 servers as an outdated version since
  2026-12.
- **ESX recipe:** FXServer **b177** until upstream ESX fixes Lua 5.5. ESX Legacy 1.16.4 still fails on b180 in
  `esx_lib table/shared.lua:116`, `shared/modules/debug.lua:21` and `server/modules/vehicle/types.lua:172`; the
  recipe waits for an upstream ESX release that runs on Lua 5.5 (b180).
- **Qbox on b180:** `ox_inventory` release 2.48.2 still fails at `modules/bridge/qbx/server.lua:74` (assign to
  const). The recipe overwrites the four bridge files from the unreleased upstream commit `e93310a`; remove the four
  overwrite lines when `ox_inventory` ships a release after 2.48.2.
- **Qbox needs `qbx_idcard`:** `qbx_core` 1.24.1 asserts that `qbx_idcard` is started (it needs `MugShotBase64`);
  character creation logs a SCRIPT ERROR without it. `qbx_core` also reads the `playerskins` table for the character
  preview: an appearance resource normally creates it, this recipe ships none, so the recipe creates an empty table
  with the columns `qbx_core` reads.
- **Gate and Pulse**: `aeterna_gate` and `aeterna_pulse` are downloaded but not started by default. Both need a
  paired `nakara_tickets` (`nakara_tickets pair <code>`) and `aeterna_gate_enabled` / `aeterna_pulse_enabled` set to
  `true` first; their `ensure` lines stay commented in the template until then.

## Measured

The P3 smoke 2026-12-06 on b177 installed the ESX recipe, started every kit package and logged `[fatal] 0`.
P3 smoke 2026-12-06 on b180: every kit package started, [fatal] 0, testkit FAIL 0 (Qbox recipe).

## Install

1. In txAdmin open **Settings → Recipes**, add a custom recipe from this folder (`recipe.yaml` plus `server.cfg`),
   or clone this repository and point txAdmin at `recipes/qbox` / `recipes/esx`.
2. Run the recipe. txAdmin asks for the server name, license key and database through its variables; nothing
   secret is stored in this repository.
3. Start the server and run `aeterna_testkit_run` from the console or open F9 and choose **Run all**.
   `aeterna_guard` starts in `observe` mode: it records, it does not block, until you set
   `aeterna_guard_mode` to `enforce`.

## Optional resources

Add a resource to turn its part on. The Qbox recipe already installs `ox_inventory`:

| Resource | Turns on |
| --- | --- |
| `esx_status` and `esx_basicneeds` | hunger and thirst |
| `pma-voice` | phone calls on FiveM Legacy |
| `screenshot-basic` | the camera |
| `ox_inventory` | stash and usable items |

The ESX recipe stops `esx_loadingscreen`: `aeterna_loading` is the one loading screen.

## Versions

Every download in a `recipe.yaml` is pinned to its own release tag; release tags are `<resource>@<version>`. The
0.3 packages are pinned at `0.3.0-pilot.1`, and packages new in 0.3 (`aeterna_firsthour`, `aeterna_thai`,
`aeterna_guard`, `aeterna_gate`, `aeterna_pulse`) at `0.1.0-pilot.1`. The kit version is a comment at the top of each
`recipe.yaml`; bump that comment and every matching URL together. `cfx-server-data`, `qbx_idcard` and
`MugShotBase64` have no release tags, so they are pinned to a commit. The `ox_inventory` bridge overwrites are pinned
to the upstream commit that carries the Lua 5.5 fix.

`aeterna_gate` and `aeterna_pulse` need a paired `nakara_tickets` and their `aeterna_gate_enabled` /
`aeterna_pulse_enabled` convar set to `true`; their `ensure` lines stay commented in the template until then.

## Licensing

The framework and ox resources are downloaded from their upstream tagged sources at install time. They are
GPL-3.0 or LGPL-3.0 and are **not** copied into this MIT repository; the recipe only calls their published
downloads. `qbx_idcard` is GPL-3.0 and `MugShotBase64` is MIT; both are downloaded at install time, not copied. The
AETERNA packages and `nakara_cargen_fix` are MIT.

## Lint

```sh
node --test recipes/test
```

It parses both `recipe.yaml` files and checks that every download is pinned to a release tag or a full commit,
every `download_github` in the Qbox recipe uses a commit `ref`, every `raw.githubusercontent.com` overwrite carries a
commit in its path, every `ensure` in a `server.cfg` has a matching download or is a CFX default, the Qbox recipe
creates and imports `playerskins`, the `ox_inventory` bridge overwrites follow its unzip, and no secret-like key
carries a literal value.

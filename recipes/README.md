# txAdmin recipes: Qbox and ESX with the AETERNA Starter Kit 0.3

Two txAdmin custom recipes that install a supported framework, the AETERNA Starter Kit 0.3 pilot and
`nakara_cargen_fix`, with every download pinned to a release tag. Each recipe keeps its txAdmin `server.cfg`
template next to `recipe.yaml`.

| Recipe | Framework | Pinned upstream |
| --- | --- | --- |
| [`qbox/`](qbox/recipe.yaml) | `qbx_core` 1.23.0 | `ox_lib` 3.40.3 · `oxmysql` 2.14.3 · `ox_inventory` 2.44.0 |
| [`esx/`](esx/recipe.yaml) | `esx_core` 1.16.4 | `oxmysql` 2.14.3 · `ox_lib` 3.40.3 |

The upstream tag names above (`qbx_core` 1.23.0, `ox_inventory` v2.44.0, `esx_core` 1.16.4, `ox_lib` v3.40.3,
`oxmysql` v2.14.3) are checked by the first live install (P3 smoke). Until that run, the recipes are pinned but not
yet proven against those tags.

## Requirements

- txAdmin with a MySQL/MariaDB database. The recipe runs `connect_database` and imports the framework SQL.
- **ESX**: FXServer **b177**. ESX Legacy 1.16.4 assigns to `for` loop variables and fails on b180 (Lua 5.5).
- **Qbox**: `qbx_core` 1.23.x with the pinned ox releases. `qbx_core` 1.24.x is not part of this recipe.
- **Gate and Pulse**: `aeterna_gate` and `aeterna_pulse` are downloaded but not started by default. Both need a
  paired `nakara_tickets` (`nakara_tickets pair <code>`) and `aeterna_gate_enabled` / `aeterna_pulse_enabled` set to
  `true` first; their `ensure` lines stay commented in the template until then.

## Install

1. In txAdmin open **Settings → Recipes**, add a custom recipe from this folder (`recipe.yaml` plus `server.cfg`),
   or clone this repository and point txAdmin at `recipes/qbox` / `recipes/esx`.
2. Run the recipe. txAdmin asks for the server name, license key and database through its variables; nothing
   secret is stored in this repository.
3. Start the server and run `aeterna_testkit_run` from the console or open F9 and choose **Run all**.
   `aeterna_guard` starts in `observe` mode: it records, it does not block, until you set
   `aeterna_guard_mode` to `enforce`.

## Versions

Every download in a `recipe.yaml` is pinned to its own release tag; release tags are `<resource>@<version>`. The
0.3 packages are pinned at `0.3.0-pilot.1`, and packages new in 0.3 (`aeterna_firsthour`, `aeterna_thai`,
`aeterna_guard`, `aeterna_gate`, `aeterna_pulse`) at `0.1.0-pilot.1`. The kit version is a comment at the top of each
`recipe.yaml`; bump that comment and every matching URL together.

The upstream tag names (`qbx_core` 1.23.0, `ox_inventory` v2.44.0, `esx_core` 1.16.4, `ox_lib` v3.40.3,
`oxmysql` v2.14.3) are checked by the first live install (P3 smoke). The recipes are not proven against them until
that install.

`aeterna_gate` and `aeterna_pulse` need a paired `nakara_tickets` and their `aeterna_gate_enabled` /
`aeterna_pulse_enabled` convar set to `true`; their `ensure` lines stay commented in the template until then.

## Licensing

The framework and ox resources are downloaded from their upstream tagged sources at install time. They are
GPL-3.0 or LGPL-3.0 and are **not** copied into this MIT repository; the recipe only calls their published
downloads. The AETERNA packages and `nakara_cargen_fix` are MIT.

## Lint

```sh
node --test recipes/test
```

It parses both `recipe.yaml` files and checks that every download is pinned to a release tag, every `ensure` in a
`server.cfg` has a matching download or is a CFX default, and no secret-like key carries a literal value.

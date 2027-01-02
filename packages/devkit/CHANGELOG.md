# Changelog

## Unreleased

- `doctor`: move `stripComment`, `parseServerCfg`, and text-only checks (`checkCfgText`) into `src/doctor/cfg.js` with no imports so browser tools can reuse them; `src/doctor/index.js` re-exports the parser helpers and keeps the same finding order.
- `doctor`: update `doctor/esx-lua55` to advise running ESX Legacy 1.16 on a FiveM Legacy server (`recipes/README.md`) instead of b177.

## 0.3.0-pilot.1 - 2026-12-22

- `doctor --target enhanced [folder]`: checks what stops a FiveM Legacy server from moving to FiveM Enhanced (`docs/doctor.md`). Nothing changes in `doctor` without `--target`.

## 0.2.0 - 2026-12-18

First stable release since 0.1.2. It holds everything in `0.2.0-pilot.1` below, plus what is listed here.

- `scan <folder>` (in the pilot, missing from its notes): scans a downloaded script before you install it. It needs no config file and no `oss.json`, and it never calls a folder safe (`docs/scan.md`).
- `doctor [folder]` (in the pilot, missing from its notes): checks a server install, from the folder that holds `server.cfg` (`docs/doctor.md`).
- Findings of severity `info` print with `·` instead of the error mark, and as `::notice` on GitHub Actions. Exit codes do not change.
- `guard-migrate <folder> [--patch <file>]`: prints a unified diff that moves a resource's server net events onto `AeternaGuard.event` for a person to review; never writes into the resource. Event names built at runtime, handlers with 2+ parameters, handlers passed by name, shared scripts and handlers whose body uses an outer `src` are reported, not rewritten (`packages/devkit/docs/guard-migrate.md`). Agent: AGY CLI - gemini-4-hydrogen-medium.

## 0.2.0-pilot.1 - 2026-12-06

- `safety`: count the fxmanifest `loadscreen` key as NUI use, and accept `SaveResourceFile` paths built from a literal prefix covered by a `files.write` glob (e.g. `'photos/' .. id .. '.jpg'` with `photos/*`).
- `safety`: add the optional `capabilities.httpHandlers` field and the `undeclared-http-handler` rule for `SetHttpHandler`; unused entries are reported as `over-declared`.
- `safety`: add the `font-assets` rule enforcing that fonts under `packages/*` live only as `.woff2` in `packages/<pkg>/html/fonts/` with `OFL.txt` in the same folder and at most 1 MB of fonts per package, and rejecting `.ttf`/`.otf`/`.woff`/`.eot` and `.svg` files (`launcher/assets/**` stays exempt).

## 0.1.2

- `busted`: expand FiveM native stubs with client/server KVP storage (`GetResourceKvp*`, `SetResourceKvp*`, `DeleteResourceKvp`), persistent statebags (`Entity(h).state` with `:set()`), routing buckets (`Get/SetPlayerRoutingBucket`, `Get/SetEntityRoutingBucket`), and world entity inspection stubs (`DoesEntityExist`, `GetEntityCoords`, `GetEntityHealth`, `GetEntityModel`, `GetAllVehicles`, `GetAllPeds`, `GetVehicle*`, `Network*`).

## 0.1.1

- `nui-escape`: add `extraDirs` option to scan non-manifest directories (e.g. server overrides).

## 0.1.0

- Initial public release: `check` (9 static checks), `safety` scanner with `oss.json` capability
  enforcement, busted harness.

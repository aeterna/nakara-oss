# aeterna_guard red-team kit (dev-only)

This folder is a dev-only red-team kit for `aeterna_guard` and the `aeterna_guard_demo` target. It is **never shipped**:
release zips are built only from `packages/<name>`, and the repository's default devkit roots are `packages` and
`templates`. Do not install this kit on a live server.

## What is in the kit

| Folder | Resource | Side | What it does |
| --- | --- | --- | --- |
| `guard_demo/` | `aeterna_guard_demo` | server | Registers the guarded event `aeterna_guard_demo:sv:action` through `AeternaGuard.event`, and the mod-tier command `aeterna_guard_demo_mod` through `AeternaGuard.command`. Both handlers only print a line. |
| `guard_redteam/` | `aeterna_guard_redteam` | client | Registers the command `aeterna_guard_redteam`. It fires the demo event with the bad cases below, runs the mod command without the mod ACE, and prints one `<case> sent` line per case. |

The demo event is registered with:

- schema `{ amount = integer 1..10 }`
- ACE `aeterna.guard.demo`
- rate `{ max = 10, windowMs = 10000 }`
- near `{ coords = vector3(0, 0, 70), maxDist = 50.0 }`

The red-team command has two forms:

- `aeterna_guard_redteam` runs `valid`, `wrong_type`, `oversized_payload`, `missing_field`, `flood_15` and
  `mod_command_without_ace`.
- `aeterna_guard_redteam far` sends one valid payload from the tester's current position. It does **not** teleport the
  tester; move far away yourself first. This is the manual far case.

The kit's capability manifests are `guard_demo/oss.json` and `guard_redteam/oss.json`, so a scan of
`tools/guard-redteam` stays clean.

## Prerequisites

- A kit-test FXServer built as described in [`docs/maintainers/live-test.md`](../../docs/maintainers/live-test.md).
- `aeterna_core` and `aeterna_guard` running on that server.
- A test client that has the event ACE, but **not** the mod ACE. The mod command test is supposed to fail.

On the kit-test server, give only the event ACE (replace the placeholder identifier; do not use a real secret):

```cfg
add_ace identifier.license:REPLACE_WITH_TEST_CLIENT aeterna.guard.demo allow
```

Do not add `aeterna.guard.mod` for the test client.

## Copy both resources to the kit-test server

The resource folder name is the FiveM resource name, so copy the kit folders under the names the kit expects:

```sh
mkdir -p <kit-test-server>/resources/aeterna_guard_demo <kit-test-server>/resources/aeterna_guard_redteam
cp -r tools/guard-redteam/guard_demo/.    <kit-test-server>/resources/aeterna_guard_demo/
cp -r tools/guard-redteam/guard_redteam/. <kit-test-server>/resources/aeterna_guard_redteam/
```

From the server console, refresh after adding them, then start them:

```text
refresh
ensure aeterna_guard_demo
ensure aeterna_guard_redteam
```

After editing a resource, use `stop <resource>` and then `start <resource>`. The live-test notes record that
`restart` did not reload reliably on FXServer Enhanced. Wait for `Started resource aeterna_guard_demo` in the log.

## Observe run (the default)

1. Leave `aeterna_guard_mode_event` unset, or set it to `observe`, and restart `aeterna_guard` and
   `aeterna_guard_demo` if you changed it.
2. Get the tester within 50 m of `vector3(0, 0, 70)`. The check is 3D, height included, so use a dev teleport or
   noclip tool to reach the point itself. The red-team script never teleports. The valid and flood cases need the
   tester at the guarded point.
3. In the client console, run `aeterna_guard_redteam`. It prints one line per case, ending with
   `mod_command_without_ace sent`.
4. On the server console, run `aeterna_guard_audit 50` and compare the records with the observe column below.
5. Move the tester more than 50 m from `vector3(0, 0, 70)`, wait at least 10 s so the rate window has cleared, then
   run `aeterna_guard_redteam far` in the client console. Read `aeterna_guard_audit 50` again.

Wait at least 10 s between complete runs as well; a previous run's rate window is otherwise still active.

## Enforce run

1. On the server console, set the event check to enforce:
   ```text
   set aeterna_guard_mode_event enforce
   ```
2. Restart `aeterna_guard` and `aeterna_guard_demo` so both load the new mode:
   ```text
   restart aeterna_guard
   restart aeterna_guard_demo
   ```
   If the log does not show the resources re-reading the mode, use `stop aeterna_guard` + `start aeterna_guard` and
   the same for `aeterna_guard_demo` (the live-test loop's measured behaviour).
3. Stand within 50 m of `vector3(0, 0, 70)` again and run `aeterna_guard_redteam`.
4. Move far, wait 10 s, run `aeterna_guard_redteam far`.
5. Compare `aeterna_guard_audit 50` with the enforce column below.

The command tier is enforced in both modes, so `mod_command_without_ace` is blocked before and after the mode change.

## Expected audit records

Each record also carries `id`, `at`, `mode`, `src`, `name`, `license`, `resource` and `subject`; the table lists the
values the demo cases vary.

| Case (printed by the client) | Path | `check` | `detail` | Observe `action` | Enforce `action` |
| --- | --- | --- | --- | --- | --- |
| `valid` | event | — | — | — (accepted; handler prints) | — (accepted; handler prints) |
| `wrong_type` | event | `event` | `amount: type` | `blocked` | `blocked` |
| `oversized_payload` | event | `event` | `blob: not allowed` | `blocked` | `blocked` |
| `missing_field` | event | `event` | `amount: type` | `blocked` | `blocked` |
| `flood_15` | event | `event` | `rate 10/10000` | `recorded` | `blocked` |
| `far` | event | `event` | `far <rounded m>` (or `far`) | `recorded` | `blocked` |
| `mod_command_without_ace` | command | `command` | `ace aeterna.guard.mod` | `blocked` | `blocked` |

Notes on the table:

- `wrong_type`, `oversized_payload` and `missing_field` fail the schema at check 2, so they are blocked in both modes,
  and the handler never runs. `oversized_payload` sends `{ amount = 5, blob = <4096-byte string> }`; the validator
  rejects the extra field, and the audit detail never contains the string.
- `flood_15` sends 15 valid calls in one burst. The valid case has already used one slot in the 10 s window, so six of
  the 15 flood calls are over `rate 10/10000`; each over-limit call writes one record. In observe the handler still
  runs for those calls; in enforce it does not.
- `far` needs a real distance failure and a clear rate window. In observe the handler still runs after the `far`
  record; in enforce it does not. If the rate window is still full, the detail is `rate 10/10000` instead of `far`.
- `mod_command_without_ace` runs the server command from the test client without ACE `aeterna.guard.mod`. The command
  tier is always enforced, so it is `blocked` in observe and in enforce, and the demo command handler never prints.
- A schema-valid event case that shows `ace aeterna.guard.demo` means the test client lacks the event ACE. Give the
  identifier from the prerequisites and restart the demo.
- An empty `aeterna_guard_audit 50` means the resources are not both running, or the audit command was not run from
  the console or an admin source.

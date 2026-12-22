# kit-smoke

Automated smoke gate for the AETERNA Starter Kit. It reads an FXServer console log and the JSON report written by
`aeterna_testkit`, then decides pass/fail without a human in the game.

- `log-check.mjs` — `redact` secret-looking lines, read `ensure` lines from server configs, and summarize fatal
  errors, script errors, started/couldn't-start resources and missing expected resources.
- `report-check.mjs` — validate the `aeterna_testkit.report/1` report shape, collect failures and gaps, and render a
  Markdown summary.
- `plan.mjs` — turn a txAdmin recipe into the smoke plan: parse the one-line JSON tasks, pin the framework's port and
  FXServer image, and swap kit release downloads for local files when a kit directory provides them.
- `trigger/kitsmoke_trigger/` — test-server-only resource that starts the kit's test suite from the server
  console, so the gate needs no person in the game. Never released; only installed by the smoke runner.

## Commands

```bash
node tools/kit-smoke/log-check.mjs <log-file> [--cfg <server.cfg>] [--cfg <second.cfg> ...]
node tools/kit-smoke/report-check.mjs <latest.json> --fw <name> --sha <sha>
```

## Exit codes

- `0` — the log/report passes.
- `1` — the log/report does not pass.
- `2` — usage error, unreadable file or invalid JSON.
- `3` — (`log-check.mjs`) license server returned HTTP 429; wait and repeat.

Run the tests with `node --test tools/kit-smoke/test`.

## Runner (`run.mjs`)

Runs the whole gate from the Mac against a Windows host over SSH; no person joins the game.

The host needs OpenSSH reachable as `--host`, Docker with the two recipe images, and the shared test key file
`win/host-setup.ps1` reads. The Mac needs this repo and `tools/kit-smoke/win/install.ps1` next to the existing
`teardown.ps1`; `--kit-dir` supplies local release zips instead of GitHub downloads.

```bash
node tools/kit-smoke/run.mjs (--fw <qbox|esx> | --cell <cell>) [--host pik-windows] [--kit-dir <dir>] [--out <dir>] [--keep] [--timeout-min 25]
```

Use `--fw` for Kit 0.3 (`qbox` or `esx`), or `--cell` for one of the four ADR 0009 cells (`qbox-gta5enhanced`,
`esx-gta5enhanced`, `qbox-gta5`, `esx-gta5`); passing both is a usage error. A cell marked `"waits"` in
`kits/starter/evidence/targets.json` prints what it waits for and exits `0` without starting anything.

It builds the plan, uploads it and the server template to `C:\aeterna-smoke\<name>-in\`, runs `install.ps1`, waits
up to 8 minutes for the console log, writes a trigger id, waits up to 5 minutes for the testkit report, then prints
the summary. `<name>` is `<cell>` or `<fw>`, so each cell keeps its own host folders and containers. `--timeout-min`
bounds the install step. Unless `--keep` is set, it runs `teardown.ps1`.

Outputs in `--out` (default `<tmp>/kit-smoke/<name>-<yyyymmdd-hhmmss>`): `plan.json`, `server.log` (redacted lines
only), `log-check.json`, `latest.json` and `summary.md`.

Exit codes: `0` log and report pass (or cell waits) · `1` the log or report gate failed · `2` usage error or missing
kit zips · `3` host or install failure, license server HTTP 429 (wait and repeat), a timeout, or the report never appeared.

## Plan (`plan.mjs`)

- `parseRecipe(text)` — every one-line JSON task after `tasks:`, in order. Header and comment lines are ignored; a
  task line that fails to parse throws an error naming the line number.
- `readTargets(path)` — reads and validates `kits/starter/evidence/targets.json`.
- `toPlan(tasks, { fw, cell, targets, targetsPath, kitZips })` — returns `{ fw, port, image, tasks }` for Kit 0.3
  `--fw`, or `{ cell, fw, port, image, tasks }` (or `{ cell, fw, port, waits, tasks: [] }`) for `--cell` using the
  build in `targets.json`: `game-server-fxserver-enhanced:b<build>` (`gta5enhanced`) or
  `game-server-fxserver-legacy:<build>` (`gta5`), on ports `30170` (`qbox-gta5enhanced`), `30180` (`esx-gta5enhanced`),
  `30190` (`qbox-gta5`), `30200` (`esx-gta5`). Only the ten recipe actions the runner implements are allowed — any other
  action throws, so the runner can never skip a recipe step silently — and every `path`, `dest`, `src` (when not a URL)
  and `file` value must start with `./` and never contain `..`. A `download_file` from this repository's releases whose
  zip name is a key of `kitZips` becomes `{ action: 'local_file', name, path }`; every other task is kept as it is.
- `releaseZipNames(tasks)` — the nakara-oss release zip names a parsed recipe downloads, in order.

## Smoke trigger (`trigger/kitsmoke_trigger`)

Server-only resource for the test server. Every 2 s it reads its own `trigger.txt`, and for each new id matching
`^%w[%w%-]*$` it runs `ExecuteCommand('aeterna_testkit_run')` exactly once and prints
`[kitsmoke_trigger] <id> run`. It cannot run any other command, whatever the file contains.

# Kit evidence file

One file per test cell says what was tested in that cell. The site and `kits/starter/README.md` build their support tables
from these files; nobody types a level by hand ([ADR 0009](../adr/0009-supported-frameworks-editions-and-evidence.md)
decision 6).

Written by: Claude Code - Claude Opus 5.6 (2026-12-22) · Status: contract for Kit 0.4; the writer, the check and the table
builder do not exist yet.

## Files

All in `kits/starter/evidence/`. `<cell>` is `qbox-gta5enhanced`, `esx-gta5enhanced`, `qbox-gta5` or `esx-gta5`.

| File | Written by | On a new run |
| --- | --- | --- |
| `<cell>.kit-smoke.json` | `tools/kit-smoke`, after its own run | replaced |
| `<cell>.outside.json` | the same tool, from a report an outside server sent | merged: each package in the report replaces that package's entry, the others stay |
| `targets.json` | a person, in a pull request | the framework version and FXServer build each cell is tested on, and the required tests |

A missing file is allowed: nothing was tested that way. History stays in git.

## Source: `aeterna_testkit.report/2`

Report 1 cannot fill this file: it has no edition, framework or completeness, and its schema refuses unknown keys. Report 2
keeps every field of report 1 and adds:

| Field | Meaning |
| --- | --- |
| `env.gamename` | what `AeternaCore.env.gamename()` returns |
| `env.framework` | `{ "name": "qbx_core" \| "es_extended" \| "standalone", "version": string \| null }` |
| `complete` | `true` only when every planned test ended by itself: no cancel, no run time limit |

The writer refuses a report 1, a report with `cancelled` `true` or `complete` `false`, and one whose `gamename` and framework
do not match the cell.

## Evidence file

```json
{
  "schema": "aeterna.kit-evidence/1",
  "cell": "qbox-gta5enhanced",
  "source": "kit-smoke",
  "packages": {
    "aeterna_core": {
      "version": "0.4.0-pilot.1",
      "core": "0.4.0-pilot.1",
      "date": "2026-12-22",
      "commit": "<40 hex, or null>",
      "fxserver": "180",
      "framework": { "name": "qbx_core", "version": "1.24.1" },
      "level": "console",
      "pass": 14, "playerPass": 0, "fail": 0, "missing": 0,
      "requiredPassed": [],
      "notRun": [{ "name": "aeterna_core.fw_money_roundtrip", "state": "GAP" }]
    }
  }
}
```

The values above only show the shape; they are not a result. Each package carries its own run data, because an outside
report may cover only some packages.

| Field | Rule |
| --- | --- |
| `source` | `kit-smoke` or `outside` |
| `version`, `core` | the versions of the package and of `aeterna_core` in the report's `kit` |
| `commit` | the commit the packages were built from when the runner knows it; `null` for an outside report |
| `pass`, `fail`, `missing` | this package's rows in that state |
| `playerPass` | PASS rows of kind `ped` or `eye` in a run started from the menu (`by` is `menu`): these ran on the real client of the person who started it |
| `requiredPassed` | this package's tests listed in `targets.json` `required` that have a PASS row. A name that is also in `notRun` is an error. `fw_money_roundtrip` and `reward_give` change money, so they pass only in a run with destructive tests turned on; the guide for outside servers says so |
| `notRun` | every SKIP, MOCK and GAP row, by name. The table prints how many; the names are in this file |
| `level` | computed, never chosen. `none` when `pass` is 0, or `fail` or `missing` is above 0. `player` when `playerPass` is above 0 and `requiredNotPassed` is empty. Otherwise `console` |

`requiredNotPassed` is not stored: it is the `required` list in `targets.json` today minus `requiredPassed`. The table and the
check both compute it, so a required test added later also applies to old evidence. A report row in a state other than PASS,
FAIL, SKIP, GAP, MOCK or MISSING is refused.

```json
{
  "schema": "aeterna.kit-targets/1",
  "cells": {
    "qbox-gta5enhanced": { "framework": { "name": "qbx_core", "version": "1.24.1" }, "fxserver": "180" }
  },
  "required": {
    "aeterna_core": ["aeterna_core.fw_player", "aeterna_core.fw_money_roundtrip"],
    "aeterna_firsthour": ["aeterna_firsthour.reward_give"]
  }
}
```

The framework version is the one the resource itself reports (its manifest). ESX release 1.16.4 reports `1.16.3`, so the
`esx-gta5` cell pins `1.16.3`.

A cell that waits for an upstream release has `"waits": "<reason>"` instead of `framework` and `fxserver`.

## Building the table

For each package and cell:

1. Drop an entry whose `version` is not the package's current version, or whose `core` is not the current `aeterna_core`.
2. Drop a `kit-smoke` entry whose `framework` or `fxserver` differs from `targets.json`. An `outside` entry may differ, and the
   table prints what it ran on, but its framework version must be in the "Full" column of ADR 0009 decision 2.
3. If an entry that is left has `fail` or `missing` above 0, the cell shows "not tested" with the word "failed".
4. Otherwise show the highest level left, its date, framework version and build, the tests in `requiredNotPassed` in
   words, and the number of rows in `notRun`. With nothing left, show "not tested", or the `waits` reason.

**CI check.** It fails when a file breaks this contract, when `level` is not what the rule gives, or when a table on the
site or in the kit README differs from what the files produce.

The two site pages (`site/starter-kit/` in Thai, `site/en/starter-kit/` in English) get a shorter table from the same cell
result: each cell shows its not-run count, dates and builds go in one line below it, and test names stay in the kit README.

**Never in the file:** a player's name or identifier, a server name, an IP address, a license key, a log line or a row's
`detail` text. An outside server is recorded only as `"source": "outside"`.

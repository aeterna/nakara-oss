# aeterna_guard benchmark kit (dev-only)

This folder measures how much server CPU the `aeterna_guard` event path costs. It is **never shipped**: release zips are
built only from `packages/<name>`, and the devkit's default roots do not include `tools/`. Run it on a test server, not
on a live one. Spec: [`docs/specs/aeterna_guard.md`](../../docs/specs/aeterna_guard.md) § Benchmark kit.

## What it measures

The bench simulates players by building one guarded wrapper per simulated player with
`AeternaGuard._selftestEvent`, the seam the guard's own self-tests use. Each call runs the same path as an event
registered with `AeternaGuard.event`: source check, schema check, rate limit, and, when the rate check fails, the audit
record. Simulated ids start at 60001, so they never equal a connected player.

Two scenarios, both in `observe` mode, so nothing is blocked and no player is dropped:

| Scenario | Rate | What it shows |
| --- | --- | --- |
| `pass` | `perSecond * 2` per second | The cost of a normal call that passes every check |
| `flood` | 1 per minute | The cost when almost every call fails the rate check and writes (folds into) an audit record |

## Install

```cfg
ensure aeterna_core
ensure aeterna_guard
ensure aeterna_guard_bench      # copy tools/guard-bench/guard_bench into your resources folder
```

## Commands (server console only)

| Command | What it does |
| --- | --- |
| `aeterna_guard_bench <players 1-128> <seconds 5-300> <perSecond 1-50> <pass\|flood>` | Runs the scenario for `seconds`. Every 50 ms it fires `players * perSecond / 20` calls spread over the simulated players and times each batch with `os.clock()` |
| `aeterna_guard_bench_micro <calls 1000-1000000>` | Runs `calls` passing calls for one simulated player in one go. **It blocks the server thread while it runs.** Its figure is dominated by the rate limiter's window scan (see below), not by a normal call |

One run at a time; a second command prints `busy`.

## Reading the output

```
[aeterna_guard_bench] start players=32 seconds=60 perSecond=10 scenario=pass
[aeterna_guard_bench] result players=32 perSecond=10 scenario=pass calls=19200 handled=19200 cpu_ms=… ms_per_s=… us_per_call=… worst_tick_ms=… ticks=1200
[aeterna_guard_bench] micro calls=100000 cpu_ms=… us_per_call=…
```

- `ms_per_s`: CPU milliseconds the guard path used per second of wall time. Compare it with a resource monitor reading.
- `us_per_call`: average cost of one call in microseconds.
- `worst_tick_ms`: the slowest 50 ms batch.
- `handled`: calls that reached the event handler. In `pass` it equals `calls`; in `flood` it also equals `calls`,
  because `observe` records the failure and still runs the handler.

`os.clock()` is the CPU time of the whole server process, so other work on the server adds noise. Run on an idle test
server and repeat a run if a number looks off.

## Why the micro figure is high

`AeternaCore.rateLimit` keeps one timestamp per allowed call inside the window and scans them on each call. The micro
command lets one player make `calls` calls inside one second, so the window grows to `calls` entries and each call
scans all of them (100,000 calls measured 147 µs per call on 2026-12-09). A normal event's window holds at most its
`max` entries per player, so use the `us_per_call` of a `pass` run for the cost of a normal call.

## Not measured

- The `ace`, `near` and `bucket` event checks: they call natives for a real connected player.
- The explosion, entity and money checks: they are driven by game events and framework calls that a bench cannot fake
  without clients.
- Network cost.

The client's game edition (Legacy or Enhanced) does not change these numbers: everything measured runs in the server's
Lua runtime.

## Tests

The argument parsing, the calls-per-tick carry and the output lines live in `guard_bench/logic.lua` (pure Lua) with
specs in `spec/logic_spec.lua`. CI does not run them (`tools/` is outside `npm run test:lua`). Run them from the
repository root:

```bash
busted tools/guard-bench/spec
```

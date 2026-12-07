# kit-smoke

Automated smoke gate for the AETERNA Starter Kit. It reads an FXServer console log and the JSON report written by
`aeterna_testkit`, then decides pass/fail without a human in the game.

- `log-check.mjs` — `redact` secret-looking lines, read `ensure` lines from server configs, and summarize fatal
  errors, script errors, started/couldn't-start resources and missing expected resources.
- `report-check.mjs` — validate the `aeterna_testkit.report/1` report shape, collect failures and gaps, and render a
  Markdown summary.

## Commands

```bash
node tools/kit-smoke/log-check.mjs <log-file> [--cfg <server.cfg>] [--cfg <second.cfg> ...]
node tools/kit-smoke/report-check.mjs <latest.json> --fw <name> --sha <sha>
```

## Exit codes

- `0` — the log/report passes.
- `1` — the log/report does not pass.
- `2` — usage error, unreadable file or invalid JSON.

Run the tests with `node --test tools/kit-smoke/test`.

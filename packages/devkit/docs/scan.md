# `fivem-devkit scan` — third-party folder scan
```sh
fivem-devkit scan path/to/resource
fivem-devkit scan path/to/resources --format json
```
`scan` inspects a resource folder, or a folder of resources, before installation. It reuses the
[`safety`](safety.md) lexers and file model, but it does **not** read `oss.json` and has **no
allowlist**: nothing about a third-party folder vouches for its code. Findings carry a severity and a
`file:line`; exit code is 1 when any `error` is present. A scan is not a safety certificate: the
summary never calls a folder clean, and escrowed, binary or bytecode files are listed as **not
scanned**, not as safe.

| Finding | Severity | Meaning |
|---|---|---|
| `dynamic-load` | error / warn | `load`/`loadstring` of fetched text is an error; loading the resource's own file, or a source the scan cannot resolve, is a warning. |
| `obfuscation` | warn | Long `\xNN`/`\ddd` runs, base64 blobs ≥ 200 chars, long `string.char`/`fromCharCode` lists, lines > 1000 chars. |
| `host-exec` | error | `os.execute` or `io.popen`. |
| `env-tamper` | error | `debug.*`, `getfenv` or `setfenv`. |
| `invoke-native` | error | Server-side `Citizen.InvokeNative`/`_in`. |
| `ace-command` | error | `ExecuteCommand` with `add_ace`, `add_principal`, `exec` or `set`. |
| `code-eval` / `host-access` | error | JS `eval`, `new Function`, `child_process` or `fs`. |
| `http` | warn / info | `PerformHttpRequest` with a runtime host (warn) or a literal host, named in the message (info). |
| `parse-error` | warn | A Lua or JS file the scanner could not parse. |
| `not-scanned` | info | `.fxap` (`not scanned (escrowed)`), Lua bytecode, or a binary/archive file. |

Framework code that uses exports, events, MySQL calls and NUI normally produces no error findings;
treat warnings as review prompts, not as a clean bill of health.

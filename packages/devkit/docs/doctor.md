# `fivem-devkit doctor` — server install checks

`doctor` reads a running server folder (`server.cfg` and its resources) for OneSync, `ensure` targets, dependency order and plain-text secrets.

```sh
fivem-devkit doctor                 # current directory (the folder holding server.cfg)
fivem-devkit doctor path/to/server  # a server folder
fivem-devkit doctor --format json   # machine-readable findings
```

Exit code is 1 when a finding has severity `error`; warnings and info do not fail the run. Every
finding names its `file` and `line`, and `doctor` never prints a convar value.

## Checks

| id | severity | meaning and fix |
|---|---|---|
| `doctor/server-cfg-missing` | error | No `server.cfg` in the given folder. Pass the server root, or run from it. |
| `doctor/onesync-off` | warn | `onesync` is missing or not `on`. Add `onesync on`; modern resources assume OneSync. |
| `doctor/scripthook-allowed` | warn | `sv_scriptHookAllowed` is not `0`. Set `sv_scriptHookAllowed 0` so ScriptHookV clients are refused. |
| `doctor/missing-resource` | error | An `ensure`/`start` names a folder that is not under `resources/`. Restore the resource or remove the line. Category folders such as `resources/[local]/my_res` are found by their folder name. |
| `doctor/dependency-order` | error | A resource is ensured before a resource in its `fxmanifest.lua` `dependencies`. Move the dependency's `ensure` above it. |
| `doctor/multiple-loadscreens` | warn | More than one ensured resource declares `loadscreen`. Only one loading screen can run; stop or remove the others. `aeterna_loading` is the kit's screen. |
| `doctor/conflicting-frameworks` | error | `qbx_core` and `es_extended` are both ensured. A server supports one framework; remove the other. |
| `doctor/esx-lua55` | warn | `es_extended` is present and the server build is b180 or newer, where FXServer runs Lua 5.5. ESX Legacy 1.16 fails there; run ESX on b177. |
| `doctor/build-unknown` | info | `es_extended` is present but no `citizen/` or `alpine/` version file gives the build, so the ESX/Lua 5.5 check cannot run. The file may contain `b180`, or a bare build number. |
| `doctor/aeterna-core-order` | error | An `aeterna_*` resource is ensured before `aeterna_core`. Ensure `aeterna_core` first; the other kit packages depend on it. |
| `doctor/plaintext-secret` | error | `sv_licenseKey` or `mysql_connection_string` is set in `server.cfg`. Move it to a file loaded with `exec` and keep that file out of version control. The value is never printed. |
| `doctor/rcon-password` | warn | `rcon_password` is set in `server.cfg`. Move it to an `exec`'d file and restrict who can read it. The value is never printed. |

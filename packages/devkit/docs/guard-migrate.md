# `fivem-devkit guard-migrate`

Emits a unified diff that moves a resource's server-side net events onto `AeternaGuard.event`, without modifying the resource folder.

## Usage

```bash
fivem-devkit guard-migrate <folder> [--patch <file>]
```

- Reads server-side Lua files listed by `fxmanifest.lua` (`server_script(s)`, `shared_script(s)`).
- Prints the unified diff (`a/` and `b/` paths relative to `<folder>`) to stdout, or writes it to `<file>` when `--patch <file>` is given (must be outside `<folder>`).
- Exits `0` with an empty diff and `nothing to migrate` on stderr when nothing applies; exits `2` when `fxmanifest.lua` is missing or `--patch` is inside `<folder>`.

## Rewritten shapes

- `RegisterNetEvent('<literal>', function() … end)` and `RegisterServerEvent` with 0 parameters:
  rewritten to `AeternaGuard.event('<name>', false, {}, function(src) … end)`.
- 1 parameter `p`:
  rewritten to `AeternaGuard.event('<name>', TODO_SCHEMA_<n>, {}, function(src, p) … end)` with `local TODO_SCHEMA_<n> = nil -- guard-migrate: describe the payload of '<name>' (aeterna_core § Validation)` added at the top of the file.
  `AeternaGuard.event` refuses `nil` schemas until a person fills them in.
- If anything is rewritten and `fxmanifest.lua` has no `@aeterna_guard/lib/server.lua`, `server_script '@aeterna_guard/lib/server.lua'` is added before the first server script.

## Reported (not rewritten)

Printed to stderr as `<file>:<line>: <reason>` in stable file/line order:

- Event name built at runtime
- Handler with 2+ parameters or `...`
- Handler passed by name
- `RegisterNetEvent(name)` followed by a separate `AddEventHandler`
- Events already registered through `AeternaGuard.event`

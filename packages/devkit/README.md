# @aeterna_game/fivem-devkit

Tooling for FiveM resource authors and server owners:

Scan a downloaded script before you install it. One command, no config file; it reads code and never runs it:

```bash
npx @aeterna_game/fivem-devkit scan ./some_script
```

- **`scan`** — finds remote code loading, OS commands, obfuscation and other risky code in a third-party folder. It
  never calls a folder safe. See [docs/scan.md](docs/scan.md).
- **`doctor`** — checks a server install, from the folder that holds `server.cfg` (`--target enhanced` checks readiness for FiveM Enhanced). See [docs/doctor.md](docs/doctor.md).
- **`check`** — static checks for bugs that luacheck and the FiveM runtime stay silent about
  (missing exports, dead NUI callbacks, NUI focus with no way out, Lua's 200-locals limit, …).
  See [docs/checks.md](docs/checks.md).
- **`safety`** — scans any resource for dangerous code (dynamic `load`, OS commands, secret convar
  reads, ACE grants, obfuscation, binaries) and checks the code against its declared capabilities
  (`oss.json`). See [docs/safety.md](docs/safety.md).
- **`guard-migrate`** — emits a unified diff moving server net events onto `AeternaGuard.event`. See [docs/guard-migrate.md](docs/guard-migrate.md).
- **busted harness** — FiveM native stubs + a resource loader so you can unit-test resource Lua
  offline. See [busted/README.md](busted/README.md).

## Usage

```bash
npx @aeterna_game/fivem-devkit scan ./some_script    # a downloaded script; no config needed
npx @aeterna_game/fivem-devkit list
npx @aeterna_game/fivem-devkit check                 # uses ./.fivem-devkit.json
npx @aeterna_game/fivem-devkit safety ./resources/[local]/some_resource
```

Exit code 1 when any error is found, so it works as a CI gate. `--format github` (automatic on
GitHub Actions) turns findings into PR annotations.

## Config — `.fivem-devkit.json`

```json
{
  "roots": ["resources"],
  "specRoots": ["spec"],
  "checks": { "export-calls": { "ignore": { "my_res:futureHook": "planned API, called before it exists" } } },
  "safety": { "allow": { "dynamic-url": [{ "path": "my_res/server/http.lua", "reason": "URL built from declared convar" }] } },
  "plugins": ["./tools/devkit/my-project-check.mjs"]
}
```

Project-specific checks are plugins with the same interface as the built-ins
(`{ id, description, defaults, run(ctx, options) }`, see `src/checks/index.js`).

## License

MIT

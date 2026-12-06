# aeterna_gate

Discord-application whitelist for the AETERNA Starter Kit 0.3 ([ADR 0006](../../docs/adr/0006-kit-0-3-framework-bridge-and-pilot.md) · [spec](../../docs/specs/aeterna_gate.md)).

**Pilot:** this package is part of Starter Kit 0.3, released as a pilot (pre-release `0.1.0-pilot.1`) without a full live test ([ADR 0006](../../docs/adr/0006-kit-0-3-framework-bridge-and-pilot.md) decision 11). What was tested and what was not: [the kit's pilot table](../../kits/starter/README.md#pilot). Report breakage with the [Pilot bug](https://github.com/aeterna/nakara-oss/issues/new?template=pilot-bug.yml) template; vulnerabilities go through [SECURITY.md](../../SECURITY.md).

```cfg
ensure aeterna_core
ensure nakara_tickets          # pair it first: nakara_tickets pair <code>
ensure aeterna_gate
set aeterna_gate_enabled true
set aeterna_gate_apply_url "https://tickets.example.com/apply/<guildId>"
```
Gate does nothing until enabled. Approved `discord:`/`license:` identifiers connect; a player without Discord gets a link code on the connect screen. Approvals still arrive while Gate is off, and approved players still connect while Tickets is down. `Config.revokeDropsOnline` defaults to false. No client script, NUI or net events. Console: `aeterna_gate_approve|revoke|check <identifier>` (ACE `aeterna.gate.admin`); F9 self-tests register with `aeterna_core`.

# Using nakara_rongroi next to a runtime anticheat

A runtime anticheat watches the game while it runs and flags or bans. `nakara_rongroi` does something else: when
staff want to know more about a player, it collects evidence from that player's PC through Rongroi Connect, with the
player's consent, and shows it to staff. It never bans, kicks or scores anyone.

The two fit together: let your anticheat's own flag or ban event ask for a PC check, and let staff decide after they
read the report. The bridge is described in the [Kit README](../README.md#bridge-for-other-server-resources).

## Ask for a check when your anticheat flags a player

Put this in a server script of your own resource. Replace `your_anticheat:flagged` with the event your anticheat
fires; most expose one for flags and one for bans.

```lua
AddEventHandler('your_anticheat:flagged', function(src, detection)
    local result = exports.nakara_rongroi:requestCheck(src, ('Flagged by anticheat: %s'):format(detection))
    if not result.ok then
        print(('[rongroi] no case for %s: %s'):format(src, result.code))
    end
end)
```

The player gets their pairing code on screen and pairs Rongroi Connect themselves. Nothing runs on their PC until they
agree there.

## Follow the case

```lua
AddEventHandler('nakara_rongroi:caseOpened', function(caseId, info)
    print(('[rongroi] case %s opened by %s for player %s'):format(caseId, info.openedBy, info.src))
end)

AddEventHandler('nakara_rongroi:caseSubmitted', function(caseId, summary)
    print(('[rongroi] case %s submitted: %d found, %d not found, %d unmeasured'):format(
        caseId, summary.found, summary.notFound, summary.unmeasured))
end)
```

`summary` holds counts only. Staff read the findings in `/rongroi`.

## Before you wire it up

- **Ask before you ban.** A banned player leaves the server and cannot pair. If your anticheat bans on its own, call
  `requestCheck` on the flag that comes before the ban, or hold the ban until staff have read the report.
- **Counts are not a verdict.** `found` means something was present on the PC, not that the player cheated. Do not
  ban, kick or score from `summary`; send it to staff.
- **Write a reason staff understand.** Up to 200 characters, plain text. Staff see it with the case; the player
  does not.
- **Expect refusals.** `case-open` means the player already has a case: let it finish. `rate-limited` means more
  than 5 calls from your resource in 10 seconds. `not-configured` means the Policy screen has no public origin or
  server name yet.
- **Policy override.** Pass a third argument only to ask for a different scan profile or collectors than the saved
  policy. The server name always comes from your settings.

Config = Config or {}

-- Limits are owner-editable defaults (docs/specs/aeterna_guard.md § Limits). An invalid value logs one error and
-- that check stays in observe mode with its default.

-- guard.event: used when the caller passes no opts.rate.
Config.event = {
    defaultRate = { max = 10, windowMs = 10000 },
}

Config.explosion = {
    -- Explosions one player's client may report in the window.
    perPlayer = { max = 5, windowMs = 10000 },
    -- Explosion type ids always rejected (enforce) or recorded (observe). Empty by default.
    blockTypes = {},
    -- Drop on a rejected explosion when aeterna_guard_drop is on.
    drop = false,
}

Config.entity = {
    -- Entities one player's client may create in the window.
    perPlayer = { max = 30, windowMs = 10000 },
    -- Drop on a rejected entity when aeterna_guard_drop is on.
    drop = false,
}

Config.money = {
    -- Largest single add per account.
    perCall = { cash = 50000, bank = 250000 },
    -- Sum of adds per player per account in the window.
    perWindow = { windowSec = 600, cash = 200000, bank = 1000000 },
    -- Drop on a refused move when aeterna_guard_drop is on.
    drop = false,
}

Config.command = {
    -- Per player per command.
    defaultRate = { max = 5, windowMs = 10000 },
}

Config.watchdog = {
    -- Resource names to watch (§ Integrity watchdog).
    resources = {},
    -- Seconds between checks (15-600).
    intervalSec = 60,
}

return Config

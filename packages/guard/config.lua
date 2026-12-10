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
    models = {},     -- O4: model name or hash -> { max, windowMs } or false; empty = O4 records nothing
    unlisted = 'count', -- O4: 'count' (only the per-player limit applies) or 'record' (see O4)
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

Config.bypass = {
    -- Framework group -> checks it bypasses, e.g. { admin = { '*' }, mod = { 'event', 'command' } }. Empty by default.
    groups = {},
}

Config.exempt = {
    maxMs = 3600000,          -- longest exemption, 1 s .. 24 h
    resources = {},           -- resources (besides aeterna_guard) allowed to call the exempt export; empty = none
}

Config.drop = {
    -- Contact text shown on disconnect (Discord invite, "open a ticket in #support", ...); empty = no contact line.
    contact = '',
}

-- Validate 0.2 config additions at start when AeternaCore is loaded; invalid values log one error and reset.
local function validateConfig()
    if type(AeternaCore) ~= 'table' or type(AeternaCore.log) ~= 'table'
        or type(AeternaCore.log.error) ~= 'function' then
        return
    end
    local function invalid(key)
        AeternaCore.log.error('invalid ' .. key .. '; using default')
    end

    if type(Config.bypass.groups) ~= 'table' then
        invalid('Config.bypass.groups')
        Config.bypass.groups = {}
    else
        for group, checks in pairs(Config.bypass.groups) do
            if type(group) ~= 'string' or group == '' or type(checks) ~= 'table' then
                invalid('Config.bypass.groups')
                Config.bypass.groups = {}
                break
            end
        end
    end

    local maxMs = Config.exempt.maxMs
    if type(maxMs) ~= 'number' or math.floor(maxMs) ~= maxMs or maxMs < 1000 or maxMs > 86400000 then
        invalid('Config.exempt.maxMs')
        Config.exempt.maxMs = 3600000
    end
    if type(Config.exempt.resources) ~= 'table' then
        invalid('Config.exempt.resources')
        Config.exempt.resources = {}
    else
        for i = 1, #Config.exempt.resources do
            if type(Config.exempt.resources[i]) ~= 'string' or Config.exempt.resources[i] == '' then
                invalid('Config.exempt.resources')
                Config.exempt.resources = {}
                break
            end
        end
    end

    if type(Config.entity.models) ~= 'table' then
        invalid('Config.entity.models')
        Config.entity.models = {}
    else
        for k, v in pairs(Config.entity.models) do
            local validKey = (type(k) == 'string' and k ~= '') or type(k) == 'number'
            local validVal = v == false or (type(v) == 'table'
                and type(v.max) == 'number' and v.max >= 1 and math.floor(v.max) == v.max
                and type(v.windowMs) == 'number' and v.windowMs > 0)
            if not validKey or not validVal then
                invalid('Config.entity.models')
                Config.entity.models = {}
                break
            end
        end
    end

    if Config.entity.unlisted ~= 'count' and Config.entity.unlisted ~= 'record' then
        invalid('Config.entity.unlisted')
        Config.entity.unlisted = 'count'
    end
end

validateConfig()

return Config

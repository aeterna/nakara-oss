-- aeterna_pulse server main: record anonymised session, first-hour, Gate and Guard events, expose the
-- queue state, and answer the console's status and hash commands
-- (docs/specs/aeterna_pulse.md § Events recorded, § Sources, § Exports (server), § Commands).
--
-- server/*.lua load alphabetically, so PulseIdentity and PulseSender are nil while this file runs.
-- They are only touched inside the functions and handlers below, never at file top level.

local sessions = PulseLogic.newSessions()
local guardCounts = {}

local function core()
    return type(AeternaCore) == 'table' and AeternaCore or nil
end

local function log(level, msg, fields)
    local c = core()
    local module = c and c.log or nil
    if type(module) == 'table' and type(module[level]) == 'function' then
        module[level](msg, fields)
    end
end

local function translate(key, vars)
    local c = core()
    if c and type(c.t) == 'function' then
        local ok, text = pcall(c.t, key, vars)
        if ok then return text end
    end
    local locales = type(Locales) == 'table' and Locales.en or nil
    local text = (locales and locales[key]) or key
    if type(vars) == 'table' then
        text = text:gsub('{([%w_]+)}', function(k)
            local value = vars[k]
            return value ~= nil and tostring(value) or ('{' .. k .. '}')
        end)
    end
    return text
end

local function now()
    local c = core()
    if c and type(c.time) == 'table' and type(c.time.now) == 'function' then
        local ok, value = pcall(c.time.now)
        if ok and type(value) == 'number' then return math.floor(value) end
    end
    return os.time()
end

-- The owner's switch is the convar; Config.enabled is honoured too when a config sets it.
local function enabled()
    local config = type(Config) == 'table' and Config or nil
    if config and config.enabled ~= nil then
        return config.enabled == true
    end
    return GetConvar('aeterna_pulse_enabled', 'false') == 'true'
end

local function flag(name)
    local config = type(Config) == 'table' and Config or {}
    return config[name] ~= false
end

local function fwName()
    local c = core()
    if c and type(c.fw) == 'table' and type(c.fw.name) == 'function' then
        local ok, value = pcall(c.fw.name)
        if ok and type(value) == 'string' and value ~= '' then return value end
    end
    return 'standalone'
end

local function identity()
    return type(PulseIdentity) == 'table' and PulseIdentity or nil
end

local function sender()
    return type(PulseSender) == 'table' and PulseSender or nil
end

-- The hash of a connected player's license, or nil for a player with no license identifier.
local function hashFor(src)
    local id = tonumber(src)
    if not id then return nil end
    local module = identity()
    if not module or type(module.player) ~= 'function' or type(module.hash) ~= 'function' then
        return nil
    end
    local ok, license = pcall(module.player, id)
    if not ok or type(license) ~= 'string' or license == '' then
        log('debug', 'aeterna_pulse: player has no license identifier', { src = id })
        return nil
    end
    local hashed, player = pcall(module.hash, license)
    if not hashed or type(player) ~= 'string' or #player ~= 64 then
        return nil
    end
    return player
end

local function record(event)
    if type(PulseLogic) ~= 'table' or type(PulseLogic.validate) ~= 'function' then
        return false
    end
    local encode = type(json) == 'table' and type(json.encode) == 'function' and json.encode or nil
    local ok, field = PulseLogic.validate(event, encode)
    if not ok then
        log('warn', 'aeterna_pulse: event refused before the queue', { field = field })
        return false
    end
    local out = sender()
    if not out or type(out.push) ~= 'function' then
        return false
    end
    out.push(event)
    return true
end

-- One aggregate event per check that recorded at least one violation in the window. The records
-- themselves, and the source, never leave this function.
local function flushGuardCounts()
    local counts = guardCounts
    guardCounts = {}
    local checks = {}
    for check in pairs(counts) do
        checks[#checks + 1] = check
    end
    if #checks == 0 then return end
    table.sort(checks)
    local at = now()
    for i = 1, #checks do
        local check = checks[i]
        record(PulseLogic.guard_count(at, { check = check, n = counts[check] }))
    end
end

AddEventHandler('aeterna_core:fw:playerLoaded', function(src)
    if not enabled() then return end
    local id = tonumber(src)
    if not id then return end
    local player = hashFor(id)
    if not player then return end
    local at = now()
    sessions.join(id, at)
    record(PulseLogic.join(player, at, { fw = fwName() }))
end)

AddEventHandler('aeterna_core:fw:playerUnloaded', function(src)
    if not enabled() then return end
    local id = tonumber(src)
    if not id then return end
    local at = now()
    local session = sessions.leave(id, at)
    if not session then return end
    local player = hashFor(id)
    if not player then return end
    local minimum = tonumber(type(Config) == 'table' and Config.minSessionSeconds) or 30
    record(PulseLogic.leave(player, at, {
        seconds = session.seconds,
        minSessionSeconds = math.floor(minimum),
    }))
end)

AddEventHandler('aeterna_firsthour:stepDone', function(payload)
    if not enabled() or not flag('firsthour') then return end
    if type(payload) ~= 'table' then return end
    if type(payload.step) ~= 'string' or type(payload.index) ~= 'number' or type(payload.total) ~= 'number' then
        return
    end
    local player = hashFor(payload.src)
    if not player then return end
    record(PulseLogic.firsthour_step(player, now(), {
        step = payload.step,
        index = math.floor(payload.index),
        total = math.floor(payload.total),
    }))
end)

AddEventHandler('aeterna_firsthour:finished', function(payload)
    if not enabled() or not flag('firsthour') then return end
    if type(payload) ~= 'table' or type(payload.seconds) ~= 'number' then return end
    local player = hashFor(payload.src)
    if not player then return end
    record(PulseLogic.firsthour_done(player, now(), { seconds = math.floor(payload.seconds) }))
end)

AddEventHandler('aeterna_gate:approved', function(payload)
    if not enabled() or not flag('gate') then return end
    if type(payload) ~= 'table' or type(payload.identifier) ~= 'string' or payload.identifier == '' then
        return
    end
    local module = identity()
    if not module or type(module.hash) ~= 'function' then return end
    local ok, player = pcall(module.hash, payload.identifier)
    if not ok or type(player) ~= 'string' or #player ~= 64 then return end
    record(PulseLogic.gate_approved(player, now()))
end)

AddEventHandler('aeterna_guard:violation', function(payload)
    if not enabled() or not flag('guardCounts') then return end
    if type(payload) ~= 'table' then return end
    local check = payload.check
    if type(check) ~= 'string' or check == '' or #check > 32 then return end
    guardCounts[check] = (guardCounts[check] or 0) + 1
end)

CreateThread(function()
    while true do
        local seconds = tonumber(type(Config) == 'table' and Config.flushSeconds) or 60
        if seconds < 1 then seconds = 1 end
        Wait(seconds * 1000)
        if enabled() and flag('guardCounts') then
            flushGuardCounts()
        else
            guardCounts = {}
        end
    end
end)

exports('queued', function()
    local out = sender()
    return out and type(out.queued) == 'function' and out.queued() or 0
end)

exports('lastSend', function()
    local out = sender()
    return out and type(out.lastSend) == 'function' and out.lastSend() or nil
end)

local function can(src, action)
    local c = core()
    if c and type(c.can) == 'function' then
        local ok, allowed = pcall(c.can, src, action)
        return ok and (allowed == true or allowed == 1)
    end
    return tonumber(src) == 0
end

RegisterCommand('aeterna_pulse_status', function(src)
    if not can(src, 'aeterna.pulse.admin') then return end
    if not enabled() then
        print(translate('pulse.status.off'))
        return
    end
    local out = sender()
    local queued = 0
    if out and type(out.queued) == 'function' then
        queued = out.queued() or 0
    end
    local last = out and type(out.lastSend) == 'function' and out.lastSend() or nil
    local at, result = '-', '-'
    if type(last) == 'table' then
        at = tostring(last.at or '-')
        result = (last.ok == true and 'ok' or 'fail') .. '/' .. tostring(last.code or '-')
    end
    print(translate('pulse.status.line', {
        state = 'enabled',
        queued = queued,
        last = at,
        result = result,
    }))
end, false)

RegisterCommand('aeterna_pulse_hash', function(src, args)
    if tonumber(src) ~= 0 then return end
    local arg = type(args) == 'table' and args[1] or nil
    local player = nil
    if type(arg) == 'string' and arg ~= '' then
        local module = identity()
        if module and type(module.forLookup) == 'function' then
            local ok, value = pcall(module.forLookup, arg)
            if ok and type(value) == 'string' and #value == 64 and value:match('^[0-9a-f]+$') then
                player = value
            end
        end
    end
    if not player then
        print(translate('pulse.admin.usage'))
        return
    end
    print(player)
end, false)

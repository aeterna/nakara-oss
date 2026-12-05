-- @aeterna_guard/lib/server.lua -- the Nakara Guard library (global AeternaGuard).
-- Loaded into the caller's resource with: server_script '@aeterna_guard/lib/server.lua'.
-- This slice covers docs/specs/aeterna_guard.md § Modes, § guard.event and § guard.audit / guard.drop.
-- The public near/sameBucket/channel/money/command helpers are added by later lanes.

AeternaGuard = AeternaGuard or {}

local RESOURCE = tostring(GetCurrentResourceName() or '')
local MODE_CHECKS = { 'event', 'explosion', 'entity', 'money', 'command' }
local DEFAULT_EVENT_RATE = { max = 10, windowMs = 10000 }

local defaultMode = 'observe'
local modes = {}
local dropEnabled = false
local warned = {}

local function cleanText(value, maxLen)
    if type(value) ~= 'string' then
        return ''
    end
    return AeternaCore.text.clean(value, maxLen)
end

local function warnOnce(convar, raw, message)
    if warned[convar] == raw then
        return
    end
    warned[convar] = raw
    AeternaCore.log.warn(message, { convar = convar })
end

local function readGlobalMode()
    local raw = tostring(GetConvar('aeterna_guard_mode', 'observe'))
    if raw == 'observe' or raw == 'enforce' then
        return raw
    end
    warnOnce('aeterna_guard_mode', raw, 'invalid aeterna_guard_mode; using observe')
    return 'observe'
end

local function readCheckMode(name, fallback)
    local convar = 'aeterna_guard_mode_' .. name
    local raw = tostring(GetConvar(convar, fallback))
    if raw == 'observe' or raw == 'enforce' then
        return raw
    end
    warnOnce(convar, raw, 'invalid ' .. convar .. '; using ' .. fallback)
    return fallback
end

local function readDropEnabled()
    local raw = tostring(GetConvar('aeterna_guard_drop', 'false'))
    if raw == 'true' then
        return true
    end
    if raw == 'false' then
        return false
    end
    warnOnce('aeterna_guard_drop', raw, 'invalid aeterna_guard_drop; using false')
    return false
end

function AeternaGuard.reloadModes()
    defaultMode = readGlobalMode()
    for i = 1, #MODE_CHECKS do
        local name = MODE_CHECKS[i]
        modes[name] = readCheckMode(name, defaultMode)
    end
    dropEnabled = readDropEnabled()
    return nil
end

function AeternaGuard.mode(check)
    if type(check) == 'string' and modes[check] ~= nil then
        return modes[check]
    end
    return defaultMode
end

AeternaGuard.reloadModes()

--------------------------------------------------------------------------------
-- Audit records
--------------------------------------------------------------------------------

local function licenseOf(src)
    local byType = GetPlayerIdentifierByType
    if type(byType) == 'function' then
        local ok, identifier = pcall(byType, src, 'license')
        if ok and type(identifier) == 'string' and identifier ~= '' then
            return cleanText(identifier, 64)
        end
    end
    local all = GetPlayerIdentifiers
    if type(all) == 'function' then
        local ok, identifiers = pcall(all, src)
        if ok and type(identifiers) == 'table' then
            for i = 1, #identifiers do
                local identifier = identifiers[i]
                if type(identifier) == 'string' and identifier:sub(1, 8) == 'license:' then
                    return cleanText(identifier, 64)
                end
            end
        end
    end
    return nil
end

-- The guard resource assigns the ring-buffer id when it writes the record (§ Audit); the library sends
-- everything else the record format needs.
local function writeRecord(check, src, action, detail, subject, mode)
    local numeric = tonumber(src) or 0
    local record = {
        at = AeternaCore.time.now(),
        check = cleanText(check, 32),
        mode = mode,
        action = action,
        src = math.floor(numeric),
        name = cleanText(GetPlayerName(numeric) or '', 32),
        resource = cleanText(RESOURCE, 64),
        subject = cleanText(subject, 96),
        detail = cleanText(detail, 200),
    }
    if numeric > 0 then
        local license = licenseOf(numeric)
        if license then
            record.license = license
        end
    end
    TriggerEvent('aeterna_guard:record', record)
    return record
end

local function dropMessage(detail)
    local prefix = AeternaCore.t('guard.drop.prefix')
    if type(prefix) ~= 'string' or prefix == '' or prefix == 'guard.drop.prefix' then
        prefix = 'Guard'
    end
    local reason = cleanText(detail, 120)
    if reason == '' then
        return prefix
    end
    if prefix:sub(-1) ~= ' ' then
        prefix = prefix .. ' '
    end
    return prefix .. reason
end

-- One place that drops a player inside this library: every drop writes its 'dropped' record first.
local function dropPlayer(check, src, detail, subject, mode)
    writeRecord(check, src, 'dropped', detail, subject, mode)
    DropPlayer(tonumber(src) or 0, dropMessage(detail))
end

function AeternaGuard.audit(check, src, detail, opts)
    if type(check) ~= 'string' or #check < 1 or #check > 32 or not check:match('^[%w_%-]+$') then
        return nil
    end
    local action = 'recorded'
    local subject = check
    if type(opts) == 'table' then
        if opts.action == 'recorded' or opts.action == 'blocked' then
            action = opts.action
        end
        if type(opts.subject) == 'string' and opts.subject ~= '' then
            subject = opts.subject
        end
    end
    local checkMode = modes[check] or defaultMode
    writeRecord(check, tonumber(src) or 0, action, detail, subject, checkMode)
    return nil
end

function AeternaGuard.drop(src, reason, check, subject, mode)
    local numeric = tonumber(src)
    if not numeric or numeric <= 0 or GetPlayerName(numeric) == nil then
        return false
    end
    local recordCheck = type(check) == 'string' and check ~= '' and check or 'drop'
    local recordSubject = type(subject) == 'string' and subject or 'drop'
    local recordMode = (mode == 'observe' or mode == 'enforce') and mode or defaultMode
    dropPlayer(recordCheck, numeric, reason, recordSubject, recordMode)
    return true
end

--------------------------------------------------------------------------------
-- guard.event
--------------------------------------------------------------------------------

-- FiveM coords are a vector3 on a real server (type 'vector3', not 'table'), so read the fields behind
-- pcall from any indexable value; a table, a vector3 or anything else with numeric x/y/z works.
local function coordsOf(value)
    local ok, x, y, z = pcall(function()
        return tonumber(value.x), tonumber(value.y), tonumber(value.z)
    end)
    if not ok or not x or not y or not z then
        return nil
    end
    return { x = x, y = y, z = z }
end

local function distanceTo(src, coords)
    local ped = GetPlayerPed(src)
    if not ped or ped == 0 or not DoesEntityExist(ped) then
        return nil
    end
    local position = GetEntityCoords(ped)
    local ok, px, py, pz = pcall(function()
        return tonumber(position.x), tonumber(position.y), tonumber(position.z)
    end)
    if not ok or not px or not py or not pz then
        return nil
    end
    local dx = px - coords.x
    local dy = py - coords.y
    local dz = pz - coords.z
    return math.sqrt(dx * dx + dy * dy + dz * dz)
end

local function validateOpts(opts)
    if opts == nil then
        opts = {}
    end
    if type(opts) ~= 'table' then
        return nil, 'opts'
    end

    local rate = DEFAULT_EVENT_RATE
    if opts.rate ~= nil then
        rate = opts.rate
    end
    if type(rate) ~= 'table'
        or type(rate.max) ~= 'number' or rate.max < 1 or math.floor(rate.max) ~= rate.max
        or type(rate.windowMs) ~= 'number' or rate.windowMs <= 0 then
        return nil, 'opts'
    end

    if opts.ace ~= nil
        and (type(opts.ace) ~= 'string' or opts.ace:sub(1, 8) ~= 'aeterna.' or #opts.ace <= 8) then
        return nil, 'opts'
    end
    if opts.drop ~= nil and type(opts.drop) ~= 'boolean' then
        return nil, 'opts'
    end
    if opts.bucket ~= nil and type(opts.bucket) ~= 'boolean' then
        return nil, 'opts'
    end

    local near
    if opts.near ~= nil then
        if type(opts.near) ~= 'table' then
            return nil, 'opts'
        end
        local coords = coordsOf(opts.near.coords)
        local maxDist = opts.near.maxDist
        if not coords or type(maxDist) ~= 'number' or maxDist < 0 then
            return nil, 'opts'
        end
        near = { coords = coords, maxDist = maxDist }
    end

    return {
        rate = rate,
        ace = opts.ace,
        near = near,
        bucket = opts.bucket == true,
        drop = opts.drop == true,
    }
end

local function rounded(distance)
    return tostring(math.floor(distance + 0.5))
end

function AeternaGuard.event(name, schema, opts, handler)
    if type(name) ~= 'string' or name == '' then
        return false, 'name'
    end
    if schema ~= false and type(schema) ~= 'table' then
        return false, 'schema'
    end
    if type(handler) ~= 'function' then
        return false, 'opts'
    end
    local config, err = validateOpts(opts)
    if not config then
        return false, err
    end

    local function guarded(...)
        -- Capture the event source before any handler work; source is a FiveM global, not a parameter.
        local src = source
        local numeric = tonumber(src) or 0
        local mode = modes.event

        -- Checks 1-3 are enforced in both modes.
        if numeric <= 0 or GetPlayerName(numeric) == nil then
            writeRecord('event', numeric, 'blocked', 'bad source', name, mode)
            return
        end

        local payload = ...
        local clean = {}
        if schema ~= false then
            local ok, validationErr, validated = AeternaCore.validate(payload, schema)
            if not ok then
                writeRecord('event', numeric, 'blocked', validationErr, name, mode)
                return
            end
            clean = validated
        end

        if config.ace and not AeternaCore.can(numeric, config.ace) then
            writeRecord('event', numeric, 'blocked', 'ace ' .. config.ace, name, mode)
            return
        end

        -- Checks 4-5 follow observe / enforce. In observe they record and the handler still runs; the
        -- first failed check stops the rest of the checks.
        local failed = false
        local function reject(detail)
            if mode == 'enforce' then
                if config.drop and dropEnabled then
                    AeternaGuard.drop(numeric, detail, 'event', name, mode)
                else
                    writeRecord('event', numeric, 'blocked', detail, name, mode)
                end
                return true
            end
            writeRecord('event', numeric, 'recorded', detail, name, mode)
            return false
        end

        if not AeternaCore.rateLimit(numeric, 'guard:' .. name, config.rate.max, config.rate.windowMs) then
            local detail = 'rate ' .. tostring(config.rate.max) .. '/' .. tostring(config.rate.windowMs)
            if reject(detail) then
                return
            end
            failed = true
        end

        if not failed and config.near then
            local distance = distanceTo(numeric, config.near.coords)
            if distance == nil or distance > config.near.maxDist then
                local detail = distance and ('far ' .. rounded(distance)) or 'far'
                if reject(detail) then
                    return
                end
                failed = true
            end
        end

        if not failed and config.bucket then
            -- With no target entity in opts, the target is the main world (bucket 0) the coords live in.
            local bucket = tonumber(GetPlayerRoutingBucket(numeric)) or 0
            if bucket ~= 0 then
                if reject('bucket') then
                    return
                end
            end
        end

        handler(numeric, clean)
    end

    RegisterNetEvent(name, guarded)
    return true
end

return AeternaGuard

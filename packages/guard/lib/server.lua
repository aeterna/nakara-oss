-- @aeterna_guard/lib/server.lua -- the Nakara Guard library (global AeternaGuard).
-- Loaded into the caller's resource with: server_script '@aeterna_guard/lib/server.lua'.
-- This slice covers docs/specs/aeterna_guard.md § Modes, the position and bucket helpers, guard.channel,
-- command tiers, and § guard.event / guard.audit / guard.drop. guard.money is added by a later lane.

AeternaGuard = AeternaGuard or {}

local unpack = table.unpack or unpack -- luacheck: ignore 143

local RESOURCE = tostring(GetCurrentResourceName() or '')
local MODE_CHECKS = { 'event', 'explosion', 'entity', 'entity_model', 'money', 'command' }
-- Literal convar names: the safety scanner cannot check a convar name built at runtime.
local MODE_CONVARS = {
    event = 'aeterna_guard_mode_event',
    explosion = 'aeterna_guard_mode_explosion',
    entity = 'aeterna_guard_mode_entity',
    entity_model = 'aeterna_guard_mode_entity_model',
    money = 'aeterna_guard_mode_money',
    command = 'aeterna_guard_mode_command',
}
local BYPASS_CHECKS = {
    event = true,
    explosion = true,
    entity = true,
    entity_model = true,
    money = true,
    command = true,
}
local DEFAULT_EVENT_RATE = { max = 10, windowMs = 10000 }
local DEFAULT_COMMAND_RATE = { max = 5, windowMs = 10000 }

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
    local convar = MODE_CONVARS[name]
    if convar == nil then
        return fallback
    end

    -- Each GetConvar call carries its literal name so the safety scanner can check it.
    local raw
    if name == 'event' then
        raw = tostring(GetConvar('aeterna_guard_mode_event', fallback))
    elseif name == 'explosion' then
        raw = tostring(GetConvar('aeterna_guard_mode_explosion', fallback))
    elseif name == 'entity' then
        raw = tostring(GetConvar('aeterna_guard_mode_entity', fallback))
    elseif name == 'entity_model' then
        raw = tostring(GetConvar('aeterna_guard_mode_entity_model', fallback))
    elseif name == 'money' then
        raw = tostring(GetConvar('aeterna_guard_mode_money', fallback))
    elseif name == 'command' then
        raw = tostring(GetConvar('aeterna_guard_mode_command', fallback))
    else
        return fallback
    end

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

function AeternaGuard.bypassed(src, check)
    if not BYPASS_CHECKS[check] then
        return false
    end
    local numeric = tonumber(src)
    if not numeric or numeric <= 0 then
        return false
    end
    numeric = math.floor(numeric)

    if type(AeternaCore) == 'table' and type(AeternaCore.can) == 'function'
        and AeternaCore.can(numeric, 'aeterna.guard.bypass.' .. check) then
        return true, 'ace'
    end

    if exports ~= nil then
        local ok, groupAllowed = pcall(function()
            return exports.aeterna_guard:groupBypass(numeric, check)
        end)
        if ok and groupAllowed == true then
            return true, 'group'
        end

        local exemptOk, exempt = pcall(function()
            return exports.aeterna_guard:isExempt(numeric, check)
        end)
        if exemptOk and exempt == true then
            return true, 'exempt'
        end
    end

    return false
end

function AeternaGuard.exempt(src, check, ms, reason)
    if not BYPASS_CHECKS[check] then
        return false, 'check'
    end
    if exports == nil then
        return false, 'unavailable'
    end
    local ok, res, extra = pcall(function()
        return exports.aeterna_guard:exempt(src, check, ms, reason)
    end)
    if not ok then
        return false, 'unavailable'
    end
    return res, extra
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

local function finiteNumber(value)
    if type(value) ~= 'number' or value ~= value or value == math.huge or value == -math.huge then
        return nil
    end
    return value
end

local REPEAT_WINDOW_SEC = 10
local REPEAT_FLUSH_MS = 1000
local REPEAT_MAX_KEYS = 512

local repeats = {}
local repeatCount = 0
local lastPruneAt = nil

local function copyTable(tbl)
    local copy = {}
    for k, v in pairs(tbl) do
        copy[k] = v
    end
    return copy
end

local function repeatKey(check, src, subject, detail, action, mode)
    return tostring(check or '')
        .. '\0' .. tostring(src or '')
        .. '\0' .. cleanText(subject, 96)
        .. '\0' .. cleanText(detail, 200)
        .. '\0' .. tostring(action or '')
        .. '\0' .. tostring(mode or '')
end

local function dropRepeat(entry)
    if entry.key ~= nil and repeats[entry.key] == entry then
        repeats[entry.key] = nil
        repeatCount = repeatCount - 1
    end
end

local function flushRepeat(entry)
    local pending = entry.pending
    if pending > 0 and exports ~= nil then
        local ok, bumped = pcall(function()
            return exports.aeterna_guard:bump(entry.id, pending)
        end)
        if not ok or bumped ~= true then
            local currentNow = AeternaCore.time.now()
            local fresh = copyTable(entry.record)
            fresh.at = currentNow
            local appendOk, newId = pcall(function()
                return exports.aeterna_guard:append(fresh)
            end)
            if appendOk and type(newId) == 'string' and newId ~= '' then
                entry.id = newId
                entry.at = currentNow
                if pending > 1 then
                    local bumpOk, bumped2 = pcall(function()
                        return exports.aeterna_guard:bump(newId, pending - 1)
                    end)
                    if not bumpOk or bumped2 ~= true then
                        dropRepeat(entry)
                    end
                end
            else
                dropRepeat(entry)
            end
        end
    end
    entry.pending = 0
    entry.timer = false
end

local function pruneRepeats(currentNow)
    local expired = {}
    for key, entry in pairs(repeats) do
        if (currentNow - entry.at) > REPEAT_WINDOW_SEC and entry.pending == 0 and not entry.timer then
            expired[#expired + 1] = key
        end
    end
    for i = 1, #expired do
        repeats[expired[i]] = nil
    end
    repeatCount = repeatCount - #expired
end

local function cacheRepeat(key, id, record)
    local at = record.at
    if repeats[key] ~= nil then
        repeats[key] = {
            key = key,
            id = id,
            at = at,
            record = copyTable(record),
            pending = 0,
            timer = false,
        }
        return
    end
    if repeatCount >= REPEAT_MAX_KEYS then
        if lastPruneAt == nil or at ~= lastPruneAt then
            lastPruneAt = at
            pruneRepeats(at)
        end
    end
    if repeatCount >= REPEAT_MAX_KEYS then
        return
    end
    repeats[key] = {
        key = key,
        id = id,
        at = at,
        record = copyTable(record),
        pending = 0,
        timer = false,
    }
    repeatCount = repeatCount + 1
end

-- The guard resource assigns the ring-buffer id when it writes the record (§ Audit); the library sends
-- everything else the record format needs.
local function writeRecord(check, src, action, detail, subject, mode, opts)
    local key
    if action ~= 'dropped' then
        key = repeatKey(check, src, subject, detail, action, mode)
        local entry = repeats[key]
        if entry and type(entry.id) == 'string' then
            local delta = AeternaCore.time.now() - entry.at
            if delta >= 0 and delta <= REPEAT_WINDOW_SEC then
                entry.pending = entry.pending + 1
                if not entry.timer then
                    if type(SetTimeout) == 'function' then
                        entry.timer = true
                        SetTimeout(REPEAT_FLUSH_MS, function()
                            flushRepeat(entry)
                        end)
                    else
                        flushRepeat(entry)
                    end
                end
                return entry.id
            end
        end
    end
    local numeric = tonumber(src) or 0
    -- GetPlayerName throws for an id that is not a connected player (measured on b177/b180: console 0,
    -- the self-test fake source and a fake sender all raise). Only that lookup is guarded; a record must
    -- still be written, with an empty name.
    local name = ''
    if numeric > 0 then
        local ok, playerName = pcall(GetPlayerName, numeric)
        if ok and type(playerName) == 'string' then
            name = playerName
        end
    end
    local record = {
        at = AeternaCore.time.now(),
        check = cleanText(check, 32),
        mode = mode,
        action = action,
        src = math.floor(numeric),
        name = cleanText(name, 32),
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
    if type(opts) == 'table' and type(opts.measure) == 'table' then
        record.value = finiteNumber(opts.measure.value)
        record.limit = finiteNumber(opts.measure.limit)
        record.windowMs = finiteNumber(opts.measure.windowMs)
    end
    if exports ~= nil then
        local ok, id = pcall(function()
            return exports.aeterna_guard:append(record)
        end)
        if ok and type(id) == 'string' and id ~= '' then
            if key ~= nil then
                cacheRepeat(key, id, record)
            end
            return id
        end
    end
    TriggerEvent('aeterna_guard:record', record)
    return nil
end

local DROP_FALLBACK = 'You were disconnected by the server\'s protection.'

-- One place that drops a player inside this library: every drop writes its 'dropped' record first.
local function dropPlayer(check, src, detail, subject, mode, measure)
    local opts = type(measure) == 'table' and { measure = measure } or nil
    local id = writeRecord(check, src, 'dropped', detail, subject, mode, opts)
    local text
    if exports ~= nil then
        local ok, result = pcall(function()
            return exports.aeterna_guard:dropText(id)
        end)
        if ok and type(result) == 'string' and result ~= '' then
            text = result
        end
    end
    DropPlayer(tonumber(src) or 0, text or DROP_FALLBACK)
end

function AeternaGuard.audit(check, src, detail, opts)
    if type(check) ~= 'string' or #check < 1 or #check > 32 or not check:match('^[%w_%-]+$') then
        return nil
    end
    local action = 'recorded'
    local subject = check
    if type(opts) == 'table' then
        if opts.action == 'recorded' or opts.action == 'blocked' or opts.action == 'bypassed' then
            action = opts.action
        end
        if type(opts.subject) == 'string' and opts.subject ~= '' then
            subject = opts.subject
        end
    end
    local checkMode = modes[check] or defaultMode
    return writeRecord(check, tonumber(src) or 0, action, detail, subject, checkMode, opts)
end

function AeternaGuard.drop(src, reason, check, subject, mode, measure)
    local numeric = tonumber(src)
    if not numeric or numeric <= 0 or GetPlayerName(numeric) == nil then
        return false
    end
    local recordCheck = type(check) == 'string' and check ~= '' and check or 'drop'
    local recordSubject = type(subject) == 'string' and subject or 'drop'
    local recordMode = (mode == 'observe' or mode == 'enforce') and mode or defaultMode
    dropPlayer(recordCheck, numeric, reason, recordSubject, recordMode, measure)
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

local function buildGuarded(name, schema, config, handler, ctx)
    return function(...)
        -- Capture the event source before any handler work; ctx.source reads the FiveM global by default.
        local src = ctx.source()
        local numeric = tonumber(src) or 0
        local mode = ctx.mode()

        -- Checks 1-3 are enforced in both modes.
        if numeric <= 0 or not ctx.exists(numeric) then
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
        local function reject(detail, measure)
            local opts = measure and { measure = measure } or nil
            local isBypassed, via = AeternaGuard.bypassed(numeric, 'event')
            if isBypassed then
                writeRecord('event', numeric, 'bypassed', detail .. ' via ' .. via, name, mode, opts)
                return false
            end
            if mode == 'enforce' then
                if config.drop and dropEnabled then
                    AeternaGuard.drop(numeric, detail, 'event', name, mode, measure)
                else
                    writeRecord('event', numeric, 'blocked', detail, name, mode, opts)
                end
                return true
            end
            writeRecord('event', numeric, 'recorded', detail, name, mode, opts)
            return false
        end

        if not AeternaCore.rateLimit(numeric, 'guard:' .. name, config.rate.max, config.rate.windowMs) then
            local detail = 'rate ' .. tostring(config.rate.max) .. '/' .. tostring(config.rate.windowMs)
            local measure = {
                limit = config.rate.max,
                windowMs = config.rate.windowMs,
            }
            if reject(detail, measure) then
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
end

local function validateEvent(name, schema, opts, handler)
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
    return config
end

function AeternaGuard.event(name, schema, opts, handler)
    local config, err = validateEvent(name, schema, opts, handler)
    if not config then
        return false, err
    end

    local ctx = {
        source = function() return source end,
        exists = function(numeric) return GetPlayerName(numeric) ~= nil end,
        mode = function() return modes.event end,
    }
    RegisterNetEvent(name, buildGuarded(name, schema, config, handler, ctx))
    return true
end

-- Internal: only for aeterna_guard's own self-test. Builds the same wrapper as AeternaGuard.event from
-- an explicit source, player check and mode, so a test never has to replace a live server's natives or
-- modes. It never registers a net event.
function AeternaGuard._selftestEvent(name, schema, opts, handler, test)
    local config, err = validateEvent(name, schema, opts, handler)
    if not config then
        return false, err
    end

    test = test or {}
    local ctx = {
        source = function() return test.src end,
        exists = function(numeric) return numeric == test.src end,
        mode = function() return test.mode end,
    }
    return buildGuarded(name, schema, config, handler, ctx)
end

--------------------------------------------------------------------------------
-- Position and bucket helpers
--------------------------------------------------------------------------------

function AeternaGuard.near(src, coords, maxDist)
    local point = coordsOf(coords)
    if not point or type(maxDist) ~= 'number' then
        return false, nil
    end
    local distance = distanceTo(tonumber(src) or 0, point)
    if distance == nil then
        return false, nil
    end
    return distance <= maxDist, distance
end

function AeternaGuard.sameBucket(a, b)
    local numA = tonumber(a)
    if not numA then
        return false
    end
    local bucketA = tonumber(GetPlayerRoutingBucket(numA)) or 0

    local numB = tonumber(b)
    if numB and GetPlayerName(numB) ~= nil then
        return bucketA == (tonumber(GetPlayerRoutingBucket(numB)) or 0)
    end
    if not numB then
        return false
    end
    -- b is not a connected player, so it is an entity handle.
    return bucketA == (tonumber(GetEntityRoutingBucket(numB)) or 0)
end

--------------------------------------------------------------------------------
-- guard.channel
--------------------------------------------------------------------------------

AeternaGuard.channel = AeternaGuard.channel or {}

local MAX_TARGETS = 256
local MAX_RADIUS = 500
local channelWarned = {}

local function channelWarn(key, message)
    if channelWarned[key] then
        return
    end
    channelWarned[key] = true
    AeternaCore.log.warn(message)
end

local function targetList(targets)
    if type(targets) == 'table' then
        return targets
    end
    return { targets }
end

function AeternaGuard.channel.send(event, targets, ...)
    if type(event) ~= 'string' or event == '' then
        return 0
    end

    local list = targetList(targets)
    if #list > MAX_TARGETS then
        channelWarn('send:max', 'guard.channel.send refused more than 256 targets')
        return 0
    end

    for i = 1, #list do
        if tonumber(list[i]) == -1 then
            channelWarn('send:broadcast', 'guard.channel.send refused broadcast target -1')
            return 0
        end
    end

    local args = { n = select('#', ...), ... }
    local sent = {}
    local count = 0
    for i = 1, #list do
        local id = tonumber(list[i])
        if id and id > 0 and not sent[id] and GetPlayerName(id) ~= nil then
            sent[id] = true
            TriggerClientEvent(event, id, unpack(args, 1, args.n))
            count = count + 1
        end
    end
    return count
end

-- The trailing table with a bucket field is opts; every other value is payload.
local function nearArgs(...)
    local n = select('#', ...)
    local opts
    if n > 0 then
        local last = select(n, ...)
        if type(last) == 'table' and last.bucket ~= nil then
            opts = last
            n = n - 1
        end
    end
    local args = { n = n }
    for i = 1, n do
        local value = select(i, ...)
        args[i] = value
    end
    return args, opts
end

function AeternaGuard.channel.near(event, coords, radius, ...)
    if type(event) ~= 'string' or event == '' then
        return 0
    end
    local point = coordsOf(coords)
    local limit = tonumber(radius)
    if not point or not limit or limit < 0 or limit > MAX_RADIUS then
        channelWarn('near:args', 'guard.channel.near refused an invalid coords or radius')
        return 0
    end

    local args, opts = nearArgs(...)
    local wanted = type(opts) == 'table' and tonumber(opts.bucket) or nil
    local players = GetPlayers()
    local count = 0
    for i = 1, #players do
        local id = tonumber(players[i])
        if id then
            local bucket = tonumber(GetPlayerRoutingBucket(id)) or 0
            if bucket == 0 or (wanted ~= nil and bucket == wanted) then
                local distance = distanceTo(id, point)
                if distance ~= nil and distance <= limit then
                    TriggerClientEvent(event, id, unpack(args, 1, args.n))
                    count = count + 1
                end
            end
        end
    end
    return count
end

--------------------------------------------------------------------------------
-- Command tiers
--------------------------------------------------------------------------------

local function localeOr(key, fallback)
    local text = AeternaCore.t(key)
    if type(text) ~= 'string' or text == '' or text == key then
        return fallback
    end
    return text
end

local function tell(src, message)
    local numeric = tonumber(src) or 0
    if numeric <= 0 then
        print(message)
        return
    end
    TriggerClientEvent('chat:addMessage', numeric, { args = { message } })
end

local function commandRate(opts)
    local rate = DEFAULT_COMMAND_RATE
    if type(opts) == 'table' and opts.rate ~= nil then
        rate = opts.rate
    end
    if type(rate) ~= 'table'
        or type(rate.max) ~= 'number' or rate.max < 1 or math.floor(rate.max) ~= rate.max
        or type(rate.windowMs) ~= 'number' or rate.windowMs <= 0 then
        return nil
    end
    return rate
end

local function validateCommand(name, tier, handler, opts)
    if type(name) ~= 'string' or name == '' then
        return nil, 'name'
    end
    if tier ~= 'mod' and tier ~= 'admin' and tier ~= 'console' then
        return nil, 'tier'
    end
    if type(handler) ~= 'function' then
        return nil, 'handler'
    end
    if opts ~= nil and type(opts) ~= 'table' then
        return nil, 'opts'
    end
    local rate = commandRate(opts)
    if not rate then
        return nil, 'opts'
    end
    return { rate = rate, ace = 'aeterna.guard.' .. tier }
end

local function buildCommand(name, tier, handler, rate, ace)
    return function(src, args)
        local numeric = tonumber(src) or 0
        local mode = modes.command or defaultMode

        -- The tier is checked on every call and is enforced in both modes.
        local allowed = AeternaCore.can(numeric, ace)
        if tier == 'console' and numeric ~= 0 then
            allowed = false
        end
        if not allowed then
            writeRecord('command', numeric, 'blocked', 'ace ' .. ace, name, mode)
            tell(numeric, localeOr('guard.command.denied', 'You do not have permission to use this command.'))
            return
        end

        if not AeternaCore.rateLimit(numeric, 'guard:command:' .. name, rate.max, rate.windowMs) then
            local detail = 'rate ' .. tostring(rate.max) .. '/' .. tostring(rate.windowMs)
            local opts = {
                measure = {
                    limit = rate.max,
                    windowMs = rate.windowMs,
                },
            }
            local isBypassed, via = AeternaGuard.bypassed(numeric, 'command')
            if isBypassed then
                writeRecord('command', numeric, 'bypassed', detail .. ' via ' .. via, name, mode, opts)
            elseif mode == 'enforce' then
                writeRecord('command', numeric, 'blocked', detail, name, mode, opts)
                tell(numeric, localeOr('guard.command.slow', 'That command was used too often. Wait a moment and try again.'))
                return
            else
                writeRecord('command', numeric, 'recorded', detail, name, mode, opts)
            end
        end

        handler(numeric, args)
    end
end

function AeternaGuard.command(name, tier, handler, opts)
    local config, err = validateCommand(name, tier, handler, opts)
    if not config then
        return false, err
    end

    RegisterCommand(name, buildCommand(name, tier, handler, config.rate, config.ace), false)
    return true
end

-- Internal: only for aeterna_guard's own self-test. Validates like AeternaGuard.command and returns the
-- built callback without registering a command, so a test never has to replace a live server's natives.
function AeternaGuard._selftestCommand(name, tier, handler, opts)
    local config, err = validateCommand(name, tier, handler, opts)
    if not config then
        return false, err
    end
    return buildCommand(name, tier, handler, config.rate, config.ace)
end

return AeternaGuard

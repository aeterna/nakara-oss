-- aeterna_guard server world limits (docs/specs/aeterna_guard.md § Explosion and entity limits).
-- Counts explosions and client-created entities per player in a sliding window and records the checks
-- through the library's audit path. Observe records only; enforce also cancels the event.

GuardLimits = GuardLimits or {}
local M = GuardLimits

local explosionWindows = {}
local entityWindows = {}
local entityModelWindows = {}
local modelHashCache = {}
local lastModelsSource = nil
local compiledModels = {}

local function normalizeWindow(window)
    local max = type(window) == 'table' and tonumber(window.max) or nil
    local windowMs = type(window) == 'table' and tonumber(window.windowMs) or nil
    if not max or max < 1 then max = 1 end
    if not windowMs or windowMs <= 0 then windowMs = 10000 end
    return math.floor(max), windowMs
end

local function windowOf(section)
    local config = Config and Config[section]
    local window = type(config) == 'table' and config.perPlayer or nil
    return normalizeWindow(window)
end

local function prune(list, cutoff)
    local kept = 0
    for i = 1, #list do
        if list[i] > cutoff then
            kept = kept + 1
            list[kept] = list[i]
        end
    end
    for i = #list, kept + 1, -1 do
        list[i] = nil
    end
end

local function windowFor(store, key)
    local list = store[key]
    if not list then
        list = {}
        store[key] = list
    end
    return list
end

local function isBlockedType(typeId)
    local config = Config and Config.explosion
    local types = type(config) == 'table' and config.blockTypes or nil
    if type(types) ~= 'table' then
        return false
    end
    local numeric = tonumber(typeId)
    for i = 1, #types do
        local candidate = types[i]
        if candidate == typeId or (numeric ~= nil and tonumber(candidate) == numeric) then
            return true
        end
    end
    return false
end

local TWO_31 = 2147483648
local TWO_32 = 4294967296

local function toSigned32(h)
    if type(h) ~= 'number' then
        return h
    end
    if h >= TWO_31 then
        return h - TWO_32
    end
    return h
end

local function resolveModels()
    local config = Config and Config.entity
    local models = type(config) == 'table' and config.models or nil
    if type(models) ~= 'table' then
        lastModelsSource = nil
        compiledModels = {}
        return compiledModels
    end
    if models ~= lastModelsSource then
        local resolved = {}
        for key, value in pairs(models) do
            if type(key) == 'number' then
                resolved[toSigned32(key)] = value
            elseif type(key) == 'string' then
                local hash = modelHashCache[key]
                if hash == nil then
                    hash = type(GetHashKey) == 'function' and GetHashKey(key) or key
                    modelHashCache[key] = hash
                end
                resolved[toSigned32(hash)] = value
            end
        end
        compiledModels = resolved
        lastModelsSource = models
    end
    return compiledModels
end

local function unlistedMode()
    local config = Config and Config.entity
    if type(config) == 'table' and config.unlisted == 'record' then
        return 'record'
    end
    return 'count'
end

local function recordViolation(check, src, subject, detail, measure)
    local mode = AeternaGuard.mode(check)
    local opts = { subject = subject, measure = measure }
    if type(AeternaGuard.bypassed) == 'function' then
        local ok, via = AeternaGuard.bypassed(src, check)
        if ok then
            local fullDetail = type(via) == 'string' and via ~= '' and (detail .. ' via ' .. via) or detail
            opts.action = 'bypassed'
            AeternaGuard.audit(check, src, fullDetail, opts)
            return true, false
        end
    end
    opts.action = mode == 'enforce' and 'blocked' or 'recorded'
    AeternaGuard.audit(check, src, detail, opts)
    return true, mode == 'enforce'
end

local function checkEntityModel(ownerKey, src, model, now)
    local models = resolveModels()
    local modelKey = toSigned32(model)
    local rule = models[modelKey]
    if rule == false then
        return recordViolation('entity_model', src, tostring(modelKey), 'not allowed')
    end
    if type(rule) == 'table' then
        local max, windowMs = normalizeWindow(rule)
        local byModel = windowFor(entityModelWindows, ownerKey)
        local list = windowFor(byModel, modelKey)
        prune(list, now - windowMs)
        local count = #list + 1
        list[#list + 1] = now
        if count > max then
            local detail = 'count ' .. tostring(count) .. '/' .. tostring(max)
            return recordViolation('entity_model', src, tostring(modelKey), detail, {
                value = count,
                limit = max,
                windowMs = windowMs,
            })
        end
        return false, false
    end
    if unlistedMode() == 'record' then
        return recordViolation('entity_model', src, tostring(modelKey), 'unlisted')
    end
    return false, false
end

-- Feed one explosion from `sender`; returns what the caller must do: { recorded, cancel }.
-- Built so the self-test can use a fake sender without a real client.
function M.feedExplosion(sender, ev)
    local result = { recorded = false, cancel = false }
    if sender == nil then
        return result
    end

    local numeric = tonumber(sender)
    if numeric ~= nil and numeric <= 0 then
        -- Server-created explosions have no player sender and are never counted.
        return result
    end

    if type(ev) ~= 'table' then
        ev = {}
    end
    local typeId = ev.explosionType
    local max, windowMs = windowOf('explosion')
    local now = GetGameTimer()
    local list = windowFor(explosionWindows, tostring(sender))
    prune(list, now - windowMs)

    local count = #list + 1
    list[#list + 1] = now

    local blockedType = isBlockedType(typeId)
    if not blockedType and count <= max then
        return result
    end

    local detail, measure
    if blockedType then
        detail = 'type ' .. tostring(typeId) .. ' count ' .. tostring(count)
    else
        detail = 'count ' .. tostring(count) .. '/' .. tostring(max)
        measure = { value = count, limit = max, windowMs = windowMs }
    end
    result.recorded, result.cancel = recordViolation('explosion', numeric or 0, tostring(typeId), detail, measure)
    return result
end

-- Feed one entity creation for a known owner and model; returns { recorded, cancel }.
function M.feedEntity(owner, model)
    local result = { recorded = false, cancel = false }
    if owner == nil then
        return result
    end

    local numeric = tonumber(owner)
    if numeric ~= nil and numeric <= 0 then
        -- No player owner (server-created) is never counted.
        return result
    end

    local src = numeric or 0
    local ownerKey = tostring(owner)
    local max, windowMs = windowOf('entity')
    local now = GetGameTimer()
    local list = windowFor(entityWindows, ownerKey)
    prune(list, now - windowMs)

    local count = #list + 1
    list[#list + 1] = now
    if count > max then
        local detail = 'count ' .. tostring(count) .. '/' .. tostring(max)
        local recorded, cancel = recordViolation('entity', src, tostring(model), detail, {
            value = count,
            limit = max,
            windowMs = windowMs,
        })
        result.recorded = result.recorded or recorded
        result.cancel = result.cancel or cancel
    end

    local modelRecorded, modelCancel = checkEntityModel(ownerKey, src, model, now)
    result.recorded = result.recorded or modelRecorded
    result.cancel = result.cancel or modelCancel
    return result
end

AddEventHandler('explosionEvent', function(sender, ev)
    local result = M.feedExplosion(sender, ev)
    if result.cancel then
        CancelEvent()
    end
end)

AddEventHandler('entityCreating', function(entity)
    local owner = type(NetworkGetEntityOwner) == 'function' and NetworkGetEntityOwner(entity) or nil
    local model = type(GetEntityModel) == 'function' and GetEntityModel(entity) or 0
    local result = M.feedEntity(owner, model)
    if result.cancel then
        CancelEvent()
    end
end)

AddEventHandler('playerDropped', function()
    local src = source
    if src ~= nil then
        local key = tostring(src)
        explosionWindows[key] = nil
        entityWindows[key] = nil
        entityModelWindows[key] = nil
    end
end)

return M

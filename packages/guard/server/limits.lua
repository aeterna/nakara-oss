-- aeterna_guard server world limits (docs/specs/aeterna_guard.md § Explosion and entity limits).
-- Counts explosions and client-created entities per player in a sliding window and records the checks
-- through the library's audit path. Observe records only; enforce also cancels the event.

GuardLimits = GuardLimits or {}
local M = GuardLimits

local explosionWindows = {}
local entityWindows = {}

local function windowOf(section)
    local config = Config and Config[section]
    local window = type(config) == 'table' and config.perPlayer or nil
    local max = type(window) == 'table' and tonumber(window.max) or nil
    local windowMs = type(window) == 'table' and tonumber(window.windowMs) or nil
    if not max or max < 1 then max = 1 end
    if not windowMs or windowMs <= 0 then windowMs = 10000 end
    return math.floor(max), windowMs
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

local function audit(check, src, subject, detail, mode)
    AeternaGuard.audit(check, src, detail, {
        action = mode == 'enforce' and 'blocked' or 'recorded',
        subject = subject,
    })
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

    local mode = AeternaGuard.mode('explosion')
    local detail
    if blockedType then
        detail = 'type ' .. tostring(typeId) .. ' count ' .. tostring(count)
    else
        detail = 'count ' .. tostring(count) .. '/' .. tostring(max)
    end
    audit('explosion', numeric or 0, tostring(typeId), detail, mode)

    result.recorded = true
    result.cancel = mode == 'enforce'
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

    local max, windowMs = windowOf('entity')
    local now = GetGameTimer()
    local list = windowFor(entityWindows, tostring(owner))
    prune(list, now - windowMs)

    local count = #list + 1
    list[#list + 1] = now
    if count <= max then
        return result
    end

    local mode = AeternaGuard.mode('entity')
    local detail = 'count ' .. tostring(count) .. '/' .. tostring(max)
    audit('entity', numeric or 0, tostring(model), detail, mode)

    result.recorded = true
    result.cancel = mode == 'enforce'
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
    end
end)

return M

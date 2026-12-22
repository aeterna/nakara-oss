-- aeterna_invkit server: personal stash registration/opening, item-use registry,
-- ox_inventory hook integration and rate-limited net events.

local L = InvkitLogic
local A = InvkitOxAdapter

local registeredStashes = {}

local function clearRegisteredStashes()
    for id in pairs(registeredStashes) do
        registeredStashes[id] = nil
    end
end

local function logWarn(msg, fields)
    if AeternaCore and AeternaCore.log and type(AeternaCore.log.warn) == 'function' then
        AeternaCore.log.warn(msg, fields)
    end
end

local function translate(key)
    if AeternaCore and type(AeternaCore.t) == 'function' then
        return AeternaCore.t(key)
    end
    if Locales and Locales.en and Locales.en[key] then
        return Locales.en[key]
    end
    return key
end

local function callerResource()
    local inv = type(GetInvokingResource) == 'function' and GetInvokingResource() or nil
    if inv and inv ~= '' then
        return inv
    end
    if type(GetCurrentResourceName) == 'function' then
        return GetCurrentResourceName()
    end
    return 'aeterna_invkit'
end

local function optionalCallerOwner()
    local inv = type(GetInvokingResource) == 'function' and GetInvokingResource() or nil
    if inv and inv ~= '' then
        return inv
    end
    return nil
end

local useManager
useManager = L.createUseManager({
    now = function()
        if type(GetGameTimer) == 'function' then
            return GetGameTimer()
        end
        return 0
    end,
    onAsk = function(src, payload)
        TriggerEvent('aeterna_invkit:asking', src, payload)
        if type(SetTimeout) == 'function' then
            SetTimeout(L.ASK_TIMEOUT_MS, function()
                useManager:expireAsk(payload.useId)
            end)
        end
    end,
    onStartClient = function(src, payload)
        TriggerClientEvent('aeterna_invkit:cl:use', src, payload)
        if type(SetTimeout) == 'function' then
            local useId = payload.useId
            local duration = tonumber(payload.duration) or 0
            SetTimeout(duration + L.USE_EXPIRE_MS, function()
                useManager:expireRunning(useId)
            end)
        end
    end,
    onRefused = function(src, payload)
        TriggerClientEvent('aeterna_invkit:cl:refused', src, payload)
    end,
    onUsed = function(src, payload)
        TriggerEvent('aeterna_invkit:used', src, payload)
    end,
    consumeItem = function(src, item, count, slot)
        return A.consumeItem(src, item, count, slot)
    end,
})

-- Self-test gate (server/selftest.lua): while a test usable is registered, only that test's own tagged item
-- may be taken; every other use of the same item name falls through to ox_inventory untouched.
local useGate = nil

local function onOxUsingItem(src, itemName, slot, metadata)
    local entry = useManager:getUsable(itemName)
    if not entry then
        return
    end
    if useGate and not useGate(src, itemName, slot, metadata, entry) then
        return
    end
    useManager:startUse(src, itemName, slot)
    return false
end

local function syncOxHook()
    if not A.isOxStarted() then
        return false
    end
    local filter, count = useManager:itemFilter()
    return A.syncUsingItemHook(onOxUsingItem, filter, count)
end

local CLAIM = 'aeterna_invkit:stashclaim:v1:'

-- ESX multichar characters all used the license stash. The first one that opens it keeps it; only an open claims.
local function claimedStashId(id, info, claim)
    local license = L.extractLicense(info.license)
    if not license then return id end
    local oldId = 'aeterna_stash:c:' .. license
    local citizenid = info.citizenid
    -- The bare licence (ESX without multicharacter) and standalone are the same account: claimed or not.
    if info.standalone or citizenid == license then return id end
    -- Qbox and other ids without ':' keep their id.
    if citizenid and not citizenid:find(':', 1, true) and id ~= oldId then return id end
    local ok, holder = pcall(GetResourceKvpString, CLAIM .. oldId)
    if not ok then return nil, 'stash: claim unreadable' end
    if not citizenid then -- no character loaded yet
        if holder then return nil, 'stash: claimed' end
        return id
    end
    local made = nil -- the claim key, when this call wrote it
    if not holder then
        if not claim then return nil, 'stash: unclaimed' end
        pcall(SetResourceKvp, CLAIM .. oldId, citizenid)
        ok, holder = pcall(GetResourceKvpString, CLAIM .. oldId)
        if not ok or holder ~= citizenid then return nil, 'stash: claim not saved' end
        made = CLAIM .. oldId
    end
    if holder == citizenid then return oldId, nil, made end
    -- An id that could not be built falls back to the licence stash, which only the holder may open.
    if id == oldId then return nil, 'stash: claimed' end
    return id
end

local function resolvePlayerStashId(src, scopeOverride, claim)
    local target = tonumber(src)
    if not target or target <= 0 then
        return nil, 'src: invalid'
    end
    local stashCfg = (Config and type(Config.stash) == 'table') and Config.stash or {}
    local scope = scopeOverride or stashCfg.scope or 'character'
    local info = A.getPlayerIdentifiers(target)
    local id, err = L.stashId(scope, info)
    if not id or scope ~= 'character' then return id, err end
    return claimedStashId(id, info, claim)
end

local told = {} -- src -> session already told that there is no inventory

local function haveInventory(src)
    if A.ensureOxStarted() then return true end
    local target = tonumber(src)
    if target and target > 0 then
        local session = A.session(target) or true
        if told[target] ~= session then
            told[target] = session
            TriggerClientEvent('aeterna_invkit:cl:refused', target, {
                item = 'stash',
                reason = 'invkit.stash.unavailable',
            })
        end
    end
    return false
end

local function openStashInternal(src, scopeOverride)
    if not haveInventory(src) then
        return false, 'ox_inventory: not started'
    end
    local id, err, made = resolvePlayerStashId(src, scopeOverride, true)
    if not id then
        logWarn('stashId failed', { src = tostring(src), err = tostring(err) })
        if err == 'stash: claimed' then
            TriggerClientEvent('aeterna_invkit:cl:refused', tonumber(src), { item = 'stash', reason = 'invkit.stash.locked' })
        end
        return false, err
    end
    local function fail(reason) -- nothing opened, so a claim made for this open is undone
        if made then pcall(DeleteResourceKvp, made) end
        return false, reason
    end
    local stashCfg = (Config and type(Config.stash) == 'table') and Config.stash or {}
    if not registeredStashes[id] then
        local rawLabel = stashCfg.label
        local label = (type(rawLabel) == 'string' and rawLabel ~= '') and translate(rawLabel) or translate('invkit.stash.label')
        local slots = tonumber(stashCfg.slots) or 40
        local maxWeight = tonumber(stashCfg.maxWeight) or 100000
        if not A.registerStash(id, label, slots, maxWeight, nil) then
            return fail('registerStash: failed')
        end
        registeredStashes[id] = true
    end
    if not A.forceOpenStash(tonumber(src), id) then
        return fail('forceOpenInventory: failed')
    end
    return true, id
end

local function getServerPlayerCoords(src)
    if type(GetEntityCoords) ~= 'function' then
        return nil
    end
    local ped = src
    if type(GetPlayerPed) == 'function' then
        local p = GetPlayerPed(src)
        if p and p ~= 0 then
            ped = p
        end
    end
    return GetEntityCoords(ped)
end

local function handleOpenStashRequest(src)
    if not haveInventory(src) then
        return false
    end
    local stashCfg = (Config and type(Config.stash) == 'table') and Config.stash or {}
    local coords = getServerPlayerCoords(src)
    local okDist, reasonKey = L.canOpenAt(coords, stashCfg)
    if not okDist then
        TriggerClientEvent('aeterna_invkit:cl:refused', src, {
            item = 'stash',
            reason = reasonKey or 'invkit.stash.far',
        })
        return false
    end
    return openStashInternal(src, stashCfg.scope)
end

-- Check ox_inventory state once at startup
A.ensureOxStarted()

-- Server Exports
exports('stashId', function(src, scope)
    return resolvePlayerStashId(src, scope)
end)

exports('openStash', function(src, opts)
    local scopeOverride = type(opts) == 'table' and opts.scope or nil
    local ok = openStashInternal(src, scopeOverride)
    return ok == true
end)

exports('registerUsable', function(item, def)
    local owner = callerResource()
    local ok, err = useManager:registerUsable(owner, item, def)
    if not ok then
        logWarn('registerUsable refused', { owner = owner, item = tostring(item), err = tostring(err) })
        return false, err
    end
    if A.ensureOxStarted() then
        syncOxHook()
    end
    return true
end)

exports('unregisterUsable', function(item)
    local owner = optionalCallerOwner()
    local ok = useManager:unregisterUsable(item, owner)
    if ok and A.isOxStarted() then
        syncOxHook()
    end
    return ok
end)

exports('allowUse', function(useId)
    local owner = optionalCallerOwner()
    local ok = useManager:allowUse(useId, owner)
    return ok == true
end)

exports('denyUse', function(useId, reasonKey)
    local owner = optionalCallerOwner()
    local ok = useManager:denyUse(useId, reasonKey, owner)
    return ok == true
end)

-- Commands (literal name required by fivem-devkit safety)
RegisterCommand('aeterna_stash', function(src)
    local playerSrc = tonumber(src)
    if not playerSrc or playerSrc <= 0 then return end
    if not (Config and Config.stash and Config.stash.command == true) then
        return
    end
    handleOpenStashRequest(playerSrc)
end, false)

-- Client -> Server Net Events
RegisterNetEvent('aeterna_invkit:sv:open', function()
    local src = tonumber(source)
    if not src or src <= 0 then return end
    if AeternaCore and AeternaCore.rateLimit then
        if not AeternaCore.rateLimit(src, 'aeterna_invkit:sv:open', 2, 1000) then
            return
        end
    end
    handleOpenStashRequest(src)
end)

RegisterNetEvent('aeterna_invkit:sv:done', function(payload)
    local src = tonumber(source)
    if not src or src <= 0 then return end
    if AeternaCore and AeternaCore.rateLimit then
        if not AeternaCore.rateLimit(src, 'aeterna_invkit:sv:done', 4, 1000) then
            return
        end
    end
    local ok, err, clean = L.validateUseIdPayload(payload)
    if not ok then
        logWarn('aeterna_invkit:sv:done dropped', { src = src, err = err })
        return
    end
    useManager:done(src, clean.useId)
end)

RegisterNetEvent('aeterna_invkit:sv:cancel', function(payload)
    local src = tonumber(source)
    if not src or src <= 0 then return end
    if AeternaCore and AeternaCore.rateLimit then
        if not AeternaCore.rateLimit(src, 'aeterna_invkit:sv:cancel', 4, 1000) then
            return
        end
    end
    local ok, err, clean = L.validateUseIdPayload(payload)
    if not ok then
        logWarn('aeterna_invkit:sv:cancel dropped', { src = src, err = err })
        return
    end
    useManager:cancel(src, clean.useId)
end)

AddEventHandler('onResourceStart', function(resName)
    if type(resName) ~= 'string' or resName ~= 'ox_inventory' then return end
    clearRegisteredStashes()
    A.clearHookState()
    syncOxHook()
end)

AddEventHandler('onResourceStop', function(resName)
    if type(resName) ~= 'string' then return end
    if resName == 'ox_inventory' then
        clearRegisteredStashes()
        A.clearHookState()
        return
    end
    if type(GetCurrentResourceName) == 'function' and resName == GetCurrentResourceName() then
        return
    end
    local removed = useManager:removeByOwner(resName)
    if removed > 0 and A.isOxStarted() then
        syncOxHook()
    end
end)

AddEventHandler('playerDropped', function()
    local src = tonumber(source)
    if src then
        useManager:removePlayer(src)
        told[src] = nil
    end
end)

-- Read and set points for server/selftest.lua (same resource; nothing here crosses resources).
InvkitServerSelftestHooks = {
    useManager = useManager,
    syncOxHook = syncOxHook,
    setUseGate = function(fn) useGate = fn end,
}

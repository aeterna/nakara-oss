-- Isolated adapter for the optional ox_inventory resource; player identity comes from AeternaCore.fw.
-- Every ox_inventory export listed in docs/specs/aeterna_invkit.md lives here so signatures
-- stay in one module and are called only when GetResourceState reports 'started'.

InvkitOxAdapter = {}
local A = InvkitOxAdapter

local warnedNoOx = false
local currentHookId = nil
local phoneHookIds = {}

local function translate(key)
    if AeternaCore and type(AeternaCore.t) == 'function' then
        return AeternaCore.t(key)
    end
    if Locales and Locales.en and Locales.en[key] then
        return Locales.en[key]
    end
    return key
end

local function logWarn(msg, fields)
    if AeternaCore and AeternaCore.log and type(AeternaCore.log.warn) == 'function' then
        AeternaCore.log.warn(msg, fields)
    end
end

function A.isOxStarted()
    return type(GetResourceState) == 'function' and GetResourceState('ox_inventory') == 'started'
end

local function fwPlayer(src)
    local fw = AeternaCore and AeternaCore.fw
    if not fw or type(fw.player) ~= 'function' then return nil end
    local ok, player = pcall(fw.player, src)
    if ok and type(player) == 'table' then return player end
    return nil
end

--- This connection's session id, or nil with an older aeterna_core.
function A.session(src)
    if not AeternaCore or type(AeternaCore.session) ~= 'function' then return nil end
    local ok, value = pcall(AeternaCore.session, src)
    if ok and type(value) == 'string' and value ~= '' then return value end
    return nil
end

--- false when `src` no longer is the connection `session` was read from. A nil session behaves as before.
function A.sameSession(src, session)
    if session == nil then return true end
    local ok, valid = pcall(AeternaCore.sessionValid, src, session)
    return ok and valid == true
end

function A.ensureOxStarted()
    if A.isOxStarted() then
        return true
    end
    if not warnedNoOx then
        warnedNoOx = true
        logWarn(translate('invkit.noox'))
    end
    return false
end

function A.clearHookState()
    currentHookId = nil
    phoneHookIds = {}
end

function A.resetWarnState()
    warnedNoOx = false
    A.clearHookState()
end

function A.getPlayerIdentifiers(src)
    local citizenid = nil
    local license = nil
    local player = fwPlayer(src)
    local fw = AeternaCore and AeternaCore.fw
    local standalone = false
    if fw and type(fw.name) == 'function' then
        local okName, name = pcall(fw.name)
        standalone = okName and name == 'standalone'
    end

    if player then
        -- Standalone's bridge citizenid is the license: leave it nil so stashId keeps the license account key.
        if not standalone and type(player.citizenid) == 'string' and player.citizenid ~= '' then
            citizenid = player.citizenid
        end
        if type(player.license) == 'string' and player.license ~= '' then
            license = player.license
        end
    end

    if not license and type(GetPlayerIdentifierByType) == 'function' then
        local ok, id = pcall(GetPlayerIdentifierByType, src, 'license')
        if ok and type(id) == 'string' and id ~= '' then
            license = id
        end
    end

    if not license and type(GetPlayerIdentifiers) == 'function' then
        local ok, list = pcall(GetPlayerIdentifiers, src)
        if ok and type(list) == 'table' then
            license = InvkitLogic.extractLicense(list)
        end
    end

    return {
        characterLoaded = not standalone and player ~= nil,
        citizenid = citizenid,
        license = license,
        standalone = standalone,
    }
end

function A.registerStash(id, label, slots, maxWeight, owner)
    if not A.ensureOxStarted() then
        return false
    end
    local ok, err = pcall(function()
        exports.ox_inventory:RegisterStash(id, label, slots, maxWeight, owner)
    end)
    if not ok then
        logWarn('ox_inventory:RegisterStash failed', { id = tostring(id), err = tostring(err) })
        return false
    end
    return true
end

function A.forceOpenStash(src, id)
    if not A.ensureOxStarted() then
        return false
    end
    local ok, res = pcall(function()
        return exports.ox_inventory:forceOpenInventory(src, 'stash', id)
    end)
    if not ok or not res then
        logWarn('ox_inventory:forceOpenInventory failed', { src = tostring(src), id = tostring(id) })
        return false
    end
    return true
end

function A.parseUsingItemPayload(payload)
    if type(payload) ~= 'table' then
        return nil, nil, nil
    end
    local src = tonumber(payload.source)
    local itemField = payload.item
    if type(itemField) ~= 'table' then
        return src, nil, nil
    end
    return src, itemField.name, tonumber(itemField.slot), itemField.metadata
end

function A.syncUsingItemHook(onUsingItemFn, itemFilter, filterCount)
    if not A.isOxStarted() then
        return false
    end
    if currentHookId ~= nil then
        pcall(function()
            exports.ox_inventory:removeHooks(currentHookId)
        end)
        currentHookId = nil
    end
    if type(filterCount) == 'number' and filterCount <= 0 then
        return true
    end
    local ok, hookId = pcall(function()
        return exports.ox_inventory:registerHook('usingItem', function(payload)
            local src, itemName, slot, metadata = A.parseUsingItemPayload(payload)
            if not src or type(itemName) ~= 'string' then
                return
            end
            return onUsingItemFn(src, itemName, slot, metadata)
        end, { itemFilter = itemFilter })
    end)
    if not ok then
        logWarn('ox_inventory:registerHook failed', { err = tostring(hookId) })
        return false
    end
    currentHookId = hookId
    return true
end

function A.consumeItem(src, item, count, slot)
    if not A.ensureOxStarted() then
        return false
    end
    local okCount, currentCount = pcall(function()
        return exports.ox_inventory:GetItemCount(src, item)
    end)
    if not okCount or type(currentCount) ~= 'number' or currentCount < count then
        return false
    end
    local okRemove, removed = pcall(function()
        return exports.ox_inventory:RemoveItem(src, item, count, nil, slot)
    end)
    if not okRemove or removed == false then
        return false
    end
    return true
end

-- Phone item mode (0.2). Calls verified against ox_inventory v2.44.0 server exports.

--- Every slot of the player holding one of `names`, or nil when ox_inventory is not started or the call
--- fails. Search(src, 'slots', names) returns the slot list itself for one name, a name -> list map for more.
function A.searchSlots(src, names)
    if not A.isOxStarted() or type(names) ~= 'table' or #names == 0 then
        return nil
    end
    local ok, result = pcall(function()
        return exports.ox_inventory:Search(src, 'slots', names)
    end)
    if not ok then
        logWarn('ox_inventory:Search failed', { src = tostring(src), err = tostring(result) })
        return nil
    end
    return result
end

--- Replaces the metadata of one slot (SetMetadata replaces the whole table; callers pass a merged copy).
function A.setMetadata(src, slot, metadata)
    if not A.isOxStarted() then
        return false
    end
    local ok, err = pcall(function()
        exports.ox_inventory:SetMetadata(src, slot, metadata)
    end)
    if not ok then
        logWarn('ox_inventory:SetMetadata failed', { src = tostring(src), slot = tostring(slot), err = tostring(err) })
        return false
    end
    return true
end

--- Self-test only: gives one item with `metadata`. true when ox_inventory added it.
function A.addItem(src, item, count, metadata)
    if not A.isOxStarted() then
        return false
    end
    local ok, added = pcall(function()
        return exports.ox_inventory:AddItem(src, item, count, metadata)
    end)
    if not ok or not added then
        logWarn('ox_inventory:AddItem failed', { src = tostring(src), item = tostring(item) })
        return false
    end
    return true
end

--- Self-test only: removes `count` of `item` whose metadata matches `metadata` (the test's own tag), so an
--- item the player already had is never taken.
function A.removeTagged(src, item, count, metadata)
    if not A.isOxStarted() then
        return false
    end
    local ok, removed = pcall(function()
        return exports.ox_inventory:RemoveItem(src, item, count, metadata)
    end)
    return ok and removed ~= false
end

--- Self-test only: removes `count` of `item` from one slot (phone_no_item puts the presser's own phone items aside
--- and gives them back with the same metadata when the row ends).
function A.removeSlot(src, item, count, slot)
    if not A.isOxStarted() then
        return false
    end
    local ok, removed = pcall(function()
        return exports.ox_inventory:RemoveItem(src, item, count, nil, slot)
    end)
    return ok and removed ~= false
end

--- Self-test only: how many of `item` the player carries, or nil when ox_inventory cannot say.
function A.itemCount(src, item)
    if not A.isOxStarted() then
        return nil
    end
    local ok, count = pcall(function()
        return exports.ox_inventory:GetItemCount(src, item)
    end)
    return ok and tonumber(count) or nil
end

--- (Re)registers the swapItems and createItem hooks for the phone items. `handlers` maps the hook event
--- name to fn(payload); `itemFilter` is { [name] = true }. An empty filter only removes the old hooks.
function A.syncPhoneHooks(handlers, itemFilter)
    if not A.isOxStarted() then
        return false
    end
    for _, id in pairs(phoneHookIds) do
        pcall(function()
            exports.ox_inventory:removeHooks(id)
        end)
    end
    phoneHookIds = {}
    if type(itemFilter) ~= 'table' or next(itemFilter) == nil then
        return true
    end
    local allOk = true
    for _, event in ipairs({ 'swapItems', 'createItem' }) do
        local fn = handlers[event]
        local ok, hookId = pcall(function()
            return exports.ox_inventory:registerHook(event, function(payload)
                fn(payload)
            end, { itemFilter = itemFilter })
        end)
        if ok then
            phoneHookIds[event] = hookId
        else
            allOk = false
            logWarn('ox_inventory:registerHook failed', { event = event, err = tostring(hookId) })
        end
    end
    return allOk
end

return A

-- aeterna_core fw: esx adapter (ESX Legacy 1.16.x). Calls the public es_extended and ox_inventory exports at
-- run time; no framework code is copied into this resource. Lua 5.5 safe (no assignment to a loop variable).

AeternaCore = AeternaCore or {}
AeternaCore._fwAdapters = AeternaCore._fwAdapters or {}

local Adapter = {}

local ACCOUNT = { cash = 'money', bank = 'bank' }
local MAX_MONEY = 1000000000
local MAX_ITEMS = 1000
local shared
local warnedAt = {}

local function warn(msg, fields)
    if AeternaCore.log and AeternaCore.log.warn then
        AeternaCore.log.warn(msg, fields)
    end
end

local function callable(value)
    if type(value) == 'function' then return true end
    if type(value) ~= 'table' then return false end
    local mt = getmetatable(value)
    return type(mt) == 'table' and mt.__call ~= nil
end

-- One warn per minute per call site, as the 0.3 spec asks.
local function fail(call, err)
    local now = type(GetGameTimer) == 'function' and GetGameTimer() or 0
    if warnedAt[call] == nil or now - warnedAt[call] >= 60000 then
        warnedAt[call] = now
        warn('esx adapter call failed', { call = call, err = tostring(err):sub(1, 200) })
    end
    return 'framework'
end

local function resourceStarted(name)
    if type(GetResourceState) ~= 'function' then return false end
    local ok, state = pcall(GetResourceState, name)
    return ok and state == 'started'
end

-- getSharedObject() once, cached. A started resource that does not expose ESX at all (missing export, empty fake)
-- has no bridge, so it is 'unsupported'; any other raise is a framework call error.
local function esx()
    if not resourceStarted('es_extended') then return nil, 'framework' end
    if shared then return shared end
    local ok, object = pcall(function() return exports.es_extended:getSharedObject() end)
    if not ok then
        -- The resource does not expose the export at all (an empty fake or a stopped script): there is no ESX
        -- to bridge to. Any other raise is a framework call error.
        if tostring(object):find('No such export', 1, true) then return nil, 'unsupported' end
        return nil, fail('getSharedObject', object)
    end
    if type(object) ~= 'table' then return nil, 'unsupported' end
    shared = object
    return object
end

-- GetPlayerName answers nil after a drop while ESX keeps the old player object until its final save. Ask at write
-- time only: GetPlayerName still answers inside playerDropped handlers, so writes made there keep working.
local function connected(src)
    if type(GetPlayerName) ~= 'function' then return false end
    local ok, name = pcall(GetPlayerName, tonumber(src) or src)
    return ok and type(name) == 'string' and name ~= ''
end

-- ESX keeps the old player object until its save finishes, while FiveM Enhanced already gave the server ID away.
-- A connected identifier (without its prefix) must end xPlayer.identifier, alone or after a ':' (char1:, license:).
-- When there is nothing to compare, the player is accepted.
local function sameConnection(xPlayer, src)
    local identifier = xPlayer.identifier
    if type(identifier) ~= 'string' or identifier == '' or type(GetPlayerIdentifiers) ~= 'function' then return true end
    local ok, list = pcall(GetPlayerIdentifiers, src)
    if not ok or type(list) ~= 'table' then return true end
    identifier = ':' .. identifier:lower()
    local compared = false
    for _, value in ipairs(list) do
        local rest = type(value) == 'string' and value:match(':(.+)$')
        if rest then
            if identifier:sub(-#rest - 1) == ':' .. rest:lower() then return true end
            compared = true
        end
    end
    return not compared
end

local function playerOf(ESX, src)
    if not callable(ESX.GetPlayerFromId) then return nil, 'framework' end
    local ok, xPlayer = pcall(ESX.GetPlayerFromId, src)
    if not ok then return nil, fail('GetPlayerFromId', xPlayer) end
    if type(xPlayer) ~= 'table' or not sameConnection(xPlayer, src) then return nil, 'no_player' end
    return xPlayer
end

-- playerOf first, then the connection check, so a dropped source keeps the framework/unsupported error order.
local function writablePlayer(ESX, src)
    local xPlayer, perr = playerOf(ESX, src)
    if not xPlayer then return nil, perr end
    if not connected(src) then return nil, 'no_player' end
    return xPlayer
end

-- The connected player's ESX object. Items check it even with ox_inventory (the ox inventory is not needed).
local function currentPlayer(src)
    local ESX, ferr = esx()
    if not ESX then return nil, ferr end
    return playerOf(ESX, src)
end

local function nameOf(xPlayer, src)
    if callable(xPlayer.getName) then
        local ok, value = pcall(xPlayer.getName)
        if ok and type(value) == 'string' then return value end
    end
    if type(xPlayer.name) == 'string' then return xPlayer.name end
    if type(GetPlayerName) == 'function' then
        local ok, value = pcall(GetPlayerName, src)
        if ok then return value end
    end
    return ''
end

local function jobOf(xPlayer)
    local job = xPlayer.job
    if callable(xPlayer.getJob) then
        local ok, value = pcall(xPlayer.getJob)
        if ok and type(value) == 'table' then job = value end
    end
    if type(job) ~= 'table' then
        return { name = 'unemployed', label = 'Unemployed', grade = 0, gradeLabel = '', onDuty = true }
    end
    local onDuty = job.onDuty
    if onDuty == nil then onDuty = job.onduty end
    if onDuty == nil then onDuty = true end
    return {
        name = job.name or 'unemployed',
        label = job.label or job.name or 'Unemployed',
        grade = tonumber(job.grade) or 0,
        gradeLabel = job.grade_label or job.gradeLabel or job.grade_name or '',
        onDuty = onDuty ~= false,
    }
end

local function validAmount(value, max)
    return type(value) == 'number' and value == value and value ~= math.huge and value ~= -math.huge
        and math.floor(value) == value and value > 0 and value <= max
end

local function validItem(name)
    return type(name) == 'string' and #name >= 1 and #name <= 64 and name:match('^[%w_%-%.]+$') ~= nil
end

local function balanceOf(xPlayer, account)
    if not callable(xPlayer.getAccount) then return nil, 'framework' end
    local ok, value = pcall(xPlayer.getAccount, account)
    if not ok then return nil, fail('getAccount', value) end
    if type(value) ~= 'table' or type(value.money) ~= 'number' then return nil, 'framework' end
    return value.money
end

local function oxStarted()
    return resourceStarted('ox_inventory')
end

-- True when the player can receive money/items right now: without ox_inventory it is always true once a player is
-- found; with ox_inventory it needs the player's inventory to exist (ESX fires esx:playerLoaded before ox creates
-- it, and a nil answer, a raise or false means the inventory is not there yet).
local function canReceive(src)
    if not oxStarted() then return true end
    -- ox_inventory keys inventories by number; callers may pass a numeric string.
    local id = tonumber(src)
    if not id then return false end
    local ok, inv = pcall(function() return exports.ox_inventory:GetInventory(id) end)
    return ok and type(inv) == 'table'
end

function Adapter.ready(src)
    local ESX = esx()
    if not ESX then return false end
    local xPlayer = writablePlayer(ESX, src)
    if not xPlayer then return false end
    return canReceive(src)
end

local function oxCount(src, name)
    local ok, count = pcall(function() return exports.ox_inventory:Search(src, 'count', name) end) -- verify in live test
    if not ok then return nil, fail('ox.Search', count) end
    return tonumber(count) or 0
end

function Adapter.player(src)
    local ESX = esx()
    if not ESX then return nil end
    local xPlayer = playerOf(ESX, src)
    if not xPlayer then return nil end
    return {
        src = tonumber(src) or src,
        citizenid = xPlayer.identifier,
        name = nameOf(xPlayer, src),
        job = jobOf(xPlayer),
    }
end

function Adapter.group(src)
    local ESX = esx()
    if not ESX then return nil end
    local xPlayer = playerOf(ESX, src)
    if not xPlayer then return nil end
    if not callable(xPlayer.getGroup) then return nil end
    local ok, group = pcall(xPlayer.getGroup)
    if not ok then
        fail('getGroup', group)
        return nil
    end
    if type(group) ~= 'string' or group == '' then return nil end
    return group
end

function Adapter.moneyGet(src, account)
    local acct = ACCOUNT[account]
    if not acct then return nil, 'bad_account' end
    local ESX, ferr = esx()
    if not ESX then return nil, ferr end
    local xPlayer, perr = playerOf(ESX, src)
    if not xPlayer then return nil, perr end
    return balanceOf(xPlayer, acct)
end

function Adapter.moneyAdd(src, account, amount, reason)
    local acct = ACCOUNT[account]
    if not acct then return false, 'bad_account' end
    if not validAmount(amount, MAX_MONEY) then return false, 'bad_amount' end
    -- Cash goes through ox_inventory on ESX; it must not call ESX while the inventory is missing (bank is unaffected).
    if account == 'cash' and not canReceive(src) then return false, 'no_player' end
    local ESX, ferr = esx()
    if not ESX then return false, ferr end
    local xPlayer, perr = writablePlayer(ESX, src)
    if not xPlayer then return false, perr end
    if not callable(xPlayer.addAccountMoney) then return false, 'framework' end
    local ok, result = pcall(xPlayer.addAccountMoney, acct, amount, reason)
    if not ok then return false, fail('addAccountMoney', result) end
    if result == false then return false, 'framework' end
    return true
end

function Adapter.moneyRemove(src, account, amount, reason)
    local acct = ACCOUNT[account]
    if not acct then return false, 'bad_account' end
    if not validAmount(amount, MAX_MONEY) then return false, 'bad_amount' end
    if account == 'cash' and not canReceive(src) then return false, 'no_player' end
    local ESX, ferr = esx()
    if not ESX then return false, ferr end
    local xPlayer, perr = writablePlayer(ESX, src)
    if not xPlayer then return false, perr end
    local balance, berr = balanceOf(xPlayer, acct)
    if balance == nil then return false, berr end
    if balance < amount then return false, 'insufficient' end
    if not callable(xPlayer.removeAccountMoney) then return false, 'framework' end
    local ok, result = pcall(xPlayer.removeAccountMoney, acct, amount, reason)
    if not ok then return false, fail('removeAccountMoney', result) end
    if result == false then return false, 'framework' end
    return true
end

function Adapter.itemCount(src, name)
    if not validItem(name) then return 0, 'bad_item' end
    local xPlayer, perr = currentPlayer(src)
    if not xPlayer then
        if perr == 'no_player' then return 0 end
        return 0, perr
    end
    if oxStarted() then
        local count, err = oxCount(src, name)
        if count == nil then return 0, err end
        return count
    end
    if not callable(xPlayer.getInventoryItem) then return 0, 'framework' end
    local ok, item = pcall(xPlayer.getInventoryItem, name)
    if not ok then return 0, fail('getInventoryItem', item) end
    if type(item) ~= 'table' then return 0 end
    return tonumber(item.count) or 0
end

function Adapter.itemAdd(src, name, count, metadata)
    if not validItem(name) then return false, 'bad_item' end
    if not validAmount(count, MAX_ITEMS) then return false, 'bad_amount' end
    local ESX, ferr = esx()
    if not ESX then return false, ferr end
    local xPlayer, perr = writablePlayer(ESX, src)
    if not xPlayer then return false, perr end
    if oxStarted() then
        local okCan, can = pcall(function() return exports.ox_inventory:CanCarryItem(src, name, count) end) -- verify in live test
        if not okCan then return false, fail('ox.CanCarryItem', can) end
        if not can then return false, 'full' end
        local okAdd, added = pcall(function() return exports.ox_inventory:AddItem(src, name, count, metadata) end) -- verify in live test
        if not okAdd then return false, fail('ox.AddItem', added) end
        if added == false then return false, 'framework' end
        return true
    end
    -- The ESX inventory has no metadata: metadata is ox_inventory only (spec 0.3).
    if callable(xPlayer.canCarryItem) then
        local okCan, can = pcall(xPlayer.canCarryItem, name, count)
        if not okCan then return false, fail('canCarryItem', can) end
        if not can then return false, 'full' end
    end
    if not callable(xPlayer.addInventoryItem) then return false, 'framework' end
    local okAdd, added = pcall(xPlayer.addInventoryItem, name, count)
    if not okAdd then return false, fail('addInventoryItem', added) end
    if added == false then return false, 'framework' end
    if metadata ~= nil then fail('addInventoryItem.metadata', 'metadata dropped: it needs ox_inventory') end
    return true
end

function Adapter.itemRemove(src, name, count)
    if not validItem(name) then return false, 'bad_item' end
    if not validAmount(count, MAX_ITEMS) then return false, 'bad_amount' end
    local ESX, ferr = esx()
    if not ESX then return false, ferr end
    local xPlayer, perr = writablePlayer(ESX, src)
    if not xPlayer then return false, perr end
    if oxStarted() then
        local have, herr = oxCount(src, name)
        if have == nil then return false, herr end
        if have < count then return false, 'insufficient' end
        local ok, removed = pcall(function() return exports.ox_inventory:RemoveItem(src, name, count) end) -- verify in live test
        if not ok then return false, fail('ox.RemoveItem', removed) end
        if removed == false then return false, 'framework' end
        return true
    end
    if not callable(xPlayer.getInventoryItem) then return false, 'framework' end
    local okGet, item = pcall(xPlayer.getInventoryItem, name)
    if not okGet then return false, fail('getInventoryItem', item) end
    if type(item) ~= 'table' or (tonumber(item.count) or 0) < count then return false, 'insufficient' end
    if not callable(xPlayer.removeInventoryItem) then return false, 'framework' end
    local okRemove, removed = pcall(xPlayer.removeInventoryItem, name, count)
    if not okRemove then return false, fail('removeInventoryItem', removed) end
    if removed == false then return false, 'framework' end
    return true
end

-- ESX may restart (server owners restart es_extended after a config change); drop the cached shared object so a
-- restarted ESX is fetched again on the next call.
AddEventHandler('onResourceStop', function(name)
    if name == 'es_extended' then shared = nil end
end)

AeternaCore._fwAdapters.esx = Adapter
return Adapter

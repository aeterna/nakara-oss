-- aeterna_core fw: the framework bridge (server only). Framework calls stay in the fw adapters.

AeternaCore = AeternaCore or {}

local VALID = { qbx = true, esx = true, standalone = true }
local current
local loaded = {}
local moneyCheck
local moneyCheckWarned = {}

local function warn(msg, fields)
    if AeternaCore.log and AeternaCore.log.warn then AeternaCore.log.warn(msg, fields) end
end

local function started(name)
    if type(GetResourceState) ~= 'function' then return false end
    local ok, state = pcall(GetResourceState, name)
    return ok and state == 'started'
end

-- Run lazily: loading the resource must not call GetResourceState (specs and late framework starts).
local function detect()
    local raw = GetConvar('aeterna_framework', '')
    local name = type(raw) == 'string' and raw:match('^%s*(.-)%s*$') or ''
    if name ~= '' then
        if not VALID[name] then
            warn('invalid aeterna_framework; detecting the framework', { value = name })
        else
            if name ~= 'standalone' and not started(name == 'qbx' and 'qbx_core' or 'es_extended') then
                warn('aeterna_framework is not started; using it anyway', { value = name })
            end
            return name
        end
    end
    if started('qbx_core') then return 'qbx' end
    if started('es_extended') then return 'esx' end
    return 'standalone'
end

local function adapterName()
    if current == nil then current = detect() end
    return current
end

local function adapter()
    local registry = AeternaCore._fwAdapters or {}
    return registry[adapterName()] or registry.standalone or {}
end

local function call(method, fallback, ...)
    local fn = adapter()[method]
    if type(fn) ~= 'function' then return fallback, 'unsupported' end
    local ok, value, err = pcall(fn, ...)
    if not ok then
        warn('framework call failed', { call = method, err = tostring(value) })
        return fallback, 'framework'
    end
    return value, err
end

local function badAccount(account)
    return account ~= 'cash' and account ~= 'bank'
end

local function badAmount(amount)
    return type(amount) ~= 'number' or amount ~= amount or amount == math.huge or amount == -math.huge
        or math.floor(amount) ~= amount or amount <= 0 or amount > 1000000000
end

local function currentResource()
    if type(GetCurrentResourceName) ~= 'function' then return 'aeterna_core' end
    return GetCurrentResourceName() or 'aeterna_core'
end

-- The caller of an export: FiveM leaves GetInvokingResource() nil for a call from inside this resource.
local function invokingResource()
    local name = type(GetInvokingResource) == 'function' and GetInvokingResource() or nil
    if type(name) == 'string' and name ~= '' then return name end
    return currentResource()
end

local function storeMoneyCheck(check, caller)
    if check.resource ~= caller then
        warn('money check refused: resource name is not the caller', { resource = check.resource, caller = caller })
        return false, 'not_owner'
    end
    if moneyCheck ~= nil then
        warn('money check already registered', { resource = moneyCheck.resource })
        return false, 'taken'
    end
    moneyCheckWarned[check.resource] = nil
    moneyCheck = check
    return true
end

local function clearMoneyCheck(caller)
    if moneyCheck == nil then return true end
    if moneyCheck.resource ~= caller then
        warn('money check clear refused: caller does not own the hook', { resource = moneyCheck.resource, caller = caller })
        return false, 'not_owner'
    end
    moneyCheck = nil
    return true
end

local function moneyAllowed(src, account, delta, reason)
    local check = moneyCheck
    if not check then return true end
    local ok, answer
    if check.fn then
        ok, answer = pcall(check.fn, src, account, delta, reason)
    else
        ok, answer = pcall(function()
            return exports[check.resource]:aeterna_money_check(src, account, delta, reason)
        end)
    end
    if not ok then
        if not moneyCheckWarned[check.resource] then
            moneyCheckWarned[check.resource] = true
            warn('money check failed; allowing the move', { resource = check.resource, err = tostring(answer) })
        end
        return true
    end
    return answer ~= false
end

AeternaCore.fw = { money = {}, item = {} }

function AeternaCore.fw.setMoneyCheck(fn)
    local caller = currentResource()
    if fn == nil then return clearMoneyCheck(caller) end
    if type(fn) ~= 'function' then return false, 'type' end
    return storeMoneyCheck({ resource = caller, fn = fn }, caller)
end

function AeternaCore.fw.name()
    return adapterName()
end

function AeternaCore.fw.player(src)
    return call('player', nil, src)
end

function AeternaCore.fw.group(src)
    return call('group', nil, src)
end

-- True when the player is loaded and can receive money and items right now; never raises.
function AeternaCore.fw.ready(src)
    local ok, err = call('ready', false, src)
    return ok == true
end

function AeternaCore.fw.money.get(src, account)
    if badAccount(account) then return nil, 'bad_account' end
    return call('moneyGet', nil, src, account)
end

function AeternaCore.fw.money.add(src, account, amount, reason)
    if badAccount(account) then return false, 'bad_account' end
    if badAmount(amount) then return false, 'bad_amount' end
    if not moneyAllowed(src, account, amount, reason) then return false, 'refused' end
    local ok, err = call('moneyAdd', false, src, account, amount, reason)
    if ok then
        local balance = call('moneyGet', nil, src, account)
        TriggerEvent('aeterna_core:fw:moneyChanged',
            { src = src, account = account, delta = amount, reason = reason, balance = balance })
    end
    return ok, err
end

function AeternaCore.fw.money.remove(src, account, amount, reason)
    if badAccount(account) then return false, 'bad_account' end
    if badAmount(amount) then return false, 'bad_amount' end
    local delta = -amount
    if not moneyAllowed(src, account, delta, reason) then return false, 'refused' end
    local ok, err = call('moneyRemove', false, src, account, amount, reason)
    if ok then
        local balance = call('moneyGet', nil, src, account)
        TriggerEvent('aeterna_core:fw:moneyChanged',
            { src = src, account = account, delta = delta, reason = reason, balance = balance })
    end
    return ok, err
end

function AeternaCore.fw.item.count(src, name)
    return call('itemCount', 0, src, name)
end

function AeternaCore.fw.item.add(src, name, count, metadata)
    return call('itemAdd', false, src, name, count, metadata)
end

function AeternaCore.fw.item.remove(src, name, count)
    return call('itemRemove', false, src, name, count)
end

exports('fw_name', function() return AeternaCore.fw.name() end)
exports('fw_player', function(src) return AeternaCore.fw.player(src) end)
exports('fw_group', function(src) return AeternaCore.fw.group(src) end)
exports('fw_ready', function(src) return AeternaCore.fw.ready(src) end)
exports('fw_money_get', function(src, account) return AeternaCore.fw.money.get(src, account) end)
exports('fw_money_add', function(src, account, amount, reason) return AeternaCore.fw.money.add(src, account, amount, reason) end)
exports('fw_money_remove', function(src, account, amount, reason) return AeternaCore.fw.money.remove(src, account, amount, reason) end)
exports('fw_set_money_check', function(resourceName)
    local caller = invokingResource()
    if resourceName == nil then return clearMoneyCheck(caller) end
    if type(resourceName) ~= 'string' or resourceName == '' then return false, 'type' end
    return storeMoneyCheck({ resource = resourceName }, caller)
end)
exports('fw_item_count', function(src, name) return AeternaCore.fw.item.count(src, name) end)
exports('fw_item_add', function(src, name, count, metadata) return AeternaCore.fw.item.add(src, name, count, metadata) end)
exports('fw_item_remove', function(src, name, count) return AeternaCore.fw.item.remove(src, name, count) end)

local function eventSrc(value)
    local n = tonumber(value)
    if n then return n end
    if type(value) == 'table' then
        n = tonumber(value.source)
        if not n and type(value.PlayerData) == 'table' then n = tonumber(value.PlayerData.source) end
        if n then return n end
    end
    return tonumber(source)
end

local function fireLoaded(src)
    src = tonumber(src)
    if not src or loaded[src] then return end
    loaded[src] = true
    TriggerEvent('aeterna_core:fw:playerLoaded', src)
end

local function fireUnloaded(src)
    src = tonumber(src)
    if not src or not loaded[src] then return end
    loaded[src] = nil
    TriggerEvent('aeterna_core:fw:playerUnloaded', src)
end

AddEventHandler('playerJoining', function()
    if adapterName() == 'standalone' then fireLoaded(tonumber(source)) end
end)
AddEventHandler('playerDropped', function()
    fireUnloaded(tonumber(source))
end)
AddEventHandler('QBCore:Server:PlayerLoaded', function(player)
    if adapterName() == 'qbx' then fireLoaded(eventSrc(player)) end
end)
AddEventHandler('QBCore:Server:OnPlayerUnload', function(player)
    if adapterName() == 'qbx' then fireUnloaded(eventSrc(player)) end
end)
AddEventHandler('esx:playerLoaded', function(src, player)
    if adapterName() == 'esx' then fireLoaded(eventSrc(src) or eventSrc(player)) end
end)
AddEventHandler('esx:playerLogout', function(src, player)
    if adapterName() == 'esx' then fireUnloaded(eventSrc(src) or eventSrc(player)) end
end)

-- A hook is owned by the resource that registered it and goes away with that resource.
AddEventHandler('onResourceStop', function(name)
    if moneyCheck and moneyCheck.resource == name then
        moneyCheck = nil
        moneyCheckWarned[name] = nil
    end
end)

-- A framework that starts after core re-runs detection on the next fw call.
AddEventHandler('onResourceStart', function(name)
    if name == 'qbx_core' or name == 'es_extended' then current = nil end
end)

-- Players already in when core starts or restarts missed the framework's event: fire it for those with a character.
if type(SetTimeout) == 'function' and type(GetPlayers) == 'function' then
    SetTimeout(0, function()
        for _, id in ipairs(GetPlayers()) do
            local src = tonumber(id)
            if src and AeternaCore.fw.player(src) then fireLoaded(src) end
        end
    end)
end

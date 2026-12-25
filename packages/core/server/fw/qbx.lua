-- aeterna_core fw: qbx adapter for qbx_core 1.23.x. Export calls happen at run time, only while the
-- resource is started; no qbx_core or ox_inventory code is copied into this repository.

AeternaCore = AeternaCore or {}
AeternaCore._fwAdapters = AeternaCore._fwAdapters or {}

local Adapter = {}

local function started(name)
    if type(GetResourceState) ~= 'function' then return false end
    local ok, state = pcall(GetResourceState, name)
    return ok and state == 'started'
end

local function warn(msg, fields)
    if AeternaCore.log and type(AeternaCore.log.warn) == 'function' then
        AeternaCore.log.warn(msg, fields)
    end
end

-- GetPlayerName answers nil after a drop while a qbx_core playerDropped handler that raised can leave the player
-- object returned; ask at write time only so writes inside playerDropped handlers keep working.
local function connected(src)
    if type(GetPlayerName) ~= 'function' then return false end
    local ok, name = pcall(GetPlayerName, tonumber(src) or src)
    return ok and type(name) == 'string' and name ~= ''
end

local function validMoneyAmount(amount)
    return type(amount) == 'number' and amount == amount and amount ~= math.huge and amount ~= -math.huge
        and math.floor(amount) == amount and amount >= 1 and amount <= 1000000000
end

local function validItemCount(count)
    return type(count) == 'number' and count == count and count ~= math.huge and count ~= -math.huge
        and math.floor(count) == count and count >= 1 and count <= 1000
end

local function validItemName(name)
    return type(name) == 'string' and #name >= 1 and #name <= 64 and name:match('^[%w_%-%.]+$') ~= nil
end

-- A loaded qbx player, or nil, err. A started qbx_core always exports GetPlayer; the missing-export
-- fallback only covers a resource state that claims started without a usable bridge (and the test harness).
local function playerObject(src)
    local id = tonumber(src)
    if not id then return nil, 'no_player' end
    if not started('qbx_core') then return nil, 'framework' end
    local ok, player = pcall(function() return exports.qbx_core:GetPlayer(id) end)
    if not ok then
        local text = tostring(player)
        if text:find('No such export', 1, true) then return nil, 'unsupported' end
        warn('qbx_core GetPlayer failed', { src = tostring(id), err = text })
        return nil, 'framework'
    end
    if type(player) ~= 'table' then return nil, 'no_player' end
    return player
end

local function oxStarted()
    return started('ox_inventory')
end

function Adapter.ready(src)
    local player = playerObject(src)
    if not player then return false end
    if not connected(src) then return false end
    if not oxStarted() then return true end
    -- ox_inventory keys inventories by number; playerObject accepted the source only as a number.
    local ok, inv = pcall(function() return exports.ox_inventory:GetInventory(tonumber(src)) end)
    return ok and type(inv) == 'table'
end

local function readMoney(player, account)
    local data = type(player.PlayerData) == 'table' and player.PlayerData or nil
    local money = data and data.money
    if type(money) == 'table' then return tonumber(money[account]) end
    return nil
end

function Adapter.player(src)
    local player = playerObject(src)
    if not player then return nil end
    local data = type(player.PlayerData) == 'table' and player.PlayerData or {}
    local charinfo = type(data.charinfo) == 'table' and data.charinfo or {}
    local name = ((charinfo.firstname or '') .. ' ' .. (charinfo.lastname or '')):match('^%s*(.-)%s*$')
    if name == '' and type(GetPlayerName) == 'function' then
        name = GetPlayerName(tonumber(src) or src) or ''
    end
    -- verify in live test: qbx PlayerData.job carries { name, label, grade = { level, name }, onduty }.
    local job = type(data.job) == 'table' and data.job or {}
    local grade = job.grade
    local gradeLevel, gradeLabel = 0, ''
    if type(grade) == 'table' then
        gradeLevel = tonumber(grade.level) or 0
        gradeLabel = type(grade.name) == 'string' and grade.name or ''
    else
        gradeLevel = tonumber(grade) or 0
    end
    return {
        src = tonumber(src) or src,
        citizenid = data.citizenid,
        name = name,
        job = {
            name = type(job.name) == 'string' and job.name or 'unemployed',
            label = type(job.label) == 'string' and job.label or 'Unemployed',
            grade = gradeLevel,
            gradeLabel = gradeLabel,
            onDuty = job.onduty == true,
        },
    }
end

function Adapter.group() return nil end

function Adapter.moneyGet(src, account)
    if account ~= 'cash' and account ~= 'bank' then return nil, 'bad_account' end
    local player, err = playerObject(src)
    if not player then return nil, err or 'no_player' end
    local balance = readMoney(player, account)
    if balance == nil then return nil, 'framework' end
    return balance
end

function Adapter.moneyAdd(src, account, amount, reason)
    if account ~= 'cash' and account ~= 'bank' then return false, 'bad_account' end
    if not validMoneyAmount(amount) then return false, 'bad_amount' end
    local player, err = playerObject(src)
    if not player then return false, err or 'no_player' end
    if not connected(src) then return false, 'no_player' end
    local id = tonumber(src)
    local ok, result = pcall(function() return exports.qbx_core:AddMoney(id, account, amount, reason) end)
    if not ok or result ~= true then
        if not ok then warn('qbx_core AddMoney failed', { src = tostring(src), err = tostring(result) }) end
        return false, 'framework'
    end
    return true
end

function Adapter.moneyRemove(src, account, amount, reason)
    if account ~= 'cash' and account ~= 'bank' then return false, 'bad_account' end
    if not validMoneyAmount(amount) then return false, 'bad_amount' end
    local player, err = playerObject(src)
    if not player then return false, err or 'no_player' end
    if not connected(src) then return false, 'no_player' end
    local balance = readMoney(player, account)
    if balance == nil then return false, 'framework' end
    if balance < amount then return false, 'insufficient' end
    local id = tonumber(src)
    local ok, result = pcall(function() return exports.qbx_core:RemoveMoney(id, account, amount, reason) end)
    if not ok or result ~= true then
        if not ok then warn('qbx_core RemoveMoney failed', { src = tostring(src), err = tostring(result) }) end
        return false, 'framework'
    end
    return true
end

function Adapter.itemCount(src, name)
    if not started('qbx_core') then return 0, 'framework' end
    if not validItemName(name) then return 0, 'bad_item' end
    if not oxStarted() then return 0, 'unsupported' end
    -- verify in live test: ox_inventory Search(src, 'count', name) returns the carried count.
    local ok, count = pcall(function() return exports.ox_inventory:Search(src, 'count', name) end)
    if not ok then
        warn('ox_inventory Search failed', { src = tostring(src), item = name, err = tostring(count) })
        return 0, 'framework'
    end
    return tonumber(count) or 0
end

function Adapter.itemAdd(src, name, count, metadata)
    if not started('qbx_core') then return false, 'framework' end
    if not validItemName(name) then return false, 'bad_item' end
    if not validItemCount(count) then return false, 'bad_amount' end
    if not oxStarted() then return false, 'unsupported' end
    if not connected(src) then return false, 'no_player' end
    -- verify in live test: ox_inventory CanCarryItem(src, name, count) returns false when full.
    local okCan, can = pcall(function() return exports.ox_inventory:CanCarryItem(src, name, count) end)
    if not okCan then
        warn('ox_inventory CanCarryItem failed', { src = tostring(src), item = name, err = tostring(can) })
        return false, 'framework'
    end
    if can == false then return false, 'full' end
    local okAdd, added = pcall(function() return exports.ox_inventory:AddItem(src, name, count, metadata) end)
    if not okAdd then
        warn('ox_inventory AddItem failed', { src = tostring(src), item = name, err = tostring(added) })
        return false, 'framework'
    end
    if added == false then return false, 'framework' end
    return true
end

function Adapter.itemRemove(src, name, count)
    if not started('qbx_core') then return false, 'framework' end
    if not validItemName(name) then return false, 'bad_item' end
    if not validItemCount(count) then return false, 'bad_amount' end
    if not oxStarted() then return false, 'unsupported' end
    if not connected(src) then return false, 'no_player' end
    local current, err = Adapter.itemCount(src, name)
    if err then return false, err end
    if current < count then return false, 'insufficient' end
    local ok, removed = pcall(function() return exports.ox_inventory:RemoveItem(src, name, count) end)
    if not ok then
        warn('ox_inventory RemoveItem failed', { src = tostring(src), item = name, err = tostring(removed) })
        return false, 'framework'
    end
    if removed == false then return false, 'framework' end
    return true
end

AeternaCore._fwAdapters.qbx = Adapter
return Adapter

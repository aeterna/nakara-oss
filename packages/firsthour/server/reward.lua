-- aeterna_firsthour reward delivery (docs/specs/aeterna_firsthour.md § Reward).
-- The record is persisted as 'giving' before the bridge so a crash can never pay twice.

FirsthourReward = {}
local M = FirsthourReward

local function warn(msg, fields)
    if type(AeternaCore) == 'table' and type(AeternaCore.log) == 'table'
        and type(AeternaCore.log.warn) == 'function' then
        AeternaCore.log.warn(msg, fields)
    end
end

local function info(msg, fields)
    if type(AeternaCore) == 'table' and type(AeternaCore.log) == 'table'
        and type(AeternaCore.log.info) == 'function' then
        AeternaCore.log.info(msg, fields)
    end
end

local function callable(value)
    if type(value) == 'function' then return true end
    if type(value) ~= 'table' then return false end
    local mt = getmetatable(value)
    return type(mt) == 'table' and mt.__call ~= nil
end

-- The RUNNING core can report readiness when AeternaCore.fw.ready is callable and the call does not raise, whatever
-- it answers. An old core has no fw_ready export, so the wrapper raises. Returns reportable, ready.
local function bridgeCall(src)
    local fw = type(AeternaCore) == 'table' and AeternaCore.fw or nil
    if type(fw) ~= 'table' or not callable(fw.ready) then return false, false end
    return pcall(fw.ready, src)
end

-- True when the RUNNING core is the fixed one, even when the player is not ready: the readiness call answers at
-- all. A reward given on such a core marks revision 2, so a later repair never pays its money a second time.
local function bridgeFixed(src)
    return (bridgeCall(src))
end

local function hasReward(reward)
    if type(reward) ~= 'table' then return false end
    if type(reward.money) == 'table' then return true end
    return type(reward.items) == 'table' and #reward.items > 0
end

local function errOrUnknown(err)
    if type(err) == 'string' and err ~= '' then return err end
    return 'unknown'
end

local function addMoney(src, money, id)
    local reason = 'aeterna_firsthour:' .. FirsthourProgress.rewardKey(id)
    local ok, result, err = pcall(function()
        return AeternaCore.fw.money.add(src, money.account, money.amount, reason)
    end)
    if not ok then return false, tostring(result) end
    if result == true then return true end
    return false, errOrUnknown(err)
end

local function addItem(src, item)
    local ok, result, err = pcall(function()
        return AeternaCore.fw.item.add(src, item.name, item.count)
    end)
    if not ok then return false, tostring(result) end
    if result == true then return true end
    return false, errOrUnknown(err)
end

-- Pays part 0 (money) and then each item from part `from`. stillThere runs right before every bridge call; when it
-- fails nothing more is paid. Returns the first error and the first part not paid (nil when all were tried).
local function pay(src, id, reward, from, stillThere)
    local firstErr
    for i = from, type(reward.items) == 'table' and #reward.items or 0 do
        local part = reward.money
        if i > 0 then part = reward.items[i] end
        if type(part) == 'table' then
            if stillThere and not stillThere() then return firstErr, i end
            local ok, err
            if i == 0 then
                ok, err = addMoney(src, part, id)
            else
                ok, err = addItem(src, part)
            end
            if not ok and firstErr == nil then firstErr = err end
        end
    end
    return firstErr
end

-- Store the result of pay(): what was left unpaid is remembered in record.owed so repair can give it later.
local function close(record, id, firstErr, unpaid)
    if unpaid then
        record.owed = type(record.owed) == 'table' and record.owed or {}
        record.owed[FirsthourProgress.rewardKey(id)] = unpaid
        return FirsthourProgress.endReward(record, id, false, 'interrupted')
    end
    return FirsthourProgress.endReward(record, id, firstErr == nil, firstErr)
end

-- Returns 'given', 'failed:<err>' or the status already stored for this id (never pays twice).
function M.give(src, who, record, id, reward, save, stillThere)
    if not hasReward(reward) then return nil end
    local allowed, status, recovered = FirsthourProgress.beginReward(record, id, bridgeFixed(src))
    if not allowed then
        if recovered then
            warn('aeterna_firsthour: reward was interrupted; not retrying', { who = who, id = id })
            if type(save) == 'function' then save(who, record) end
        end
        return status
    end

    if type(save) == 'function' then save(who, record) end

    status = close(record, id, pay(src, id, reward, 0, stillThere))
    if type(save) == 'function' then save(who, record) end
    return status
end

-- True when this player can be paid by the running core right now: the core reports readiness and also answers
-- true. A caller that has nothing to pay still needs this answer before it acts.
function M.ready(src)
    local ok, ready = bridgeCall(src)
    return ok and ready == true
end

-- Repair a reward that failed only because the framework bridge was broken before the fix (§ Reward), or give what an
-- interrupted payment still owes. The former pays only the money part: items may already have been given with
-- ox_inventory, so they are never re-given.
function M.repair(src, who, record, id, reward, save, stillThere)
    if not M.ready(src) or type(reward) ~= 'table' or (stillThere and not stillThere()) then return nil end
    local key = FirsthourProgress.rewardKey(id)
    local from = type(record.owed) == 'table' and record.owed[key]
    local status
    if from and type(record.rewarded) == 'table' and record.rewarded[key] == 'failed:interrupted' then
        record.owed[key] = nil
        record.rewarded[key] = 'giving'
        if type(save) == 'function' then save(who, record) end
        status = close(record, id, pay(src, id, reward, from, stillThere))
    else
        if type(reward.money) ~= 'table' or not FirsthourProgress.beginRepair(record, id) then return nil end
        if type(save) == 'function' then save(who, record) end
        status = FirsthourProgress.endReward(record, id, addMoney(src, reward.money, id))
    end
    if type(save) == 'function' then save(who, record) end
    if status == 'given' then
        info('aeterna_firsthour: reward repaired', { who = who, id = id })
    end
    return status
end

return M

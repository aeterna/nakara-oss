-- aeterna_guard money limits (docs/specs/aeterna_guard.md § guard.money).
-- One pre-check hook on aeterna_core's fw money path, one ledger fed by aeterna_core:fw:moneyChanged,
-- and one audit record for a cap hit or an add over Config.money.perCall. Records go through
-- AeternaGuard.audit so they land in the same audit as every other check.

GuardMoney = GuardMoney or {}
local M = GuardMoney

local RESOURCE = tostring(GetCurrentResourceName() or '')
local MAX_LEDGER = 50
local DEFAULT_WINDOW_SEC = 600

-- src -> oldest-first entries { at, account, delta, reason, resource }.
local ledgers = {}

local function nowSeconds()
    if type(AeternaCore) == 'table' and type(AeternaCore.time) == 'table'
        and type(AeternaCore.time.now) == 'function' then
        local ok, value = pcall(AeternaCore.time.now)
        if ok and type(value) == 'number' then
            return value
        end
    end
    return os.time()
end

local function cleanText(value, maxLen)
    if type(value) ~= 'string' then
        return ''
    end
    if type(AeternaCore) == 'table' and type(AeternaCore.text) == 'table'
        and type(AeternaCore.text.clean) == 'function' then
        return AeternaCore.text.clean(value, maxLen)
    end
    value = value:gsub('[%c]', '')
    if #value > maxLen then
        value = value:sub(1, maxLen)
    end
    return value
end

local function warn(message, fields)
    if type(AeternaCore) == 'table' and type(AeternaCore.log) == 'table'
        and type(AeternaCore.log.warn) == 'function' then
        AeternaCore.log.warn(message, fields)
    end
end

local function moneyConfig()
    if type(Config) == 'table' and type(Config.money) == 'table' then
        return Config.money
    end
    return {}
end

-- perCall[account], perWindow[account], perWindow.windowSec with the shipped window as a fallback.
local function capsFor(account)
    local money = moneyConfig()
    local perCall = type(money.perCall) == 'table' and money.perCall or {}
    local perWindow = type(money.perWindow) == 'table' and money.perWindow or {}
    local callCap = tonumber(perCall[account])
    local windowCap = tonumber(perWindow[account])
    local windowSec = tonumber(perWindow.windowSec) or DEFAULT_WINDOW_SEC
    if windowSec <= 0 then
        windowSec = DEFAULT_WINDOW_SEC
    end
    return callCap, windowCap, windowSec
end

local function windowTotal(account, entries, windowSec, at)
    local total = 0
    if type(entries) ~= 'table' then
        return total
    end
    local cutoff = at - windowSec
    for i = 1, #entries do
        local entry = entries[i]
        if type(entry) == 'table' and entry.account == account then
            local delta = tonumber(entry.delta)
            local entryAt = tonumber(entry.at)
            -- A fake entry without `at` still counts; a real ledger entry is windowed.
            if delta and delta > 0 and (not entryAt or entryAt >= cutoff) then
                total = total + delta
            end
        end
    end
    return total
end

local function capDecision(account, entries, amount, at)
    local callCap, windowCap, windowSec = capsFor(account)
    if callCap and amount > callCap then
        return false, 'cap_call', { value = amount, limit = callCap }
    end
    local total = windowTotal(account, entries, windowSec, at) + amount
    if windowCap and total > windowCap then
        return false, 'cap_window', { value = total, limit = windowCap, windowMs = windowSec * 1000 }
    end
    return true
end

local function currentMode()
    if type(AeternaGuard) == 'table' and type(AeternaGuard.mode) == 'function' then
        local mode = AeternaGuard.mode('money')
        if mode == 'enforce' then
            return 'enforce'
        end
        return 'observe'
    end

    -- Same fallback as the library when it was not loaded: literal convar names only.
    local fallback = tostring(GetConvar('aeterna_guard_mode', 'observe'))
    if fallback ~= 'enforce' then
        fallback = 'observe'
    end
    local raw = tostring(GetConvar('aeterna_guard_mode_money', fallback))
    if raw ~= 'observe' and raw ~= 'enforce' then
        raw = fallback
    end
    return raw
end

local function finiteNumber(value)
    if type(value) ~= 'number' or value ~= value or value == math.huge or value == -math.huge then
        return nil
    end
    return value
end

local function recordMoney(src, action, detail, account, measure)
    local id = tonumber(src) or 0
    if type(AeternaGuard) == 'table' and type(AeternaGuard.audit) == 'function' then
        AeternaGuard.audit('money', id, detail, {
            action = action,
            subject = account,
            measure = measure,
        })
        return
    end

    -- The library is loaded first in this resource; this is only for a bare harness load.
    local record = {
        at = nowSeconds(),
        check = 'money',
        mode = currentMode(),
        action = action,
        src = math.floor(id),
        name = cleanText(GetPlayerName(id) or '', 32),
        resource = cleanText(RESOURCE, 64),
        subject = cleanText(account, 96),
        detail = cleanText(detail, 200),
    }
    if type(measure) == 'table' then
        record.value = finiteNumber(measure.value)
        record.limit = finiteNumber(measure.limit)
        record.windowMs = finiteNumber(measure.windowMs)
    end
    TriggerEvent('aeterna_guard:record', record)
end

local function liveEntries(list, at, windowSec)
    local cutoff = at - windowSec
    local kept = {}
    for i = 1, #list do
        local entry = list[i]
        local entryAt = tonumber(entry.at)
        if not entryAt or entryAt >= cutoff then
            kept[#kept + 1] = entry
        end
    end
    return kept
end

local function appendEntry(src, entry)
    local list = ledgers[src] or {}
    local _, _, windowSec = capsFor(entry.account)
    local kept = liveEntries(list, entry.at, windowSec)
    kept[#kept + 1] = entry
    while #kept > MAX_LEDGER do
        table.remove(kept, 1)
    end
    ledgers[src] = kept
end

local function onMoneyChanged(payload)
    if type(payload) ~= 'table' then
        return
    end
    local src = tonumber(payload.src)
    local delta = tonumber(payload.delta)
    if not src or not delta or delta == 0 then
        return
    end

    local account = cleanText(payload.account, 16)
    local resource = payload.resource
    if type(resource) ~= 'string' or resource == '' then
        resource = type(GetInvokingResource) == 'function' and GetInvokingResource() or ''
    end
    local entry = {
        at = nowSeconds(),
        account = account,
        delta = delta,
        reason = cleanText(payload.reason, 64),
        resource = cleanText(resource, 64),
    }
    appendEntry(src, entry)

    -- The move already happened: an add over perCall is recorded in every mode. The pre-check
    -- handles perCall and perWindow before the move; this covers the ledger's own view of it.
    if delta > 0 then
        local callCap = capsFor(account)
        if callCap and delta > callCap then
            recordMoney(src, 'recorded', 'cap_call', account, { value = delta, limit = callCap })
        end
    end
end

local function onPlayerDropped(reasonOrSrc)
    -- Real FiveM sets `source`; the fallback keeps the handler testable with an argument.
    local src = tonumber(source) or tonumber(reasonOrSrc)
    if src then
        ledgers[src] = nil
    end
end

-- The pure cap decision, also used by the aeterna_guard.money_caps self-test with a fake key and ledger.
-- `key` selects the account ('cash'/'bank' or a '...:cash' style fake key); entries may be an array or
-- a ledger map keyed by `key`. Returns true, or false plus 'cap_call' | 'cap_window'. No writes.
local function fakeEntries(key, entries)
    if type(entries) ~= 'table' then
        return {}
    end
    if type(key) == 'string' then
        local keyed = entries[key]
        if type(keyed) == 'table' and #keyed > 0 then
            return keyed
        end
    end
    return entries
end

local function accountFor(key, entries)
    if key == 'cash' or key == 'bank' then
        return key
    end
    if type(key) == 'string' then
        local suffix = key:match(':(%a+)$')
        if suffix == 'cash' or suffix == 'bank' then
            return suffix
        end
    end
    for i = #entries, 1, -1 do
        local entry = entries[i]
        if type(entry) == 'table' and (entry.account == 'cash' or entry.account == 'bank') then
            return entry.account
        end
    end
    return 'cash'
end

function M.capCheck(key, entries, amount)
    local list = fakeEntries(key, entries)
    local account = accountFor(key, list)
    local value = tonumber(amount)
    if not value or value <= 0 then
        return true
    end
    local allowed, err = capDecision(account, list, value, nowSeconds())
    return allowed, err
end

-- Newest-first copies, at most 50 regardless of the requested limit.
function M.ledger(src, limit)
    local id = tonumber(src)
    if not id then
        return {}
    end

    local max = tonumber(limit) or MAX_LEDGER
    max = math.floor(max)
    if max < 0 then
        max = 0
    elseif max > MAX_LEDGER then
        max = MAX_LEDGER
    end

    local list = ledgers[id] or {}
    local _, _, windowSec = capsFor('cash')
    list = liveEntries(list, nowSeconds(), windowSec)
    ledgers[id] = list

    local count = #list
    if max > count then
        max = count
    end

    local out = {}
    for i = count, count - max + 1, -1 do
        local entry = list[i]
        out[#out + 1] = {
            at = entry.at,
            account = entry.account,
            delta = entry.delta,
            reason = entry.reason,
            resource = entry.resource,
        }
    end
    return out
end

local function preCheck(first, second, third)
    local src, account, amount, op
    if type(first) == 'table' then
        src = first.src
        account = first.account
        amount = tonumber(first.amount) or tonumber(first.delta)
        op = first.op
    else
        src = first
        account = second
        amount = tonumber(third)
        if amount and amount < 0 then
            op = 'remove'
        else
            op = 'add'
        end
    end

    -- Removals are never capped, whatever the mode or amount.
    if op == 'remove' then
        return true
    end
    if type(account) ~= 'string' or account == '' then
        return true
    end
    src = tonumber(src) or 0
    amount = tonumber(amount)
    if not amount or amount <= 0 then
        return true
    end

    local at = nowSeconds()
    local entries = ledgers[src] or {}
    local allowed, err, measure = capDecision(account, entries, amount, at)
    if allowed then
        return true
    end

    local isBypassed, via
    if type(AeternaGuard) == 'table' and type(AeternaGuard.bypassed) == 'function' then
        isBypassed, via = AeternaGuard.bypassed(src, 'money')
    end
    if isBypassed then
        recordMoney(src, 'bypassed', tostring(err) .. ' via ' .. tostring(via), account, measure)
        return true
    end

    local mode = currentMode()
    recordMoney(src, mode == 'enforce' and 'blocked' or 'recorded', err, account, measure)
    if mode == 'enforce' then
        return false, err
    end
    return true
end

local function registerExport(name, fn)
    if exports ~= nil then
        exports(name, fn)
    end
end

registerExport('aeterna_money_check', function(...)
    return preCheck(...)
end)
registerExport('moneyLedger', function(src, limit)
    return M.ledger(src, limit)
end)

AddEventHandler('aeterna_core:fw:moneyChanged', onMoneyChanged)
AddEventHandler('playerDropped', onPlayerDropped)

-- Core keeps one pre-check hook. Inside aeterna_core it is AeternaCore.fw.setMoneyCheck; from this
-- resource (which loads @aeterna_core/import.lua) the same hook is registered through core's export,
-- with the export above as the function core calls.
local function installPreCheck()
    local fw = type(AeternaCore) == 'table' and AeternaCore.fw or nil
    if type(fw) == 'table' and type(fw.setMoneyCheck) == 'function' then
        local ok, registered = pcall(fw.setMoneyCheck, preCheck)
        if not ok then
            warn('aeterna_guard: money check registration failed', { err = tostring(registered) })
            return false
        end
        return registered ~= false
    end

    if exports ~= nil then
        local ok, registered = pcall(function()
            return exports.aeterna_core:fw_set_money_check(RESOURCE)
        end)
        if not ok then
            warn('aeterna_guard: money check registration failed', { err = tostring(registered) })
            return false
        end
        return registered == true
    end
    return false
end

M.hookRegistered = installPreCheck()

return M

-- @aeterna_guard/server/exempt.lua -- temporary staff exemptions (O2)
-- (docs/specs/aeterna_guard.md § Exemptions (O2)).

local DEFAULT_MAX_MS = 3600000
local MAX_EXEMPT_MS = 86400000
local MAX_LIST = 50
local MAX_REASON = 120

local VALID_CHECKS = {
    event = true, explosion = true, entity = true,
    entity_model = true, money = true, command = true,
}

local grants = {}

local function exemptConfig()
    local cfg = (type(Config) == 'table' and type(Config.exempt) == 'table') and Config.exempt or {}
    local maxMs = tonumber(cfg.maxMs)
    if not maxMs or maxMs < 1000 or maxMs > MAX_EXEMPT_MS or math.floor(maxMs) ~= maxMs then
        maxMs = DEFAULT_MAX_MS
    end
    return maxMs, type(cfg.resources) == 'table' and cfg.resources or {}
end

local function nowMs()
    if AeternaCore and AeternaCore.time and type(AeternaCore.time.now) == 'function' then
        return math.floor(AeternaCore.time.now() * 1000)
    end
    return math.floor(tonumber(GetGameTimer()) or 0)
end

local function callerAllowed(invoker, resources)
    if type(invoker) ~= 'string' or invoker == '' then
        return false
    end
    if invoker == 'aeterna_guard' or resources[invoker] == true then
        return true
    end
    for i = 1, #resources do
        if resources[i] == invoker then return true end
    end
    return false
end

local function callerName(invoker, staffSrc)
    if staffSrc ~= nil then
        local numeric = tonumber(staffSrc) or 0
        return numeric <= 0 and 'console' or (GetPlayerName(numeric) or tostring(numeric))
    end
    return (invoker == nil or invoker == '') and 'aeterna_guard' or invoker
end

local function deleteGrant(numSrc, check)
    local byPlayer = grants[numSrc]
    if not byPlayer then return end
    byPlayer[check] = nil
    if next(byPlayer) == nil then grants[numSrc] = nil end
end

local function recordAudit(src, check, detail)
    AeternaGuard.audit('exempt', src, detail, { action = 'recorded', subject = check })
end

local function validateTarget(invoker, src, check, internal)
    local maxMs, resources = exemptConfig()
    if internal ~= true and not callerAllowed(invoker, resources) then return nil, 'caller', maxMs end
    local numSrc = tonumber(src)
    if not numSrc or numSrc <= 0 or math.floor(numSrc) ~= numSrc or GetPlayerName(numSrc) == nil then
        return nil, 'src', maxMs
    end
    if type(check) ~= 'string' or not VALID_CHECKS[check] then return nil, 'check', maxMs end
    return numSrc, nil, maxMs
end

local function checkGrant(numSrc, check, now)
    local byPlayer = grants[numSrc]
    local entry = byPlayer and byPlayer[check]
    if not entry then return nil end
    if now >= entry.expiresAt then
        deleteGrant(numSrc, check)
        recordAudit(numSrc, check, 'expired')
        return nil
    end
    return entry
end

local function grant(invoker, src, check, ms, reason, staffSrc, internal)
    local numSrc, err, maxMs = validateTarget(invoker, src, check, internal)
    if not numSrc then return false, err end
    if type(ms) ~= 'number' or math.floor(ms) ~= ms or ms < 1000 or ms > maxMs then
        return false, 'ms'
    end
    local cleaned = type(reason) == 'string' and AeternaCore.text.clean(reason) or ''
    local len = utf8.len(cleaned)
    if cleaned == '' or not len or len > MAX_REASON then return false, 'reason' end

    local by = callerName(invoker, staffSrc)
    local expiresAt = nowMs() + ms
    grants[numSrc] = grants[numSrc] or {}
    grants[numSrc][check] = { expiresAt = expiresAt, reason = cleaned, by = by }
    recordAudit(numSrc, check, 'grant ' .. tostring(math.floor(ms / 1000)) .. 's by ' .. by .. ': ' .. cleaned)
    return true, expiresAt
end

local function revoke(invoker, src, check, staffSrc, internal)
    local numSrc, err = validateTarget(invoker, src, check, internal)
    if not numSrc then return false, err end
    if not checkGrant(numSrc, check, nowMs()) then return false end
    deleteGrant(numSrc, check)
    recordAudit(numSrc, check, 'removed by ' .. callerName(invoker, staffSrc))
    return true
end

local function listGrants(src)
    local now = nowMs()
    local filter = src ~= nil and tonumber(src) or nil
    local out = {}
    for numSrc, byPlayer in pairs(grants) do
        if filter == nil or numSrc == filter then
            local checks = {}
            for check in pairs(byPlayer) do checks[#checks + 1] = check end
            for i = 1, #checks do
                local entry = checkGrant(numSrc, checks[i], now)
                if entry and #out < MAX_LIST then
                    out[#out + 1] = {
                        src = numSrc, check = checks[i], expiresAt = entry.expiresAt,
                        reason = entry.reason, by = entry.by,
                    }
                end
            end
        end
    end
    return out
end

local function tell(src, message)
    local numeric = tonumber(src) or 0
    if numeric <= 0 then print(message) return end
    TriggerClientEvent('chat:addMessage', numeric, { args = { message } })
end

local function exemptCommand(src, args)
    if type(args) ~= 'table' or #args == 0 then
        tell(src, AeternaCore.t('guard.exempt.usage'))
        return
    end
    local target = tonumber(args[1])
    if #args == 1 then
        if not target or target <= 0 then tell(src, AeternaCore.t('guard.exempt.usage')) return end
        local items = listGrants(target)
        if #items == 0 then tell(src, AeternaCore.t('guard.exempt.empty', { src = target })) return end
        local now = nowMs()
        for i = 1, #items do
            local left = math.max(0, math.ceil((items[i].expiresAt - now) / 1000))
            tell(src, AeternaCore.t('guard.exempt.line', {
                check = items[i].check, seconds = left, by = items[i].by, reason = items[i].reason,
            }))
        end
        return
    end
    if #args >= 3 and args[3] == 'off' then
        local ok, err = revoke(nil, target, args[2], src, true)
        if ok then
            tell(src, AeternaCore.t('guard.exempt.removed', { src = target, check = args[2] }))
        elseif err then
            tell(src, AeternaCore.t('guard.exempt.invalid', { err = err }))
        else
            tell(src, AeternaCore.t('guard.exempt.none', { src = target, check = args[2] }))
        end
        return
    end
    if #args >= 4 then
        local minutes = tonumber(args[3])
        local ms = minutes and math.floor(minutes * 60000) or nil
        local ok, result = grant(nil, target, args[2], ms, table.concat(args, ' ', 4), src, true)
        if ok then
            tell(src, AeternaCore.t('guard.exempt.granted', {
                src = target, check = args[2], seconds = math.floor(ms / 1000),
            }))
        else
            tell(src, AeternaCore.t('guard.exempt.invalid', { err = result }))
        end
        return
    end
    tell(src, AeternaCore.t('guard.exempt.usage'))
end

AeternaGuard.command('aeterna_guard_exempt', 'admin', exemptCommand)

AddEventHandler('playerDropped', function()
    local numeric = tonumber(source)
    if numeric then grants[numeric] = nil end
end)

exports('exempt', function(src, check, ms, reason)
    return grant(GetInvokingResource(), src, check, ms, reason)
end)

exports('isExempt', function(src, check)
    local numSrc = tonumber(src)
    if not numSrc or type(check) ~= 'string' then return false end
    return checkGrant(numSrc, check, nowMs()) ~= nil
end)

exports('exemptions', function(src)
    return listGrants(src)
end)

exports('unexempt', function(src, check)
    return revoke(GetInvokingResource(), src, check)
end)

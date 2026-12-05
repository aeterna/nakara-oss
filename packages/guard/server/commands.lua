-- @aeterna_guard/server/commands.lua -- admin and console commands plus the server exports
-- (docs/specs/aeterna_guard.md § Reading the audit, § Exports (server)).

local DEFAULT_LIST = 20
local MAX_LIST = 50

-- The library's denied line reaches a player through chat:addMessage and the console through print;
-- commands reply the same way without registering a net event.
local function tell(src, message)
    local numeric = tonumber(src) or 0
    if numeric <= 0 then
        print(message)
        return
    end
    TriggerClientEvent('chat:addMessage', numeric, { args = { message } })
end

local function listArgs(args)
    local n = DEFAULT_LIST
    local check
    if type(args) == 'table' then
        local parsed = tonumber(args[1])
        if parsed ~= nil then
            n = math.floor(parsed)
        end
        if type(args[2]) == 'string' and args[2] ~= '' then
            check = args[2]
        end
    end
    if n < 1 then
        n = 1
    end
    if n > MAX_LIST then
        n = MAX_LIST
    end
    return n, check
end

local function status(src)
    local summary = GuardAudit.summary()
    local checks = {}
    for check in pairs(summary) do
        checks[#checks + 1] = check
    end
    table.sort(checks)

    if #checks == 0 then
        tell(src, AeternaCore.t('guard.audit.empty'))
        return
    end

    for i = 1, #checks do
        local check = checks[i]
        local entry = summary[check]
        tell(src, AeternaCore.t('guard.status.line', {
            check = check,
            mode = entry.mode,
            records = entry.lastHour or 0,
            last = entry.lastAt or 0,
        }))
    end
end

local function audit(src, args)
    local n, check = listArgs(args)
    local list = GuardAudit.list(n, check)

    for i = 1, #list do
        local record = list[i]
        tell(src, AeternaCore.t('guard.audit.line', {
            id = record.id,
            at = record.at,
            check = record.check,
            action = record.action,
            src = record.src,
            subject = record.subject,
            detail = record.detail,
        }))
    end
end

local function reload(src)
    -- config.lua limits cannot be re-read at runtime (load/loadfile are denied); this re-reads only mode convars.
    AeternaGuard.reloadModes()
    tell(src, AeternaCore.t('guard.reload.done'))
end

AeternaGuard.command('aeterna_guard_status', 'admin', status)
AeternaGuard.command('aeterna_guard_audit', 'admin', audit)
AeternaGuard.command('aeterna_guard_reload', 'console', reload)

exports('mode', function(check)
    return AeternaGuard.mode(check)
end)

exports('recent', function(n, check)
    return GuardAudit.list(n, check)
end)

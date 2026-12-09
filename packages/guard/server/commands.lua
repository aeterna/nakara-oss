-- @aeterna_guard/server/commands.lua -- admin and console commands plus the server exports
-- (docs/specs/aeterna_guard.md § Reading the audit, § Exports (server)).

local DEFAULT_LIST = 20
local MAX_LIST = 50

-- Checks with their own mode convar (lib/server.lua § Modes); watchdog and owner checks have none.
local MODE_CHECKS = {
    event = true,
    explosion = true,
    entity = true,
    entity_model = true,
    money = true,
    command = true,
}
local STATUS_CHECKS = { 'event', 'explosion', 'entity', 'entity_model', 'money', 'command', 'watchdog' }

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

local function statusChecks(summary)
    local seen = {}
    local checks = {}
    for i = 1, #STATUS_CHECKS do
        seen[STATUS_CHECKS[i]] = true
        checks[#checks + 1] = STATUS_CHECKS[i]
    end
    for check in pairs(summary) do
        if not seen[check] then
            seen[check] = true
            checks[#checks + 1] = check
        end
    end
    table.sort(checks)
    return checks
end

local function status(src)
    local summary = GuardAudit.summary()
    local checks = statusChecks(summary)

    for i = 1, #checks do
        local check = checks[i]
        local entry = summary[check]
        local mode
        if MODE_CHECKS[check] then
            mode = AeternaGuard.mode(check)
        else
            mode = (entry and entry.mode) or 'observe'
        end
        tell(src, AeternaCore.t('guard.status.line', {
            check = check,
            mode = mode,
            records = (entry and entry.lastHour) or 0,
            last = (entry and entry.lastAt) or '-',
        }))
    end
end

local function audit(src, args)
    local n, check = listArgs(args)
    local list = GuardAudit.list(n, check)

    if #list == 0 then
        tell(src, AeternaCore.t('guard.audit.empty'))
        return
    end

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

local RESOURCE = GetCurrentResourceName()
local ALLOW, LINK, LINKOF, SALT = 'aeterna_gate:allow:v1:', 'aeterna_gate:link:v1:', 'aeterna_gate:linkof:v1:', 'aeterna_gate:salt:v1'
local function now() return AeternaCore.time.now() end
local function get(key)
    local raw = GetResourceKvpString(key)
    if type(raw) ~= 'string' or raw == '' then return nil end
    local ok, value = pcall(json.decode, raw)
    return ok and value or nil
end
local function put(key, value) SetResourceKvp(key, json.encode(value)) end
local function crypto(name, ...)
    local ok, value = pcall(function(...) return exports[RESOURCE][name](exports[RESOURCE], ...) end, ...)
    return ok and value or nil
end
local function salt()
    local value = GetResourceKvpString(SALT)
    if type(value) == 'string' and #value == 64 then return value end
    value = crypto('gateRandomHex', 32)
    if value then SetResourceKvp(SALT, value) end
    return value
end
local function isApproved(identifier) return get(ALLOW .. identifier) ~= nil end
local function approvedFor(src)
    local ids = GetPlayerIdentifiers(src) or {}
    for _, kind in ipairs(Config.identifiers) do
        for _, identifier in ipairs(ids) do
            if identifier:sub(1, #kind + 1) == kind .. ':' and isApproved(identifier) then return identifier end
        end
    end
    return nil
end
local function dropIfOnline(identifier)
    if Config.revokeDropsOnline ~= true then return end
    for _, raw in ipairs(GetPlayers()) do
        local src, touched, still = tonumber(raw), false, false
        for _, current in ipairs(GetPlayerIdentifiers(src) or {}) do
            touched = touched or current == identifier
            still = still or isApproved(current)
        end
        if touched and not still then DropPlayer(src, AeternaCore.t('gate.revoked_online')) end
    end
end
local function store(identifier, by)
    if not isApproved(identifier) and type(StartFindKvp) == 'function' then
        local count, handle = 0, StartFindKvp(ALLOW .. '*')
        while FindKvp(handle) do count = count + 1 end
        EndFindKvp(handle)
        if count >= Config.maxApproved then return false, 'full' end
    end
    local at = now()
    put(ALLOW .. identifier, { by = by, at = at })
    TriggerEvent('aeterna_gate:approved', { identifier = identifier, by = by, at = at })
    return true
end
local function approve(raw, by)
    local kind, identifier, value = GateLogic.identifier(raw)
    if not kind then return { ok = false, code = 'bad_identifier' } end
    if kind == 'link' then
        local record = get(LINK .. value)
        if not record or type(record.exp) ~= 'number' or record.exp < now() then return { ok = false, code = 'link_expired' } end
        local stored, err = store(record.license, by)
        if not stored then return { ok = false, code = err } end
        DeleteResourceKvp(LINK .. value)
        DeleteResourceKvp(LINKOF .. record.license)
        return { ok = true, code = 'done', data = { stored = 'license', identifier = record.license } }
    end
    local stored, err = store(identifier, by)
    if not stored then return { ok = false, code = err } end
    return { ok = true, code = 'done', data = { stored = kind, identifier = identifier } }
end
local function revoke(raw)
    local kind, identifier = GateLogic.identifier(raw)
    if not kind or kind == 'link' then return { ok = false, code = 'bad_identifier' } end
    local existed = isApproved(identifier)
    DeleteResourceKvp(ALLOW .. identifier)
    if existed then
        TriggerEvent('aeterna_gate:revoked', { identifier = identifier, at = now() })
        dropIfOnline(identifier)
    end
    return { ok = true, code = 'done', data = { removed = existed } }
end
local warned = {}
local function sendLink(code, license, name)
    local value = salt()
    local player = value and crypto('gateSha256', value .. ':' .. license) or nil
    local event = { { type = 'link_code', code = code, player = player, name = AeternaCore.text.cut(name or '', 32), at = now() } }
    local ok, result = pcall(function() return exports['nakara_tickets']:sendEvents('gate', event) end)
    if (not ok or not result or result.ok ~= true) and not warned[code] then
        warned[code] = true
        AeternaCore.log.warn('gate: could not send the link code to Tickets', { code = code })
    end
end
local function newCode(license, name, send)
    local existing = GetResourceKvpString(LINKOF .. license)
    if existing then
        local record = get(LINK .. existing)
        if record and record.license == license and type(record.exp) == 'number' and record.exp > now() then
            if send then sendLink(existing, license, name) end
            return existing
        end
        DeleteResourceKvp(LINKOF .. license)
    end
    local code = crypto('gateRandomCode', Config.linkCode.length, Config.linkCode.alphabet)
    if not code then return nil end
    put(LINK .. code, { license = license, name = AeternaCore.text.cut(name or '', 32), exp = now() + Config.linkCode.ttlHours * 3600 })
    SetResourceKvp(LINKOF .. license, code)
    if send then sendLink(code, license, name) end
    return code
end
local SWEEP_MS = 600000
local function sweep()
    local handle = StartFindKvp(LINK .. '*')
    if handle == nil or handle == -1 then return 0 end
    local removed = 0
    while true do
        local key = FindKvp(handle)
        if not key then break end
        local record = get(key)
        if not record or type(record.exp) ~= 'number' or record.exp < now() then
            DeleteResourceKvp(key)
            if record and type(record.license) == 'string'
                and GetResourceKvpString(LINKOF .. record.license) == key:sub(#LINK + 1) then
                DeleteResourceKvp(LINKOF .. record.license)
            end
            removed = removed + 1
        end
    end
    EndFindKvp(handle)
    return removed
end
CreateThread(function()
    while true do
        Wait(SWEEP_MS)
        local ok, err = pcall(sweep)
        if not ok then AeternaCore.log.warn('gate: link code sweep failed', { err = tostring(err) }) end
    end
end)
local warnedUrl = false
local function applyUrl()
    local url = GetConvar('aeterna_gate_apply_url', '')
    if type(url) == 'string' and url:sub(1, 8) == 'https://' and #url <= 512 then return url end
    if not warnedUrl then
        warnedUrl = true
        AeternaCore.log.warn('gate: aeterna_gate_apply_url must start with https://; the screen shows no link')
    end
    return ''
end
local function check(src, name)
    src = tonumber(src) or 0
    local byKind = {}
    for _, identifier in ipairs(GetPlayerIdentifiers(src) or {}) do
        local kind = identifier:match('^([^:]+):')
        if kind then byKind[kind] = identifier end
    end
    local license = byKind['license']
    if license and not AeternaCore.rateLimit(license, 'connect', Config.reconnect.max, Config.reconnect.windowSeconds * 1000) then
        return AeternaCore.t('gate.error.slow')
    end
    for _, kind in ipairs(Config.identifiers) do
        local identifier = byKind[kind]
        if identifier and isApproved(identifier) then return nil end
    end
    if src > 0 and AeternaCore.can(src, 'aeterna.gate.bypass') then return nil end
    local url = applyUrl()
    if byKind['discord'] or not license then return AeternaCore.t('gate.not_approved', { url = url }) end
    local code = newCode(license, name, true)
    if not code then return AeternaCore.t('gate.error.timeout') end
    return AeternaCore.t('gate.link_code', { code = GateLogic.code(code), url = url })
end
AddEventHandler('playerConnecting', function(name, setKickReason, deferrals)
    local src = source
    if GetConvar('aeterna_gate_enabled', 'false') ~= 'true' then return end
    local started = GetGameTimer()
    deferrals.defer()
    Wait(0)
    deferrals.update(AeternaCore.t('gate.checking'))
    local ok, message = pcall(check, src, name)
    if not ok then
        AeternaCore.log.warn('gate: connect check failed', { err = tostring(message) })
        message = AeternaCore.t('gate.error.timeout')
    end
    if GetGameTimer() - started > Config.deferTimeoutMs then message = AeternaCore.t('gate.error.timeout') end
    deferrals.done(message)
end)
local approveSchema = { type = 'table', fields = { identifier = { type = 'string', maxLen = 80, pattern = '^[%l]+:[%w%-]+$' } }, extra = false }
local function actionHandler(kind)
    return function(params)
        local ok, err, clean = AeternaCore.validate(params, approveSchema)
        if not ok then return { ok = false, code = 'bad_identifier', message = err } end
        return kind == 'revoke' and revoke(clean.identifier) or approve(clean.identifier, 'tickets')
    end
end
local function registerActions()
    pcall(function()
        exports['nakara_tickets']:registerAction('gate.approve', approveSchema, actionHandler('approve'))
        exports['nakara_tickets']:registerAction('gate.revoke', approveSchema, actionHandler('revoke'))
    end)
end
if GetResourceState('nakara_tickets') == 'started' then registerActions() end
AddEventHandler('onResourceStart', function(resource) if resource == 'nakara_tickets' then registerActions() end end)
RegisterCommand('aeterna_gate_approve', function(src, args)
    if not AeternaCore.can(src, 'aeterna.gate.admin') then print(AeternaCore.t('gate.admin.usage')) return end
    local result = approve(args[1], 'console')
    print(result.ok and AeternaCore.t('gate.admin.approved', { identifier = result.data.identifier }) or AeternaCore.t('gate.admin.bad_identifier'))
end, false)
RegisterCommand('aeterna_gate_revoke', function(src, args)
    if not AeternaCore.can(src, 'aeterna.gate.admin') then print(AeternaCore.t('gate.admin.usage')) return end
    local result = revoke(args[1])
    print(result.ok and AeternaCore.t('gate.admin.revoked', { identifier = args[1] }) or AeternaCore.t('gate.admin.bad_identifier'))
end, false)
RegisterCommand('aeterna_gate_check', function(src, args)
    if not AeternaCore.can(src, 'aeterna.gate.admin') then print(AeternaCore.t('gate.admin.usage')) return end
    local kind, identifier = GateLogic.identifier(args[1])
    local record = kind and get(ALLOW .. identifier) or nil
    print(AeternaCore.t('gate.admin.check', { identifier = identifier or tostring(args[1]), by = record and record.by or '-', at = record and record.at or '-' }))
end, false)
exports('isApproved', function(identifier)
    local _, full = GateLogic.identifier(identifier)
    return full ~= nil and isApproved(full)
end)
exports('approvedFor', function(src) return approvedFor(tonumber(src) or 0) end)
local tests = {}
tests[RESOURCE .. '.config'] = function()
    local link = Config.linkCode or {}
    local ok = type(Config.identifiers) == 'table' and (link.length or 0) >= 6 and (link.length or 0) <= 12
    return ok, ok and 'config ok' or 'config invalid'
end
tests[RESOURCE .. '.check_logic'] = function()
    local ok = GateLogic.identifier('discord:123456789012345678') == 'discord' and GateLogic.identifier('link:ABCD2345') == 'link'
        and GateLogic.code('abcd-2345') == 'ABCD-2345' and GateLogic.identifier('discord:has space') == nil
    return ok, ok and 'logic ok' or 'logic failed'
end
tests[RESOURCE .. '.kvp_roundtrip'] = function()
    local identifier = 'test:a'
    local ok = store(identifier, 'console') and isApproved(identifier)
    DeleteResourceKvp(ALLOW .. identifier)
    return ok and not isApproved(identifier), ok and 'restored' or 'roundtrip failed'
end
tests[RESOURCE .. '.link_code'] = function()
    local license, code = 'license:selftest', newCode('license:selftest', 'selftest', false)
    local record = code and get(LINK .. code)
    local ok = code ~= nil and record ~= nil and record.license == license
    if code then DeleteResourceKvp(LINK .. code) end
    DeleteResourceKvp(LINKOF .. license)
    return ok, ok and 'link ok' or 'link failed'
end
tests[RESOURCE .. '.actions_registered'] = function()
    local listed, actions = pcall(function() return exports['nakara_tickets']:listActions() end)
    local pairedOk, paired = pcall(function() return exports['nakara_tickets']:isPaired() end)
    local found = {}
    if listed and type(actions) == 'table' then for _, name in ipairs(actions) do found[name] = true end end
    local ok = found['gate.approve'] == true and found['gate.revoke'] == true
    return ok, ok and ('actions registered; paired=' .. tostring(pairedOk and paired or false)) or 'actions missing'
end
local function registerSelftests()
    local rows = {
        { RESOURCE .. '.config', { kind = 'headless' } }, { RESOURCE .. '.check_logic', { kind = 'headless' } },
        { RESOURCE .. '.kvp_roundtrip', { kind = 'mock' } }, { RESOURCE .. '.link_code', { kind = 'mock' } },
        { RESOURCE .. '.actions_registered', { kind = 'headless', skipWhen = { resources = { 'nakara_tickets' } } } },
    }
    for _, row in ipairs(rows) do TriggerEvent('aeterna_core:selftest:add', RESOURCE, row[1], row[2]) end
end
if GetResourceState('aeterna_core') == 'started' then registerSelftests() end
AddEventHandler('aeterna_core:hello', function() if GetInvokingResource() == 'aeterna_core' then registerSelftests() end end)
AddEventHandler('aeterna_core:selftest', function(runId, name)
    if GetInvokingResource() ~= 'aeterna_core' then return end
    local run = tests[name]
    if run then local ok, detail = run(); TriggerEvent('aeterna_core:selftest:report', RESOURCE, runId, name, ok, detail) end
end)

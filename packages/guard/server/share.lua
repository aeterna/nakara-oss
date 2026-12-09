-- @aeterna_guard/server/share.lua -- config/mode export and import (O7).

local PREFIX = 'aeterna-guard:1:'
local MAX_CODE_LEN = 8192
local MAX_EXEMPT_MS = 86400000
local MAX_CONTACT_CHARS = 120
local CHECKS = { 'event', 'explosion', 'entity', 'entity_model', 'money', 'command' }
local CHECK_SET = { event = true, explosion = true, entity = true, entity_model = true, money = true, command = true }
local TOP_KEYS = { modes = true, aeterna_guard_drop = true, config = true }
local CONFIG_KEYS = { event = true, explosion = true, entity = true, money = true, command = true, bypass = true, exempt = true, drop = true }

local function tell(src, message)
    local numeric = tonumber(src) or 0
    if numeric <= 0 then print(message) return end
    TriggerClientEvent('chat:addMessage', numeric, { args = { message } })
end

local function isFiniteNum(v, minVal)
    return type(v) == 'number' and v == v and v ~= math.huge and v ~= -math.huge and (not minVal or v >= minVal)
end

local function isFiniteInt(v, minVal, maxVal)
    return isFiniteNum(v, minVal) and math.floor(v) == v and (not maxVal or v <= maxVal)
end

local function unknownKey(tbl, allowed)
    for k in pairs(tbl) do if not allowed[k] then return tostring(k) end end
    return nil
end

local function isArray(tbl)
    if type(tbl) ~= 'table' then return false end
    local count = 0
    for k in pairs(tbl) do
        if not isFiniteInt(k, 1) then return false end
        count = count + 1
    end
    return count == #tbl
end

local function validRate(tbl, intWindow)
    if type(tbl) ~= 'table' or unknownKey(tbl, { max = true, windowMs = true }) then return false end
    if not isFiniteInt(tbl.max, 1) then return false end
    if intWindow then return isFiniteInt(tbl.windowMs, 1) end
    return isFiniteNum(tbl.windowMs) and tbl.windowMs > 0
end

local function sanitizeKey(key)
    return tostring(key):gsub('%c', '?'):sub(1, 64)
end

local function validSection(tbl, prefix, allowed)
    if type(tbl) ~= 'table' then return prefix end
    local bad = unknownKey(tbl, allowed)
    return bad and (prefix .. '.' .. bad) or nil
end

local function validateImport(data)
    local badTop = unknownKey(data, TOP_KEYS)
    if badTop then return badTop end
    if type(data.modes) ~= 'table' then return 'modes' end
    local badMode = unknownKey(data.modes, CHECK_SET)
    if badMode then return 'modes.' .. badMode end
    for i = 1, #CHECKS do
        local m = data.modes[CHECKS[i]]
        if m ~= 'observe' and m ~= 'enforce' then return 'modes.' .. CHECKS[i] end
    end
    if type(data.aeterna_guard_drop) ~= 'boolean' then return 'aeterna_guard_drop' end
    if type(data.config) ~= 'table' then return 'config' end
    local badCfg = unknownKey(data.config, CONFIG_KEYS)
    if badCfg then return 'config.' .. badCfg end

    local c = data.config
    local err = validSection(c.event, 'config.event', { defaultRate = true })
    if err then return err end
    if not validRate(c.event.defaultRate, true) then return 'config.event.defaultRate' end

    err = validSection(c.explosion, 'config.explosion', { perPlayer = true, blockTypes = true })
    if err then return err end
    if not validRate(c.explosion.perPlayer, true) then return 'config.explosion.perPlayer' end
    if not isArray(c.explosion.blockTypes) then return 'config.explosion.blockTypes' end
    for i = 1, #c.explosion.blockTypes do
        if not isFiniteInt(c.explosion.blockTypes[i], 0) then return 'config.explosion.blockTypes.' .. i end
    end

    err = validSection(c.entity, 'config.entity', { perPlayer = true, models = true, unlisted = true })
    if err then return err end
    if not validRate(c.entity.perPlayer, true) then return 'config.entity.perPlayer' end
    if type(c.entity.models) ~= 'table' then return 'config.entity.models' end
    for k, v in pairs(c.entity.models) do
        local validKey = (type(k) == 'string' and k ~= '' and (not k:match('^-?%d+$') or math.tointeger(tonumber(k)) ~= nil))
            or isFiniteInt(k)
        if not validKey or not (v == false or validRate(v, false)) then
            return 'config.entity.models.' .. tostring(k)
        end
    end
    if c.entity.unlisted ~= 'count' and c.entity.unlisted ~= 'record' then return 'config.entity.unlisted' end

    err = validSection(c.money, 'config.money', { perCall = true, perWindow = true })
    if err then return err end
    if type(c.money.perCall) ~= 'table' then return 'config.money.perCall' end
    for k, v in pairs(c.money.perCall) do
        if type(k) ~= 'string' or k == '' or not isFiniteNum(v, 0) then return 'config.money.perCall.' .. tostring(k) end
    end
    if type(c.money.perWindow) ~= 'table' then return 'config.money.perWindow' end
    if not isFiniteInt(c.money.perWindow.windowSec, 1) then return 'config.money.perWindow.windowSec' end
    for k, v in pairs(c.money.perWindow) do
        if type(k) ~= 'string' or k == '' or not isFiniteNum(v, 0) then return 'config.money.perWindow.' .. tostring(k) end
    end

    err = validSection(c.command, 'config.command', { defaultRate = true })
    if err then return err end
    if not validRate(c.command.defaultRate, true) then return 'config.command.defaultRate' end

    err = validSection(c.bypass, 'config.bypass', { groups = true })
    if err then return err end
    if type(c.bypass.groups) ~= 'table' then return 'config.bypass.groups' end
    for k, list in pairs(c.bypass.groups) do
        if type(k) ~= 'string' or k == '' or not isArray(list) then return 'config.bypass.groups.' .. tostring(k) end
        for i = 1, #list do
            if type(list[i]) ~= 'string' or list[i] == '' then return 'config.bypass.groups.' .. tostring(k) end
        end
    end

    err = validSection(c.exempt, 'config.exempt', { maxMs = true })
    if err then return err end
    if not isFiniteInt(c.exempt.maxMs, 1000, MAX_EXEMPT_MS) then return 'config.exempt.maxMs' end

    err = validSection(c.drop, 'config.drop', { contact = true })
    if err then return err end
    if type(c.drop.contact) ~= 'string' then return 'config.drop.contact' end
    if AeternaCore.text.len(c.drop.contact) > MAX_CONTACT_CHARS
        or AeternaCore.text.clean(c.drop.contact, MAX_CONTACT_CHARS) ~= c.drop.contact then
        return 'config.drop.contact'
    end
    return nil
end

local function luaVal(v)
    local t = type(v)
    if t == 'string' then return "'" .. v:gsub('\\', '\\\\'):gsub("'", "\\'"):gsub('[\r\n]', ' ') .. "'" end
    if t == 'number' then
        local i = math.tointeger(v)
        return i and tostring(i) or tostring(v)
    end
    if t == 'boolean' then return tostring(v) end
    if t ~= 'table' then return 'nil' end
    local parts = {}
    if isArray(v) then
        for i = 1, #v do parts[#parts + 1] = luaVal(v[i]) end
    else
        local keys = {}
        for k in pairs(v) do keys[#keys + 1] = k end
        table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
        for i = 1, #keys do
            local k = keys[i]
            local nk = (type(k) == 'string' and k:match('^-?%d+$')) and math.tointeger(tonumber(k)) or k
            local ks = (type(nk) == 'string' and nk:match('^[%a_][%w_]*$')) and nk or ('[' .. luaVal(nk) .. ']')
            parts[#parts + 1] = ks .. ' = ' .. luaVal(v[k])
        end
    end
    return '{ ' .. table.concat(parts, ', ') .. ' }'
end

local function exportCommand(src)
    local modes = {}
    for i = 1, #CHECKS do modes[CHECKS[i]] = AeternaGuard.mode(CHECKS[i]) end
    local cfg = type(Config) == 'table' and Config or {}
    local payload = {
        modes = modes,
        aeterna_guard_drop = tostring(GetConvar('aeterna_guard_drop', 'false')) == 'true',
        config = {
            event = { defaultRate = (cfg.event and cfg.event.defaultRate) or { max = 10, windowMs = 10000 } },
            explosion = {
                perPlayer = (cfg.explosion and cfg.explosion.perPlayer) or { max = 5, windowMs = 10000 },
                blockTypes = (cfg.explosion and cfg.explosion.blockTypes) or {},
            },
            entity = {
                perPlayer = (cfg.entity and cfg.entity.perPlayer) or { max = 30, windowMs = 10000 },
                models = (cfg.entity and cfg.entity.models) or {},
                unlisted = (cfg.entity and cfg.entity.unlisted) or 'count',
            },
            money = {
                perCall = (cfg.money and cfg.money.perCall) or {},
                perWindow = (cfg.money and cfg.money.perWindow) or { windowSec = 600 },
            },
            command = { defaultRate = (cfg.command and cfg.command.defaultRate) or { max = 5, windowMs = 10000 } },
            bypass = { groups = (cfg.bypass and cfg.bypass.groups) or {} },
            exempt = { maxMs = (cfg.exempt and cfg.exempt.maxMs) or 3600000 },
            drop = { contact = (cfg.drop and cfg.drop.contact) or '' },
        },
    }
    local ok, encoded = pcall(json.encode, payload)
    local b64 = ok and type(encoded) == 'string' and GuardB64.encode(encoded) or nil
    if not b64 then tell(src, AeternaCore.t('guard.export.failed')) return end
    local code = PREFIX .. b64
    if #code > MAX_CODE_LEN then tell(src, AeternaCore.t('guard.export.toolong')) return end
    tell(src, code)
end

local function importCommand(src, args)
    local code = type(args) == 'table' and type(args[1]) == 'string' and args[1]:match('^%s*(.-)%s*$') or ''
    if code == '' then tell(src, AeternaCore.t('guard.import.usage')) return end
    if #code > MAX_CODE_LEN then tell(src, AeternaCore.t('guard.import.bad', { key = 'code' })) return end
    if code:sub(1, #PREFIX) ~= PREFIX then tell(src, AeternaCore.t('guard.import.bad', { key = 'prefix' })) return end
    local raw = GuardB64.decode(code:sub(#PREFIX + 1))
    if not raw or raw == '' then tell(src, AeternaCore.t('guard.import.bad', { key = 'base64' })) return end
    local ok, data = pcall(json.decode, raw)
    if not ok or type(data) ~= 'table' then tell(src, AeternaCore.t('guard.import.bad', { key = 'json' })) return end
    local errKey = validateImport(data)
    if errKey then tell(src, AeternaCore.t('guard.import.bad', { key = sanitizeKey(errKey) })) return end

    tell(src, AeternaCore.t('guard.import.convars'))
    for i = 1, #CHECKS do
        local check = CHECKS[i]
        tell(src, 'set aeterna_guard_mode_' .. check .. ' "' .. data.modes[check] .. '"')
    end
    tell(src, 'set aeterna_guard_drop "' .. tostring(data.aeterna_guard_drop) .. '"')
    tell(src, AeternaCore.t('guard.import.config'))
    local c = data.config
    for _, line in ipairs({
        'Config.event.defaultRate = ' .. luaVal(c.event.defaultRate),
        'Config.explosion.perPlayer = ' .. luaVal(c.explosion.perPlayer),
        'Config.explosion.blockTypes = ' .. luaVal(c.explosion.blockTypes),
        'Config.entity.perPlayer = ' .. luaVal(c.entity.perPlayer),
        'Config.entity.models = ' .. luaVal(c.entity.models),
        'Config.entity.unlisted = ' .. luaVal(c.entity.unlisted),
        'Config.money.perCall = ' .. luaVal(c.money.perCall),
        'Config.money.perWindow = ' .. luaVal(c.money.perWindow),
        'Config.command.defaultRate = ' .. luaVal(c.command.defaultRate),
        'Config.bypass.groups = ' .. luaVal(c.bypass.groups),
        'Config.exempt.maxMs = ' .. luaVal(c.exempt.maxMs),
        'Config.drop.contact = ' .. luaVal(AeternaCore.text.clean(c.drop.contact, MAX_CONTACT_CHARS)),
    }) do tell(src, line) end
end

AeternaGuard.command('aeterna_guard_export', 'admin', exportCommand)
AeternaGuard.command('aeterna_guard_import', 'console', importCommand)

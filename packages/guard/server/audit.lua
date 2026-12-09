-- @aeterna_guard/server/audit.lua -- one audit for every Guard check (docs/specs/aeterna_guard.md § Audit).
-- The library and the guard resource's own checks write through the server-local event aeterna_guard:record;
-- this file gives each record an id, folds a repeat, logs it, fires aeterna_guard:violation and keeps the
-- last 200 records in resource KVP.

GuardAudit = {}

local KVP_KEY = 'aeterna_guard:audit:v1'
local KEEP_DEFAULT = 500
local KEEP_MIN = 50
local KEEP_MAX = 5000
local FOLD_SECONDS = 10
local PERSIST_COUNT = 200
local SAVE_MS = 60000
local LIST_DEFAULT = 20
local LIST_MAX = 50
local SUMMARY_SECONDS = 3600
local BASE36_DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz'

local records = {}
local counter = 0

local function base36(value)
    local n = math.floor(tonumber(value) or 0)
    if n <= 0 then
        return '0'
    end
    local out = {}
    while n > 0 do
        local digit = n % 36
        out[#out + 1] = BASE36_DIGITS:sub(digit + 1, digit + 1)
        n = math.floor(n / 36)
    end
    local text = {}
    for i = #out, 1, -1 do
        text[#text + 1] = out[i]
    end
    return table.concat(text)
end

local function decode36(value)
    if type(value) ~= 'string' or value == '' then
        return nil
    end
    local n = 0
    for i = 1, #value do
        local digit = BASE36_DIGITS:find(value:sub(i, i), 1, true)
        if not digit then
            return nil
        end
        n = n * 36 + (digit - 1)
    end
    return n
end

local function nextId()
    counter = counter + 1
    local id = 'g' .. base36(counter)
    if #id > 16 then
        id = id:sub(1, 16)
    end
    return id
end

local function keepLimit()
    local keep = math.floor(tonumber(GetConvarInt('aeterna_guard_audit_keep', KEEP_DEFAULT)) or KEEP_DEFAULT)
    if keep < KEEP_MIN then
        return KEEP_MIN
    end
    if keep > KEEP_MAX then
        return KEEP_MAX
    end
    return keep
end

local function now()
    local ok, value = pcall(function()
        return AeternaCore.time.now()
    end)
    if ok and type(value) == 'number' then
        return math.floor(value)
    end
    return 0
end

local function clean(value, maxLen)
    if type(value) ~= 'string' then
        return ''
    end
    if AeternaCore and AeternaCore.text and type(AeternaCore.text.clean) == 'function' then
        return AeternaCore.text.clean(value, maxLen)
    end
    return value:sub(1, maxLen)
end

local function copyRecord(record)
    local copy = {}
    for key, value in pairs(record) do
        copy[key] = value
    end
    return copy
end

local function finiteNumber(value)
    if type(value) ~= 'number' or value ~= value or value == math.huge or value == -math.huge then
        return nil
    end
    return value
end

-- Keep the loaded ids and continue the counter after the highest one, so a restart does not reuse an id.
local function normalize(raw, keepId)
    if type(raw) ~= 'table' then
        return nil
    end
    local check = clean(raw.check, 32)
    if check == '' or not check:match('^[%w_%-]+$') then
        return nil
    end
    if raw.mode ~= 'observe' and raw.mode ~= 'enforce' then
        return nil
    end
    if raw.action ~= 'recorded' and raw.action ~= 'blocked' and raw.action ~= 'dropped' and raw.action ~= 'bypassed' then
        return nil
    end
    local at = tonumber(raw.at)
    if not at then
        return nil
    end
    local id = nil
    if keepId and type(raw.id) == 'string' and #raw.id <= 16 and raw.id:match('^g[0-9a-z]+$') then
        id = raw.id
    end
    local record = {
        id = id or nextId(),
        at = math.floor(at),
        check = check,
        mode = raw.mode,
        action = raw.action,
        src = math.floor(tonumber(raw.src) or 0),
        name = clean(raw.name, 32),
        resource = clean(raw.resource, 64),
        subject = clean(raw.subject, 96),
        detail = clean(raw.detail, 200),
    }
    if type(raw.license) == 'string' and raw.license ~= '' then
        record.license = clean(raw.license, 64)
    end
    if type(raw.count) == 'number' and raw.count >= 1 then
        record.count = math.floor(raw.count)
    end
    record.value = finiteNumber(raw.value)
    record.limit = finiteNumber(raw.limit)
    record.windowMs = finiteNumber(raw.windowMs)
    return record
end

local function trim()
    local keep = keepLimit()
    while #records > keep do
        table.remove(records, 1)
    end
end

local function foldIndexOf(record)
    for i = #records, 1, -1 do
        local existing = records[i]
        if existing.check == record.check
            and existing.src == record.src
            and existing.subject == record.subject
            and existing.detail == record.detail then
            local delta = record.at - existing.at
            if delta >= 0 and delta <= FOLD_SECONDS then
                return i
            end
        end
    end
    return nil
end

local function logRecord(record)
    local message = ('audit %s %s'):format(record.check, record.action)
    local fields = {
        id = record.id,
        check = record.check,
        action = record.action,
        src = record.src,
        detail = record.detail,
    }
    if record.action == 'blocked' or record.action == 'dropped' then
        AeternaCore.log.warn(message, fields)
    else
        AeternaCore.log.info(message, fields)
    end
end

local function fireViolation(record)
    TriggerEvent('aeterna_guard:violation', {
        src = record.src,
        check = record.check,
        mode = record.mode,
        action = record.action,
        detail = record.detail,
        at = record.at,
    })
end

local function save()
    local first = #records - PERSIST_COUNT + 1
    if first < 1 then
        first = 1
    end
    local out = {}
    for i = first, #records do
        out[#out + 1] = copyRecord(records[i])
    end
    local ok, encoded = pcall(json.encode, out)
    if ok and type(encoded) == 'string' then
        SetResourceKvp(KVP_KEY, encoded)
    end
end

local function load()
    if type(GetResourceKvpString) ~= 'function' then
        return
    end
    local raw = GetResourceKvpString(KVP_KEY)
    if type(raw) ~= 'string' or raw == '' then
        return
    end
    local ok, decoded = pcall(json.decode, raw)
    if not ok or type(decoded) ~= 'table' then
        return
    end
    local loaded = {}
    for i = 1, #decoded do
        local record = normalize(decoded[i], true)
        if record then
            loaded[#loaded + 1] = record
        end
    end
    local highest = 0
    for i = 1, #loaded do
        local suffix = loaded[i].id:sub(2)
        local value = decode36(suffix)
        if value and value > highest then
            highest = value
        end
    end
    if highest > counter then
        counter = highest
    end
    local keep = keepLimit()
    local first = #loaded - keep + 1
    if first < 1 then
        first = 1
    end
    for i = first, #loaded do
        records[#records + 1] = loaded[i]
    end
end

local function currentMode(check, fallback)
    if type(AeternaGuard) == 'table' and type(AeternaGuard.mode) == 'function' then
        local ok, mode = pcall(AeternaGuard.mode, check)
        if ok and (mode == 'observe' or mode == 'enforce') then
            return mode
        end
    end
    return fallback
end

function GuardAudit.append(raw)
    local record = normalize(raw, false)
    if not record then
        return nil
    end
    local index = foldIndexOf(record)
    if index then
        local existing = records[index]
        existing.count = (existing.count or 1) + 1
        return existing.id
    end
    records[#records + 1] = record
    trim()
    logRecord(record)
    fireViolation(record)
    return record.id
end

function GuardAudit.bump(id, n)
    if type(id) ~= 'string' or id == '' then
        return false
    end
    if type(n) ~= 'number' or n ~= n or n == math.huge or n == -math.huge
        or math.floor(n) ~= n or n < 1 or n > 1000000 then
        return false
    end
    local current = now()
    for i = #records, 1, -1 do
        if records[i].id == id then
            local delta = current - records[i].at
            if delta < 0 or delta > FOLD_SECONDS then
                return false
            end
            records[i].count = (records[i].count or 1) + n
            return true
        end
    end
    return false
end

function GuardAudit.get(id)
    if type(id) ~= 'string' or id == '' then
        return nil
    end
    for i = #records, 1, -1 do
        if records[i].id == id then
            return copyRecord(records[i])
        end
    end
    return nil
end

AddEventHandler('aeterna_guard:record', function(raw)
    GuardAudit.append(raw)
end)

if exports ~= nil then
    exports('append', function(raw)
        return GuardAudit.append(raw)
    end)
    exports('bump', function(id, n)
        return GuardAudit.bump(id, n)
    end)
    exports('record', function(id)
        return GuardAudit.get(id)
    end)
end

function GuardAudit.list(n, check)
    local limit = tonumber(n)
    if limit == nil then
        limit = LIST_DEFAULT
    else
        limit = math.floor(limit)
    end
    if limit < 1 then
        limit = 1
    end
    if limit > LIST_MAX then
        limit = LIST_MAX
    end
    local filter = type(check) == 'string' and check or nil
    local out = {}
    for i = #records, 1, -1 do
        local record = records[i]
        if not filter or record.check == filter then
            out[#out + 1] = copyRecord(record)
            if #out >= limit then
                break
            end
        end
    end
    return out
end

function GuardAudit.summary()
    local current = now()
    local out = {}
    for i = 1, #records do
        local record = records[i]
        local entry = out[record.check]
        if not entry then
            entry = { mode = record.mode, lastHour = 0, lastAt = record.at }
            out[record.check] = entry
        end
        if record.at > entry.lastAt then
            entry.lastAt = record.at
        end
        if current - record.at <= SUMMARY_SECONDS then
            entry.lastHour = entry.lastHour + 1
        end
    end
    for check, entry in pairs(out) do
        entry.mode = currentMode(check, entry.mode)
    end
    return out
end

load()

CreateThread(function()
    while true do
        Wait(SAVE_MS)
        save()
    end
end)

AddEventHandler('onResourceStop', function(resource)
    if resource == GetCurrentResourceName() then
        save()
    end
end)

return GuardAudit

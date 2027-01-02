-- Standalone AeternaCore shim for guard-single.lua (the 7 helpers guard/lib/server.lua uses).

local textMod = AeternaCoreLogic.text
local validateMod = AeternaCoreLogic.validate
local limiter = AeternaCoreLogic.ratelimit.new(function() return GetGameTimer() end)

AeternaCore.text = { clean = textMod.clean }
AeternaCore.log = {
    warn = function(msg, fields)
        local line = '[guard] WARN ' .. tostring(msg or '')
        if type(fields) == 'table' then
            local keys = {}
            for k in pairs(fields) do keys[#keys + 1] = k end
            table.sort(keys, function(a, b) return tostring(a) < tostring(b) end)
            for i = 1, #keys do
                local k = keys[i]
                line = line .. ' ' .. tostring(k) .. '=' .. textMod.cut(tostring(fields[k]), 200)
            end
        end
        print(line)
    end,
}
AeternaCore.time = {
    now = function()
        if GetCloudTimeAsInt then return GetCloudTimeAsInt() end
        return os.time()
    end,
}

function AeternaCore.t(key)
    if key == nil then return '' end
    return tostring(key)
end

function AeternaCore.validate(value, schema)
    return validateMod.validate(value, schema)
end

function AeternaCore.rateLimit(src, key, max, windowMs)
    return limiter.check(src, key, max, windowMs)
end

function AeternaCore.can(src, action)
    if type(action) ~= 'string' or action:sub(1, 8) ~= 'aeterna.' or #action <= 8 then
        return false
    end
    local numSrc = tonumber(src)
    if numSrc == 0 then return true end
    if numSrc == nil or numSrc < 0 then return false end
    local ok, allowed = pcall(IsPlayerAceAllowed, src, action)
    if not ok then return false end
    return allowed == true or allowed == 1
end

local currentResource = textMod.clean(tostring(GetCurrentResourceName() or ''), 64)

local RECORD_WINDOW_SEC = 10
local RECORD_MAX_KEYS = 512
local recordWindows, overflowWindows = {}, {}
local recordKeyCount, lastRecordPruneAt = 0, nil

local function cleanField(value)
    local s = textMod.clean(value)
    while s:find('%^[0-9]') do s = s:gsub('%^[0-9]', '') end
    return s
end

local function dropRecordKeys(src)
    local target = cleanField(src)
    for k, entry in pairs(recordWindows) do
        if entry.src == target and entry.count == 0 then
            recordWindows[k] = nil
            recordKeyCount = recordKeyCount - 1
        end
    end
end

local function pruneExpiredRecords(now)
    for k, entry in pairs(recordWindows) do
        if not entry.timed and entry.count == 0 and (now - entry.at >= RECORD_WINDOW_SEC or now < entry.at) then
            recordWindows[k] = nil
            recordKeyCount = recordKeyCount - 1
        end
    end
end

local function openRecordWindow(store, storeKey, isPrimary, srcStr, head, now)
    local timed = type(SetTimeout) == 'function'
    local entry = { src = srcStr, head = head, at = now, count = 0, timed = timed }
    if isPrimary and store[storeKey] == nil then recordKeyCount = recordKeyCount + 1 end
    store[storeKey] = entry
    if timed then
        SetTimeout(RECORD_WINDOW_SEC * 1000, function()
            if store[storeKey] == entry then
                store[storeKey] = nil
                if isPrimary then recordKeyCount = recordKeyCount - 1 end
            end
            if entry.count > 0 then
                print(string.format('%s: repeated %d more times in 10 s', entry.head, entry.count))
                entry.count = 0
            end
        end)
    end
end

if type(AddEventHandler) == 'function' then
    if not IsDuplicityVersion or IsDuplicityVersion() then
        AddEventHandler('playerDropped', function()
            if source ~= nil then limiter.drop(source); dropRecordKeys(source) end
        end)
    end
    AddEventHandler('aeterna_guard:record', function(record)
        if type(record) ~= 'table' or record.resource ~= currentResource then return end
        local check, action, mode = cleanField(record.check), cleanField(record.action), cleanField(record.mode)
        local srcStr, subject, detail = cleanField(record.src or 0), cleanField(record.subject), cleanField(record.detail)
        local head = string.format('[guard] %s %s (%s) player %s %s', check, action, mode, srcStr, subject)
        local line = head .. ': ' .. detail
        if record.action == 'dropped' then print(line); return end
        local now = AeternaCore.time.now()
        local key = check .. '\0' .. action .. '\0' .. mode .. '\0' .. srcStr .. '\0' .. subject
        local store, storeKey, isPrimary = recordWindows, key, true
        local entry = recordWindows[key]
        if entry == nil and recordKeyCount >= RECORD_MAX_KEYS then
            if lastRecordPruneAt ~= now then lastRecordPruneAt = now; pruneExpiredRecords(now) end
            if recordKeyCount >= RECORD_MAX_KEYS then
                store, storeKey, isPrimary = overflowWindows, check, false
                entry = overflowWindows[check]
            end
        end
        if entry == nil then
            print(line)
            openRecordWindow(store, storeKey, isPrimary, srcStr, head, now)
            return
        end
        if entry.timed or (now - entry.at >= 0 and now - entry.at < RECORD_WINDOW_SEC) then
            entry.count = entry.count + 1
            return
        end
        local extra = entry.count
        print(extra > 0 and string.format('%s (%d more before this)', line, extra) or line)
        openRecordWindow(store, storeKey, isPrimary, srcStr, head, now)
    end)
end

return AeternaCore

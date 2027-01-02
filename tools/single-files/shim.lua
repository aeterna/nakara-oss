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

if type(AddEventHandler) == 'function' then
    if not IsDuplicityVersion or IsDuplicityVersion() then
        AddEventHandler('playerDropped', function()
            if source ~= nil then limiter.drop(source) end
        end)
    end
    AddEventHandler('aeterna_guard:record', function(record)
        if type(record) ~= 'table' or record.resource ~= currentResource then return end
        print(string.format(
            '[guard] %s %s (%s) player %s %s: %s',
            tostring(record.check or ''), tostring(record.action or ''),
            tostring(record.mode or ''), tostring(record.src or 0),
            tostring(record.subject or ''), tostring(record.detail or '')
        ))
    end)
end

return AeternaCore

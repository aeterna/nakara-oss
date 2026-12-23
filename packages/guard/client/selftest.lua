-- client/selftest.lua -- answers the aeterna_guard channel_targeted self-test. The server sends one ping
-- and one result line to the presser from selftestStarted; the client buffers both per runId and reports
-- 'pass' only when exactly one ping arrived and the server counted one target with a refused broadcast.

local TEST_NAME = 'aeterna_guard.channel_targeted'
local PING_MS = 5000
local BUFFER_MS = 60000

local buffered = {}

local function keyOf(runId)
    local kind = type(runId)
    if kind == 'string' or kind == 'number' then
        return tostring(runId)
    end
    return nil
end

local function prune(at)
    for key, entry in pairs(buffered) do
        if at - entry.at > BUFFER_MS then
            buffered[key] = nil
        end
    end
end

local function entryFor(key, at)
    local entry = buffered[key]
    if not entry then
        entry = { pings = 0, at = at }
        buffered[key] = entry
    end
    entry.at = at
    return entry
end

RegisterNetEvent('aeterna_guard:cl:selftestPing', function(runId, phase, info)
    local key = keyOf(runId)
    if not key then return end

    local at = GetGameTimer()
    prune(at)
    local entry = entryFor(key, at)
    if phase == 'ping' then
        entry.pings = entry.pings + 1
    elseif phase == 'result' and type(info) == 'table' then
        entry.result = info
    end
end)

local function detailOf(entry)
    local pings = entry and entry.pings or 0
    local result = entry and entry.result
    if type(result) ~= 'table' then
        return ('%d pings, no result'):format(pings)
    end
    return ('%d pings, sent=%s, refused=%s'):format(
        pings, tostring(result.sent), tostring(result.broadcastRefused))
end

AddEventHandler('aeterna_core:selftest', function(runId, name)
    if GetInvokingResource() ~= 'aeterna_core' then return end -- only core runs tests
    if name ~= TEST_NAME then return end
    local key = keyOf(runId)
    if not key then return end

    CreateThread(function()
        local deadline = GetGameTimer() + PING_MS
        while true do
            prune(GetGameTimer())
            local entry = buffered[key]
            if entry and type(entry.result) == 'table' then
                break
            end
            if GetGameTimer() >= deadline then
                break
            end
            Wait(50)
        end

        local entry = buffered[key]
        local result = entry and entry.result
        local pass = type(entry) == 'table'
            and entry.pings == 1
            and type(result) == 'table'
            and result.sent == 1
            and result.broadcastRefused == true
        local detail = detailOf(entry)
        buffered[key] = nil

        if pass then
            exports.aeterna_core:reportSelftest(runId, name, 'pass', detail)
        else
            exports.aeterna_core:reportSelftest(runId, name, 'fail', detail)
        end
    end)
end)

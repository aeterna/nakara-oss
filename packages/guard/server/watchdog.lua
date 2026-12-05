-- aeterna_guard integrity watchdog (docs/specs/aeterna_guard.md § Integrity watchdog).
-- Watches the configured resources for a stop and for a changed manifest file list. It records and warns
-- only: it never starts or stops a resource and never runs a console command.

GuardWatchdog = GuardWatchdog or {}
local M = GuardWatchdog

local KVP_NAME = 'watchdog'
local KVP_VERSION = 1
local METADATA = { 'client_script', 'server_script', 'shared_script', 'file', 'ui_page' }

-- One entry per resource: true while its current stop has already been warned about.
local stopped = {}

local function watchedResources()
    local config = Config and Config.watchdog
    local list = type(config) == 'table' and config.resources or nil
    if type(list) ~= 'table' then
        return {}
    end
    return list
end

-- Sorted, joined metadata list used as the manifest signature. Core has no SHA-256 helper, so the
-- sorted list itself is stored and compared (spec § Integrity watchdog).
local function manifestSignature(name)
    if type(GetNumResourceMetadata) ~= 'function' or type(GetResourceMetadata) ~= 'function' then
        return ''
    end
    local entries = {}
    for i = 1, #METADATA do
        local key = METADATA[i]
        local count = tonumber(GetNumResourceMetadata(name, key)) or 0
        for index = 0, count - 1 do
            local value = GetResourceMetadata(name, key, index)
            if type(value) == 'string' and value ~= '' then
                entries[#entries + 1] = key .. ':' .. value
            end
        end
    end
    table.sort(entries)
    return table.concat(entries, '\n')
end

function M.check()
    local resources = watchedResources()
    local stored = AeternaCore.kvp.get(KVP_NAME, KVP_VERSION, {})
    if type(stored) ~= 'table' then
        stored = {}
    end

    local wrote = false
    for i = 1, #resources do
        local name = resources[i]
        if type(name) == 'string' and name ~= '' then
            local state = type(GetResourceState) == 'function' and GetResourceState(name) or nil
            if state ~= 'started' then
                -- One warn per stop; a later start clears the flag below.
                if not stopped[name] then
                    stopped[name] = true
                    AeternaCore.log.warn('aeterna_guard: stopped ' .. name, { resource = name })
                    AeternaGuard.audit('watchdog', 0, 'stopped ' .. name, { subject = name })
                end
            else
                stopped[name] = false
            end

            -- A stopped resource may have no readable metadata; only baseline/compare when the
            -- signature is non-empty or the resource is running, so a stop never looks like a change.
            local signature = manifestSignature(name)
            local available = signature ~= '' or state == 'started'
            if available then
                if stored[name] == nil then
                    stored[name] = signature
                    wrote = true
                elseif stored[name] ~= signature then
                    stored[name] = signature
                    wrote = true
                    AeternaGuard.audit('watchdog', 0, 'manifest changed ' .. name, { subject = name })
                end
            end
        end
    end

    if wrote then
        AeternaCore.kvp.set(KVP_NAME, KVP_VERSION, stored)
    end
    return nil
end

local function intervalMs()
    local config = Config and Config.watchdog
    local seconds = type(config) == 'table' and tonumber(config.intervalSec) or nil
    if not seconds or seconds < 1 then
        seconds = 60
    end
    return math.floor(seconds * 1000)
end

AddEventHandler('onResourceStart', function()
    M.check()
end)

AddEventHandler('onResourceStop', function()
    M.check()
end)

CreateThread(function()
    while true do
        Wait(intervalMs())
        M.check()
    end
end)

return M

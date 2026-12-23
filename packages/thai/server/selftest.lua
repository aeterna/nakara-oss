-- server/selftest.lua -- registers the aeterna_thai server self-tests with aeterna_core and answers
-- the headless `files` row (docs/specs/aeterna_thai.md § Self-tests (0.3)). aeterna_core is an
-- optional edge, so registration and reports use its local events, not an export.

local RESOURCE = GetCurrentResourceName()
local PREFIX = 'aeterna_thai.'
local FILES_NAME = PREFIX .. 'files'

local FILES = {
    'html/thai.css',
    'html/fonts/OFL.txt',
    'html/thai/words.js',
    'html/thai/break.js',
}

local function coreStarted()
    return GetResourceState('aeterna_core') == 'started'
end

-- Register only while core is started, and never let a core error stop this resource.
local function registerSelftests()
    if not coreStarted() then return end
    pcall(function()
        TriggerEvent('aeterna_core:selftest:add', RESOURCE, FILES_NAME, {
            kind = 'headless',
            players = 1,
            destructive = false,
        })
    end)
end

registerSelftests()

AddEventHandler('aeterna_core:hello', function()
    if GetInvokingResource() == 'aeterna_core' then registerSelftests() end
end)

local function checkFiles()
    for _, path in ipairs(FILES) do
        local body = LoadResourceFile(RESOURCE, path)
        if type(body) ~= 'string' or body == '' then
            return false, 'missing: ' .. path
        end
    end
    return true, ('files=%d'):format(#FILES)
end

AddEventHandler('aeterna_core:selftest', function(runId, name)
    if GetInvokingResource() ~= 'aeterna_core' then return end
    if name ~= FILES_NAME or not coreStarted() then return end
    local ok, detail = checkFiles()
    pcall(function()
        TriggerEvent('aeterna_core:selftest:report', RESOURCE, runId, name, ok == true, detail)
    end)
end)

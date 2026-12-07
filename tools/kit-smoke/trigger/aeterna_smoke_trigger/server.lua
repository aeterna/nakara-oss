-- aeterna_smoke_trigger server: every 2 s reads trigger.txt of its own resource and runs the testkit's
-- console command once per new id. Test-server only (tools/kit-smoke); the only command it can ever run
-- is the literal below, whatever the file says.

local RESOURCE = GetCurrentResourceName()
local COMMAND = 'aeterna_testkit_run'
local seen = {}

local function validId(id)
    return type(id) == 'string' and id:match('^%w[%w%-]*$') ~= nil
end

CreateThread(function()
    while true do
        Wait(2000)
        local raw = LoadResourceFile(RESOURCE, 'trigger.txt')
        if type(raw) == 'string' then
            for id in raw:gmatch('[^%s]+') do
                if validId(id) and not seen[id] then
                    seen[id] = true
                    ExecuteCommand(COMMAND)
                    print(('[aeterna_smoke_trigger] %s run'):format(id))
                end
            end
        end
    end
end)

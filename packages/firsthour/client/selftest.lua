-- client/selftest.lua -- drives the corner tracker for the eye self-test
-- (docs/specs/aeterna_firsthour.md § Self-tests). It never touches the presser's progress record.

local NAME = 'aeterna_firsthour.tracker'

local function sendUi(msg)
    if type(SendNUIMessage) == 'function' then
        SendNUIMessage(msg)
    end
end

AddEventHandler('aeterna_core:selftest', function(runId, name)
    if GetInvokingResource() ~= 'aeterna_core' then return end -- only core runs tests
    if name ~= NAME then return end
    if Config and Config.tracker == 'off' then
        exports.aeterna_core:reportSelftest(runId, name, 'skip', 'tracker off')
        return
    end

    CreateThread(function()
        sendUi({ type = 'tracker:show', index = 1, total = 2, title = 'Self-test step 1 of 2', hint = 'Self-test hint' })
        Wait(2000)
        sendUi({ type = 'tracker:show', index = 2, total = 2, title = 'Self-test step 2 of 2', hint = 'Self-test hint' })
        Wait(2000)
        sendUi({ type = 'tracker:done', finished = true })
        exports.aeterna_core:reportSelftest(runId, name, 'ready')
    end)
end)

AddEventHandler('aeterna_core:selftestEnd', function(runId, name)
    if GetInvokingResource() ~= 'aeterna_core' then return end -- only core runs tests
    if name ~= NAME then return end
    sendUi({ type = 'tracker:hide' })
end)

-- reward_give is driven by the server; the presser's client only relays the result it is sent.
RegisterNetEvent('aeterna_firsthour:cl:selftestReward', function(runId, name, state, detail)
    if name ~= 'aeterna_firsthour.reward_give' then return end
    if state ~= 'pass' and state ~= 'fail' and state ~= 'skip' then return end
    exports.aeterna_core:reportSelftest(runId, name, state, detail)
end)

-- Dev-only red-team client for tools/guard-redteam. Never shipped: release zips are built only from packages/<name>.
-- The server-side aeterna_guard_demo resource owns the guarded event and the mod-tier command.

local FLOOD_CALLS = 15

local function sent(name)
    print(('[aeterna_guard_redteam] %s sent'):format(name))
end

local function fire(payload)
    TriggerServerEvent('aeterna_guard_demo:sv:action', payload)
end

local function runFar()
    fire({ amount = 5 })
    sent('far')
end

local function runAll()
    fire({ amount = 5 })
    sent('valid')

    fire({ amount = 'wrong-type' })
    sent('wrong_type')

    fire({ amount = 5, blob = string.rep('A', 4096) })
    sent('oversized_payload')

    fire({})
    sent('missing_field')

    for _ = 1, FLOOD_CALLS do
        fire({ amount = 5 })
    end
    sent('flood_15')

    ExecuteCommand('aeterna_guard_demo_mod')
    sent('mod_command_without_ace')
end

RegisterCommand('aeterna_guard_redteam', function(_, args)
    if args and args[1] == 'far' then
        runFar()
        return
    end
    runAll()
end, false)

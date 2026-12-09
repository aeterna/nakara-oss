-- Dev-only benchmark harness for aeterna_guard. Never shipped: release zips are built only from packages/<name>.

local PREFIX = '[aeterna_guard_bench] '
local BASE_PLAYER_ID = 60000

local SCHEMA = {
    type = 'table',
    fields = {
        amount = { type = 'number', integer = true, min = 1, max = 10 },
        note = { type = 'string', maxLen = 32 },
    },
    extra = false,
}

local PAYLOAD = { amount = 5, note = 'bench' }

local busy = false
local runCounter = 0

local function log(msg)
    print(PREFIX .. msg)
end

local function buildWrappers(count, rateOpts, onHandle)
    runCounter = runCounter + 1
    local eventName = ('aeterna_guard_bench:run:%d'):format(runCounter)
    local wrappers = {}
    for i = 1, count do
        wrappers[i] = AeternaGuard._selftestEvent(
            eventName,
            SCHEMA,
            { rate = rateOpts },
            onHandle,
            { src = BASE_PLAYER_ID + i, mode = 'observe' }
        )
    end
    return wrappers
end

RegisterCommand('aeterna_guard_bench', function(source, args)
    if source ~= 0 then return end
    if busy then
        log('busy')
        return
    end

    local opts, badKey = GuardBenchLogic.parseRun(args)
    if not opts then
        log(('invalid %s (usage: aeterna_guard_bench <players 1-128> <seconds 5-300> <perSecond 1-50> <pass|flood>)'):format(badKey))
        return
    end

    busy = true
    log(GuardBenchLogic.startLine(opts))

    local handled = 0
    local wrappers = buildWrappers(opts.players, GuardBenchLogic.rateFor(opts.scenario, opts.perSecond), function()
        handled = handled + 1
    end)

    CreateThread(function()
        local ok, err = pcall(function()
            local totalTicks = opts.seconds * 20
            local ticker = GuardBenchLogic.newTicker(opts.players, opts.perSecond)
            local playerIdx = 0
            local calls, cpuMs, worstTickMs = 0, 0, 0

            for _ = 1, totalTicks do
                Wait(50)
                local n = ticker:next()
                local t0 = os.clock()
                for _ = 1, n do
                    playerIdx = GuardBenchLogic.nextPlayer(playerIdx, opts.players)
                    wrappers[playerIdx](PAYLOAD)
                end
                local tickMs = (os.clock() - t0) * 1000
                calls = calls + n
                cpuMs = cpuMs + tickMs
                if tickMs > worstTickMs then
                    worstTickMs = tickMs
                end
            end

            log(GuardBenchLogic.resultLine({
                players = opts.players,
                seconds = opts.seconds,
                perSecond = opts.perSecond,
                scenario = opts.scenario,
                calls = calls,
                handled = handled,
                cpuMs = cpuMs,
                worstTickMs = worstTickMs,
                ticks = totalTicks,
            }))
        end)
        busy = false
        if not ok then
            log('error: ' .. tostring(err))
        end
    end)
end, false)

RegisterCommand('aeterna_guard_bench_micro', function(source, args)
    if source ~= 0 then return end
    if busy then
        log('busy')
        return
    end

    local calls, badKey = GuardBenchLogic.parseMicro(args)
    if not calls then
        log(('invalid %s (usage: aeterna_guard_bench_micro <calls 1000-1000000>)'):format(badKey))
        return
    end

    busy = true
    local wrappers = buildWrappers(1, GuardBenchLogic.rateFor('pass', calls), function() end)
    local wrapper = wrappers[1]

    local ok, err = pcall(function()
        local t0 = os.clock()
        for _ = 1, calls do
            wrapper(PAYLOAD)
        end
        local cpuMs = (os.clock() - t0) * 1000
        log(GuardBenchLogic.microLine(calls, cpuMs))
    end)
    busy = false
    if not ok then
        log('error: ' .. tostring(err))
    end
end, false)

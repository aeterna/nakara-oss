-- Pure Lua logic for aeterna_guard_bench (no FiveM natives).
GuardBenchLogic = {}

local TICKS_PER_SEC = 20

local function parseIntRange(raw, minVal, maxVal)
    local n = tonumber(raw)
    if not n or n % 1 ~= 0 or not (n >= minVal and n <= maxVal) then
        return nil
    end
    return n
end

function GuardBenchLogic.parseRun(args)
    if type(args) ~= 'table' then
        return nil, 'players'
    end
    local players = parseIntRange(args[1], 1, 128)
    if not players then return nil, 'players' end
    local seconds = parseIntRange(args[2], 5, 300)
    if not seconds then return nil, 'seconds' end
    local perSecond = parseIntRange(args[3], 1, 50)
    if not perSecond then return nil, 'perSecond' end
    local scenario = args[4]
    if scenario ~= 'pass' and scenario ~= 'flood' then
        return nil, 'scenario'
    end
    return {
        players = players,
        seconds = seconds,
        perSecond = perSecond,
        scenario = scenario,
    }
end

function GuardBenchLogic.parseMicro(args)
    if type(args) ~= 'table' then
        return nil, 'calls'
    end
    local calls = parseIntRange(args[1], 1000, 1000000)
    if not calls then return nil, 'calls' end
    return calls
end

function GuardBenchLogic.rateFor(scenario, perSecond)
    if scenario == 'flood' then
        return { max = 1, windowMs = 60000 }
    end
    return { max = perSecond * 2, windowMs = 1000 }
end

function GuardBenchLogic.newTicker(players, perSecond)
    local rate = players * perSecond
    local carry = 0
    return {
        next = function()
            carry = carry + rate
            local count = math.floor(carry / TICKS_PER_SEC)
            carry = carry - count * TICKS_PER_SEC
            return count
        end,
    }
end

function GuardBenchLogic.nextPlayer(idx, players)
    return (idx % players) + 1
end

function GuardBenchLogic.startLine(opts)
    return ('start players=%d seconds=%d perSecond=%d scenario=%s'):format(
        opts.players,
        opts.seconds,
        opts.perSecond,
        opts.scenario
    )
end

function GuardBenchLogic.resultLine(stats)
    local msPerSec = stats.seconds > 0 and (stats.cpuMs / stats.seconds) or 0
    local usPerCall = stats.calls > 0 and (stats.cpuMs * 1000 / stats.calls) or 0
    return ('result players=%d perSecond=%d scenario=%s calls=%d handled=%d cpu_ms=%.3f ms_per_s=%.3f us_per_call=%.3f worst_tick_ms=%.3f ticks=%d'):format(
        stats.players,
        stats.perSecond,
        stats.scenario,
        stats.calls,
        stats.handled,
        stats.cpuMs,
        msPerSec,
        usPerCall,
        stats.worstTickMs,
        stats.ticks
    )
end

function GuardBenchLogic.microLine(calls, cpuMs)
    local usPerCall = calls > 0 and (cpuMs * 1000 / calls) or 0
    return ('micro calls=%d cpu_ms=%.3f us_per_call=%.3f'):format(calls, cpuMs, usPerCall)
end

return GuardBenchLogic

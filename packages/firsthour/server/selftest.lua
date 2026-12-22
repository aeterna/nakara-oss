-- server/selftest.lua -- registers the aeterna_firsthour server self-tests with aeterna_core and
-- answers the headless/mock rows (docs/specs/aeterna_firsthour.md § Self-tests (0.3)).

local PREFIX = 'aeterna_firsthour.'

local REGISTRATIONS = {
    { name = 'config', kind = 'headless' },
    { name = 'step_logic', kind = 'headless' },
    { name = 'progress_store', kind = 'mock' },
    { name = 'fw_reachable', kind = 'headless' },
    {
        name = 'tracker',
        kind = 'eye',
        timeout = 60000,
        expect = 'A small card in the corner shows "Self-test step 1 of 2" with a hint line; '
            .. 'after 2 s it changes to "2 of 2", then shows "Finished"',
    },
    {
        name = 'reward_give',
        kind = 'ped',
        destructive = true,
        timeout = 15000,
    },
}

for _, row in ipairs(REGISTRATIONS) do
    exports.aeterna_core:addSelftest(row.name, {
        kind = row.kind,
        players = 1,
        destructive = row.destructive or false,
        expect = row.expect,
        timeout = row.timeout,
    })
end

-- Deep equality for the plain record tables the store round-trips.
local function same(a, b)
    if a == b then return true end
    if type(a) ~= 'table' or type(b) ~= 'table' then return false end
    for k, v in pairs(a) do
        if not same(v, b[k]) then return false end
    end
    for k in pairs(b) do
        if a[k] == nil then return false end
    end
    return true
end

local function shortName(name)
    if type(name) ~= 'string' or name:sub(1, #PREFIX) ~= PREFIX then
        return nil
    end
    local short = name:sub(#PREFIX + 1)
    return short ~= '' and short or nil
end

local SERVER_TESTS = {
    config = function()
        local source = type(Config) == 'table' and Config or {}
        local ok, err = FirsthourLogic.validateConfig({
            steps = source.steps,
            reward = source.reward,
        }, tonumber(source.maxRewardMoney) or 0)
        if not ok then
            return false, 'config: ' .. tostring(err)
        end
        return true, ('steps=%d'):format(#source.steps)
    end,

    step_logic = function()
        local steps = {
            { id = 'a', title = 'Self-test A', kind = 'command', args = { command = FirsthourLogic.OWN_COMMAND } },
            { id = 'b', title = 'Self-test B', kind = 'event', args = { name = 'selftest_step' } },
        }
        local record = FirsthourProgress.create(100, steps)
        if record.step ~= 1 or record.stepId ~= 'a' then
            return false, 'start: wrong'
        end
        local advanced, first = FirsthourProgress.advance(record, steps, 200)
        if not advanced or first.finished or record.step ~= 2 or record.stepId ~= 'b' or record.done[1] ~= 'a' then
            return false, 'a -> b: wrong'
        end
        if not FirsthourLogic.checkComplete(record, steps, 'b') then
            return false, 'b: not the current event'
        end
        local finished, last = FirsthourProgress.advance(record, steps, 300)
        if not finished or not last.finished or record.state ~= 'done' or record.done[2] ~= 'b' then
            return false, 'b -> done: wrong'
        end
        return true, 'a -> b -> done'
    end,

    progress_store = function()
        local who = 'test:a'
        local steps = { { id = 'a', title = 'Self-test A', kind = 'time', args = { seconds = 10 } } }
        local record = FirsthourProgress.create(100, steps)
        record.done = { 'a' }
        local passed, detail, extra = false, 'save failed', { restored = false }
        if FirsthourStore.save(who, record) then
            local loaded = FirsthourStore.load(who)
            if same(loaded, record) then
                FirsthourStore.delete(who)
                if FirsthourStore.load(who) == nil then
                    passed, detail, extra = true, 'saved, loaded, deleted', { restored = true }
                else
                    detail = 'delete failed'
                end
            else
                detail = 'load mismatch'
            end
        end
        -- Always leave no trace, even when a step above failed.
        FirsthourStore.delete(who)
        return passed, detail, extra
    end,

    fw_reachable = function()
        local core = AeternaCore
        if type(core) ~= 'table' or type(core.fw) ~= 'table' then
            return false, 'fw: missing'
        end
        local ok, name = pcall(function() return core.fw.name() end)
        if not ok or type(name) ~= 'string' then
            return true, 'fw=unknown'
        end
        return true, 'fw=' .. name
    end,
}

AddEventHandler('aeterna_core:selftest', function(runId, name)
    if GetInvokingResource() ~= 'aeterna_core' then return end -- only core runs tests
    local test = SERVER_TESTS[shortName(name) or '']
    if not test then return end
    local ok, detail, extra = test()
    exports.aeterna_core:reportSelftest(runId, name, ok == true, detail, extra)
end)

-- reward_give is a ped row: core fires selftestStarted before sending the ped test to the presser.
-- Only the presser's client report counts, so the result is sent to that client.
local REWARD_NAME = PREFIX .. 'reward_give'

local function sendReward(src, runId, name, state, detail)
    TriggerClientEvent('aeterna_firsthour:cl:selftestReward', src, runId, name, state, detail)
end

local function runReward(src, runId, name)
    local core = AeternaCore
    local fw = type(core) == 'table' and core.fw or nil
    if type(fw) ~= 'table' or type(fw.name) ~= 'function'
        or type(core.selftest) ~= 'table' or type(core.selftest.mayWrite) ~= 'function' then
        sendReward(src, runId, name, 'fail', 'framework bridge missing')
        return
    end

    if fw.name() == 'standalone' then
        sendReward(src, runId, name, 'skip', 'unsupported')
        return
    end
    if not core.selftest.mayWrite(runId, name) then
        sendReward(src, runId, name, 'skip', 'writes not allowed')
        return
    end

    local before = fw.money.get(src, 'cash')
    if type(before) ~= 'number' then
        sendReward(src, runId, name, 'fail', 'cash balance unreadable')
        return
    end
    local okAdd, errAdd = fw.money.add(src, 'cash', 1, 'aeterna_firsthour:selftest')
    if not okAdd then
        sendReward(src, runId, name, 'fail', 'add failed: ' .. tostring(errAdd))
        return
    end
    -- Removing after an add that paid nothing would take the player's own cash.
    local after = fw.money.get(src, 'cash')
    if type(after) ~= 'number' or after <= before then
        sendReward(src, runId, name, 'fail', 'add ok; balance did not change')
        return
    end
    local okRemove, errRemove = fw.money.remove(src, 'cash', 1, 'aeterna_firsthour:selftest')
    if not okRemove then
        sendReward(src, runId, name, 'fail', 'add ok; remove failed: ' .. tostring(errRemove))
        return
    end
    sendReward(src, runId, name, 'pass', 'add+remove cash=1')
end

AddEventHandler('aeterna_core:selftestStarted', function(runId, name, ctx)
    if GetInvokingResource() ~= 'aeterna_core' then return end -- only core runs tests
    if name ~= REWARD_NAME then return end
    local src = tonumber(ctx and ctx.a)
    if not src then return end

    local core = AeternaCore
    local hasSession = type(core) == 'table' and type(core.session) == 'function'
    local session = hasSession and core.session(src) or nil
    -- Core sends the test to the client after this event returns; a result sent before that is dropped.
    SetTimeout(0, function()
        if hasSession and not (session and core.sessionValid(src, session)) then return end
        runReward(src, runId, name)
    end)
end)

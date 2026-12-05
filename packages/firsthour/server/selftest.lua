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
}

for _, row in ipairs(REGISTRATIONS) do
    exports.aeterna_core:addSelftest(row.name, {
        kind = row.kind,
        players = 1,
        destructive = false,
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
        local passed, detail = false, 'restored=false save=failed'
        if FirsthourStore.save(who, record) then
            local loaded = FirsthourStore.load(who)
            if same(loaded, record) then
                FirsthourStore.delete(who)
                if FirsthourStore.load(who) == nil then
                    passed, detail = true, 'restored=true deleted=true'
                else
                    detail = 'restored=true delete=false'
                end
            else
                detail = 'restored=false load=mismatch'
            end
        end
        -- Always leave no trace, even when a step above failed.
        FirsthourStore.delete(who)
        return passed, detail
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
    local ok, detail = test()
    exports.aeterna_core:reportSelftest(runId, name, ok == true, detail)
end)

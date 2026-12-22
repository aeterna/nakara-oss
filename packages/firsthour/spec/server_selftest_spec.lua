-- server_selftest_spec.lua -- aeterna_firsthour 0.3 server self-tests
-- (docs/specs/aeterna_firsthour.md § Self-tests).

local natives = require('helpers.natives')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'
local CORE_VALIDATE = DIR .. '/../core/shared/logic/validate.lua'

local function copy(value)
    if type(value) ~= 'table' then return value end
    local out = {}
    for k, v in pairs(value) do out[k] = copy(v) end
    return out
end

-- The store only needs a string in and the same record out; this fake keeps that contract without
-- depending on dkjson being installed in the busted environment.
local function jsonFake()
    local blobs, seq = {}, 0
    return {
        encode = function(value)
            seq = seq + 1
            local key = 'blob:' .. seq
            blobs[key] = copy(value)
            return key
        end,
        decode = function(text)
            return copy(blobs[text])
        end,
    }
end

local function boot(opts)
    opts = opts or {}
    local fwName = opts.fwName or 'qbx'
    natives.reset({
        resource = 'aeterna_firsthour',
        side = 'server',
        invoker = 'aeterna_core',
        json = jsonFake(),
    })

    local validate = assert(loadfile(CORE_VALIDATE))()
    local core = {
        validate = validate,
        selftest = {
            mayWrite = function(runId, name) return opts.mayWrite == true end,
        },
    }
    local moneyCalls, cash = {}, 100
    if not opts.fwMissing then
        core.fw = {
            ready = function() return true end,
            name = function() return fwName end,
            money = {
                get = function() return cash end,
                add = function(src, account, amount, reason)
                    moneyCalls[#moneyCalls + 1] = {
                        op = 'add', src = src, account = account, amount = amount, reason = reason,
                    }
                    if opts.addOk ~= false and not opts.addPaysNothing then cash = cash + amount end
                    return opts.addOk ~= false, opts.addErr
                end,
                remove = function(src, account, amount, reason)
                    moneyCalls[#moneyCalls + 1] = {
                        op = 'remove', src = src, account = account, amount = amount, reason = reason,
                    }
                    return opts.removeOk ~= false, opts.removeErr
                end,
            },
        }
    end
    rawset(_G, 'AeternaCore', core)
    natives.track_global('AeternaCore')

    rawset(_G, 'Config', nil)
    assert(loadfile(DIR .. '/config.lua'))()
    assert(loadfile(DIR .. '/shared/logic/firsthour.lua'))()
    assert(loadfile(DIR .. '/shared/logic/progress.lua'))()
    assert(loadfile(DIR .. '/server/store.lua'))()

    local added, reports, sends = {}, {}, {}
    natives.stub_export('aeterna_core', 'addSelftest', function(name, meta)
        added[#added + 1] = { name = name, meta = meta }
        return name
    end)
    natives.stub_export('aeterna_core', 'reportSelftest', function(runId, name, ok, detail, extra)
        reports[#reports + 1] = { runId = runId, name = name, ok = ok, detail = detail, extra = extra }
        return true
    end)
    natives.stub('TriggerClientEvent', function(event, target, ...)
        sends[#sends + 1] = { event = event, target = target, args = { ... } }
    end)

    assert(loadfile(DIR .. '/server/selftest.lua'))()
    return { added = added, reports = reports, sends = sends, moneyCalls = moneyCalls, core = core }
end

local function fire(short)
    natives.fire('aeterna_core:selftest', 'r1-abcd', 'aeterna_firsthour.' .. short, { kind = 'headless' })
end

local function startReward(runId, src)
    natives.fire('aeterna_core:selftestStarted', runId, 'aeterna_firsthour.reward_give', { a = src })
    natives.advance(0)
end

describe('aeterna_firsthour server self-tests', function()
    it('registers the server rows with the spec names and kinds', function()
        local env = boot()
        local want = {
            { 'config', 'headless' },
            { 'step_logic', 'headless' },
            { 'progress_store', 'mock' },
            { 'fw_reachable', 'headless' },
            { 'tracker', 'eye' },
        }
        assert.are.equal(6, #env.added)
        for i, row in ipairs(want) do
            assert.are.equal(row[1], env.added[i].name)
            assert.are.equal(row[2], env.added[i].meta.kind)
            assert.are.equal(1, env.added[i].meta.players)
            assert.is_false(env.added[i].meta.destructive)
        end
    end)

    it('registers tracker as an eye row and does not answer it on the server', function()
        local env = boot()
        local tracker
        for _, row in ipairs(env.added) do
            if row.name == 'tracker' then tracker = row end
        end
        assert.is_truthy(tracker)
        assert.are.equal('eye', tracker.meta.kind)
        assert.are.equal(1, tracker.meta.players)
        assert.is_false(tracker.meta.destructive)
        assert.are.equal(60000, tracker.meta.timeout)
        assert.are.equal(
            'A small card in the corner shows "Self-test step 1 of 2" with a hint line; '
                .. 'after 2 s it changes to "2 of 2", then shows "Finished"',
            tracker.meta.expect
        )

        fire('tracker')
        assert.are.equal(0, #env.reports)
    end)

    it('answers each row with a pass under the stubs', function()
        local env = boot()
        local names = { 'config', 'step_logic', 'progress_store', 'fw_reachable' }
        for _, short in ipairs(names) do fire(short) end
        assert.are.equal(4, #env.reports)
        for i, short in ipairs(names) do
            assert.are.equal('aeterna_firsthour.' .. short, env.reports[i].name)
            assert.is_true(env.reports[i].ok, short)
            assert.is_string(env.reports[i].detail, short)
        end
        assert.truthy(env.reports[1].detail:find('steps=' .. tostring(#Config.steps), 1, true))
        assert.is_true(env.reports[3].extra and env.reports[3].extra.restored)
        assert.is_nil(env.reports[3].detail:find('restored=', 1, true))
    end)

    it('progress_store deletes the fake test:a record before reporting', function()
        local env = boot()
        fire('progress_store')
        assert.are.equal(1, #env.reports)
        assert.is_true(env.reports[1].ok)
        assert.truthy(env.reports[1].detail:find('deleted', 1, true))
        assert.is_nil(env.reports[1].detail:find('restored=', 1, true))
        assert.is_true(env.reports[1].extra and env.reports[1].extra.restored)
        assert.is_nil(FirsthourStore.load('test:a'))
        assert.is_nil(natives.get_kvp(FirsthourStore.PROGRESS .. 'test:a'))
    end)

    it('progress_store reports restored=false when the delete does not stick', function()
        local env = boot()
        FirsthourStore.delete = function() return false end
        fire('progress_store')
        assert.are.equal(1, #env.reports)
        assert.is_false(env.reports[1].ok)
        assert.is_table(env.reports[1].extra)
        assert.is_false(env.reports[1].extra.restored)
        assert.truthy(env.reports[1].detail:find('delete', 1, true))
    end)

    it('fw_reachable passes with standalone in the detail', function()
        local env = boot({ fwName = 'standalone' })
        fire('fw_reachable')
        assert.are.equal(1, #env.reports)
        assert.is_true(env.reports[1].ok)
        assert.truthy(env.reports[1].detail:find('standalone', 1, true))
    end)

    it('fw_reachable fails when the framework bridge is missing', function()
        local env = boot({ fwMissing = true })
        fire('fw_reachable')
        assert.are.equal(1, #env.reports)
        assert.is_false(env.reports[1].ok)
    end)

    it('ignores a self-test event from another resource', function()
        local env = boot()
        natives.stub('GetInvokingResource', function() return 'other_resource' end)
        natives.fire('aeterna_core:selftest', 'r2-abcd', 'aeterna_firsthour.config', { kind = 'headless' })
        assert.are.equal(0, #env.reports)
    end)

    it('registers reward_give as a destructive ped row', function()
        local env = boot()
        local row
        for _, candidate in ipairs(env.added) do
            if candidate.name == 'reward_give' then row = candidate end
        end
        assert.is_truthy(row)
        assert.are.equal('ped', row.meta.kind)
        assert.are.equal(1, row.meta.players)
        assert.is_true(row.meta.destructive)
        assert.are.equal(15000, row.meta.timeout)
    end)

    it('reward_give pays nothing and reports skip when writes are not allowed', function()
        local env = boot({ mayWrite = false })
        startReward('r3-abcd', '5')
        assert.are.equal(0, #env.moneyCalls)
        assert.are.equal(0, #env.reports)
        assert.are.equal(1, #env.sends)
        local send = env.sends[1]
        assert.are.equal('aeterna_firsthour:cl:selftestReward', send.event)
        assert.are.equal(5, send.target)
        assert.are.equal('r3-abcd', send.args[1])
        assert.are.equal('aeterna_firsthour.reward_give', send.args[2])
        assert.are.equal('skip', send.args[3])
        assert.are.equal('writes not allowed', send.args[4])
    end)

    it('reward_give reports skip unsupported on standalone', function()
        local env = boot({ fwName = 'standalone', mayWrite = true })
        startReward('r4-abcd', '5')
        assert.are.equal(0, #env.moneyCalls)
        assert.are.equal(1, #env.sends)
        assert.are.equal('skip', env.sends[1].args[3])
        assert.are.equal('unsupported', env.sends[1].args[4])
    end)

    it('reward_give adds then removes 1 cash and reports pass', function()
        local env = boot({ mayWrite = true })
        startReward('r5-abcd', '7')
        assert.are.equal(2, #env.moneyCalls)
        assert.are.equal('add', env.moneyCalls[1].op)
        assert.are.equal(7, env.moneyCalls[1].src)
        assert.are.equal('cash', env.moneyCalls[1].account)
        assert.are.equal(1, env.moneyCalls[1].amount)
        assert.are.equal('aeterna_firsthour:selftest', env.moneyCalls[1].reason)
        assert.are.equal('remove', env.moneyCalls[2].op)
        assert.are.equal(7, env.moneyCalls[2].src)
        assert.are.equal('cash', env.moneyCalls[2].account)
        assert.are.equal(1, env.moneyCalls[2].amount)
        assert.are.equal('aeterna_firsthour:selftest', env.moneyCalls[2].reason)

        assert.are.equal(1, #env.sends)
        local send = env.sends[1]
        assert.are.equal('aeterna_firsthour:cl:selftestReward', send.event)
        assert.are.equal(7, send.target)
        assert.are.equal('r5-abcd', send.args[1])
        assert.are.equal('aeterna_firsthour.reward_give', send.args[2])
        assert.are.equal('pass', send.args[3])
        assert.are.equal('add+remove cash=1', send.args[4])
    end)

    it('reward_give reports fail and names the remove step when the rollback fails', function()
        local env = boot({ mayWrite = true, removeOk = false, removeErr = 'bank offline' })
        startReward('r6-abcd', '9')
        assert.are.equal(2, #env.moneyCalls)
        assert.are.equal(1, #env.sends)
        local send = env.sends[1]
        assert.are.equal('fail', send.args[3])
        assert.truthy(send.args[4]:find('remove', 1, true))
        assert.truthy(send.args[4]:find('bank offline', 1, true))
    end)

    it('reward_give sends its result after core has sent the test to the client', function()
        local env = boot({ mayWrite = true })
        natives.fire('aeterna_core:selftestStarted', 'r7-abcd', 'aeterna_firsthour.reward_give', { a = 5 })
        TriggerClientEvent('aeterna_core:cl:selftest', 5) -- what core does right after the event
        natives.advance(0)

        assert.are.equal(2, #env.sends)
        assert.are.equal('aeterna_core:cl:selftest', env.sends[1].event)
        assert.are.equal('aeterna_firsthour:cl:selftestReward', env.sends[2].event)
    end)

    it('reward_give touches nothing when the player changed', function()
        local env = boot({ mayWrite = true })
        local current = 's1'
        env.core.session = function() return current end
        env.core.sessionValid = function(_, session) return session == current end
        natives.fire('aeterna_core:selftestStarted', 'r8-abcd', 'aeterna_firsthour.reward_give', { a = 5 })
        current = 's2'
        natives.advance(0)

        assert.are.equal(0, #env.moneyCalls)
        assert.are.equal(0, #env.sends)
    end)

    it('reward_give takes nothing back when add did not pay', function()
        local env = boot({ mayWrite = true, addPaysNothing = true })
        startReward('r9-abcd', '5')

        assert.are.equal(1, #env.moneyCalls)
        assert.are.equal('add', env.moneyCalls[1].op)
        assert.are.equal('fail', env.sends[1].args[3])
    end)
end)

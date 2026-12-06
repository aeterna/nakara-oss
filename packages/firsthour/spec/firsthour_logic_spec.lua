-- firsthour_logic_spec.lua -- aeterna_firsthour pure step logic (docs/specs/aeterna_firsthour.md § Tests 1-3).
-- Loads core's natives-free validator, then shared/logic/firsthour.lua, on a stock Lua interpreter.

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local CORE_VALIDATE = HERE .. '/../../core/shared/logic/validate.lua'
local LOGIC = HERE .. '/../shared/logic/firsthour.lua'

local L

before_each(function()
    AeternaCoreLogic = nil
    AeternaCore = nil
    assert(loadfile(CORE_VALIDATE))()
    L = assert(loadfile(LOGIC))()
end)

local function timeStep(id, seconds)
    return { id = id, title = 'firsthour.sample.' .. id .. '.title', kind = 'time',
        args = { seconds = seconds or 120 } }
end

local function nearStep(id)
    return { id = id, title = 'firsthour.sample.' .. id .. '.title', kind = 'near',
        args = { x = 0.0, y = 0.0, z = 0.0, radius = 25 } }
end

local function eventStep(id)
    return { id = id, title = 'firsthour.sample.' .. id .. '.title', kind = 'event',
        args = { name = 'mymod:did_a_thing' } }
end

describe('aeterna_firsthour logic', function()
    describe('config validation (§ Tests 1)', function()
        it('refuses 13 steps with the maxItems path', function()
            local steps = {}
            for i = 1, 13 do
                steps[i] = timeStep('s' .. i)
            end
            local ok, err = L.validateConfig({ steps = steps }, 5000)
            assert.is_false(ok)
            assert.are.equal('steps: maxItems 12', err)
        end)

        it('refuses a duplicate id with its path', function()
            local ok, err = L.validateConfig({ steps = { timeStep('s1'), timeStep('s1') } }, 5000)
            assert.is_false(ok)
            assert.are.equal('steps[2].id: duplicate', err)
        end)

        it('refuses an unknown kind with the enum path', function()
            local bad = { id = 's2', title = 't', kind = 'dance', args = { seconds = 10 } }
            local ok, err = L.validateConfig({ steps = { timeStep('s1'), bad } }, 5000)
            assert.is_false(ok)
            assert.are.equal('steps[2].kind: enum', err)
        end)

        it('refuses near without radius with the args path', function()
            local bad = { id = 's2', title = 't', kind = 'near', args = { x = 1.0, y = 2.0, z = 3.0 } }
            local ok, err = L.validateConfig({ steps = { timeStep('s1'), bad } }, 5000)
            assert.is_false(ok)
            assert.are.equal('steps[2].args.radius: type', err)
        end)

        it('refuses a command step whose args name another command', function()
            local bad = { id = 's2', title = 't', kind = 'command', args = { command = 'other_cmd' } }
            local ok, err = L.validateConfig({ steps = { timeStep('s1'), bad } }, 5000)
            assert.is_false(ok)
            assert.are.equal('steps[2].args.command: enum', err)
        end)

        it('refuses a reward over maxRewardMoney, on the path and on a step', function()
            local ok, err = L.validateConfig(
                { steps = { timeStep('s1') }, reward = { money = { account = 'cash', amount = 600 } } }, 500)
            assert.is_false(ok)
            assert.are.equal('reward.money.amount: max 500', err)

            local step = timeStep('s1')
            step.reward = { money = { account = 'bank', amount = 501 } }
            local okStep, errStep = L.validateConfig({ steps = { step } }, 500)
            assert.is_false(okStep)
            assert.are.equal('steps[1].reward.money.amount: max 500', errStep)
        end)

        it('refuses an empty step list', function()
            local ok, err = L.validateConfig({ steps = {} }, 5000)
            assert.is_false(ok)
            assert.are.equal('steps: minItems 1', err)
        end)

        it('accepts a five-step path with distinct ids and cleans it', function()
            local steps = {
                timeStep('s1', 120),
                nearStep('s2'),
                { id = 's3', title = 'firsthour.sample.s3.title', kind = 'command',
                    args = { command = 'aeterna_firsthour_open' } },
                nearStep('s4'),
                timeStep('s5', 300),
            }
            local ok, err, clean = L.validateConfig({ steps = steps }, 5000)
            assert.is_true(ok)
            assert.is_nil(err)
            assert.are.equal(5, #clean.steps)
            assert.are.equal('s1', clean.steps[1].id)
            assert.are.equal(120, clean.steps[1].args.seconds)
            assert.are.equal('aeterna_firsthour_open', clean.steps[3].args.command)
        end)
    end)

    describe('step kinds (§ Tests 2)', function()
        it('completes time only after the online seconds are played', function()
            local args = { seconds = 120 }
            assert.is_false(L.evaluate('time', args, { played = 119 }))
            assert.is_true(L.evaluate('time', args, { played = 120 }))
            assert.is_false(L.evaluate('time', args, {}))
        end)

        it('completes near inside the radius and not outside', function()
            local args = { x = 0.0, y = 0.0, z = 0.0, radius = 25 }
            assert.is_true(L.evaluate('near', args, { distance = 24.9 }))
            assert.is_true(L.evaluate('near', args, { distance = 25 }))
            assert.is_false(L.evaluate('near', args, { distance = 25.1 }))
        end)

        it('completes item when the counted amount reaches args.count', function()
            local args = { name = 'water', count = 2 }
            assert.is_false(L.evaluate('item', args, { itemCount = 1 }))
            assert.is_true(L.evaluate('item', args, { itemCount = 2 }))
        end)

        it('completes job when the job name is in args.names', function()
            local args = { names = { 'unemployed', 'taxi' } }
            assert.is_true(L.evaluate('job', args, { jobName = 'taxi' }))
            assert.is_false(L.evaluate('job', args, { jobName = 'police' }))
            assert.is_false(L.evaluate('job', args, {}))
        end)

        it('reports item and job unavailable on a standalone server and the others available', function()
            assert.is_true(L.stepUnavailable('item', 'standalone'))
            assert.is_true(L.stepUnavailable('job', 'standalone'))
            assert.is_false(L.stepUnavailable('time', 'standalone'))
            assert.is_false(L.stepUnavailable('near', 'standalone'))
            assert.is_false(L.stepUnavailable('item', 'qbx'))
            assert.is_false(L.stepUnavailable('item', 'esx'))
        end)

        it('never completes command or event kinds here; they complete through their own paths', function()
            assert.is_false(L.evaluate('command', { command = 'aeterna_firsthour_open' }, {}))
            assert.is_false(L.evaluate('event', { name = 'mymod:did_a_thing' }, {}))
        end)
    end)

    describe('complete order (§ Tests 3)', function()
        local steps

        before_each(function()
            steps = { timeStep('s1'), eventStep('s2'), nearStep('s3') }
        end)

        it('refuses a player who is not on the path', function()
            local okNil, errNil = L.checkComplete(nil, steps, 's2')
            assert.is_false(okNil)
            assert.are.equal('not_on_path', errNil)

            for _, state in ipairs({ 'done', 'skipped', 'expired', 'existing' }) do
                local ok, err = L.checkComplete({ state = state, step = 2 }, steps, 's2')
                assert.is_false(ok)
                assert.are.equal('not_on_path', err)
            end
        end)

        it('completes only the current event step', function()
            local ok, err = L.checkComplete({ state = 'active', step = 2 }, steps, 's2')
            assert.is_true(ok)
            assert.is_nil(err)
        end)

        it('returns not_current for a later or an earlier step', function()
            local okLater, errLater = L.checkComplete({ state = 'active', step = 2 }, steps, 's3')
            assert.is_false(okLater)
            assert.are.equal('not_current', errLater)

            local okEarly, errEarly = L.checkComplete({ state = 'active', step = 2 }, steps, 's1')
            assert.is_false(okEarly)
            assert.are.equal('not_current', errEarly)
        end)

        it('returns wrong_kind when the current step is not an event step', function()
            local ok, err = L.checkComplete({ state = 'active', step = 3 }, steps, 's3')
            assert.is_false(ok)
            assert.are.equal('wrong_kind', err)
        end)

        it('returns not_current when the current step index is out of range', function()
            local ok, err = L.checkComplete({ state = 'active', step = 9 }, steps, 's2')
            assert.is_false(ok)
            assert.are.equal('not_current', err)
        end)
    end)
end)

-- config_spec.lua -- the shipped aeterna_firsthour config (docs/specs/aeterna_firsthour.md § Configuration).
-- Loads core's natives-free validator, the resource config.lua, then shared/logic/firsthour.lua.

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local CORE_VALIDATE = HERE .. '/../../core/shared/logic/validate.lua'
local LOGIC = HERE .. '/../shared/logic/firsthour.lua'
local CONFIG = HERE .. '/../config.lua'

local L

before_each(function()
    AeternaCoreLogic = nil
    AeternaCore = nil
    FirsthourLogic = nil
    Config = nil
    assert(loadfile(CORE_VALIDATE))()
    assert(loadfile(CONFIG))()
    L = assert(loadfile(LOGIC))()
end)

describe('aeterna_firsthour config', function()
    it('ships the spec defaults', function()
        assert.are.equal(true, Config.enabled)
        assert.are.equal('new', Config.startFor)
        assert.are.equal(72, Config.existingGraceHours)
        assert.are.equal(7, Config.expireDays)
        assert.are.equal(true, Config.allowSkip)
        assert.are.equal('corner', Config.tracker)
        assert.are.equal(5000, Config.maxRewardMoney)
        assert.are.equal(5, Config.checkSeconds)
        assert.are.equal('cash', Config.reward.money.account)
        assert.are.equal(500, Config.reward.money.amount)
        assert.are.equal(0, #Config.reward.items)
        assert.are.equal(5, #Config.steps)
    end)

    it('passes FirsthourLogic.validateConfig', function()
        local ok, err, clean = L.validateConfig(
            { steps = Config.steps, reward = Config.reward }, Config.maxRewardMoney)
        assert.is_true(ok, err)
        assert.is_nil(err)
        assert.are.equal(5, #clean.steps)
        assert.are.equal('aeterna_firsthour_open', clean.steps[3].args.command)
    end)

    it('keeps the sample steps unique and in the shipped order', function()
        local kinds = {}
        local seen = {}
        for i = 1, #Config.steps do
            kinds[i] = Config.steps[i].kind
            assert.is_nil(seen[Config.steps[i].id], 'duplicate id ' .. tostring(Config.steps[i].id))
            seen[Config.steps[i].id] = true
        end
        assert.are.same({ 'time', 'near', 'command', 'near', 'time' }, kinds)
    end)
end)

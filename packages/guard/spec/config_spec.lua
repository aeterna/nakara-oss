-- config_spec.lua -- the shipped aeterna_guard config (docs/specs/aeterna_guard.md § Limits).

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local CONFIG = HERE .. '/../config.lua'

local function sortedKeys(t)
    local keys = {}
    for k in pairs(t) do keys[#keys + 1] = k end
    table.sort(keys)
    return keys
end

before_each(function()
    Config = nil
    assert(loadfile(CONFIG))()
end)

describe('aeterna_guard config', function()
    it('loads config.lua and exposes the Config table', function()
        assert.is_table(Config)
    end)

    it('ships the § Limits event default', function()
        assert.are.same({ max = 10, windowMs = 10000 }, Config.event.defaultRate)
        assert.are.same({ 'defaultRate' }, sortedKeys(Config.event))
    end)

    it('ships the § Limits explosion defaults', function()
        assert.are.same({ max = 5, windowMs = 10000 }, Config.explosion.perPlayer)
        assert.are.same({}, Config.explosion.blockTypes)
        assert.are.equal(false, Config.explosion.drop)
        assert.are.same({ 'blockTypes', 'drop', 'perPlayer' }, sortedKeys(Config.explosion))
    end)

    it('ships the § Limits entity defaults', function()
        assert.are.same({ max = 30, windowMs = 10000 }, Config.entity.perPlayer)
        assert.are.equal(false, Config.entity.drop)
        assert.are.same({ 'drop', 'perPlayer' }, sortedKeys(Config.entity))
    end)

    it('ships the § Limits money defaults', function()
        assert.are.same({ cash = 50000, bank = 250000 }, Config.money.perCall)
        assert.are.same({ windowSec = 600, cash = 200000, bank = 1000000 }, Config.money.perWindow)
        assert.are.equal(false, Config.money.drop)
        assert.are.same({ 'drop', 'perCall', 'perWindow' }, sortedKeys(Config.money))
    end)

    it('ships the § Limits command default', function()
        assert.are.same({ max = 5, windowMs = 10000 }, Config.command.defaultRate)
        assert.are.same({ 'defaultRate' }, sortedKeys(Config.command))
    end)

    it('ships the § Limits watchdog defaults', function()
        assert.are.same({}, Config.watchdog.resources)
        assert.are.equal(60, Config.watchdog.intervalSec)
        assert.are.same({ 'intervalSec', 'resources' }, sortedKeys(Config.watchdog))
    end)

    it('has no keys outside the § Limits defaults', function()
        assert.are.same({ 'command', 'entity', 'event', 'explosion', 'money', 'watchdog' }, sortedKeys(Config))
    end)
end)

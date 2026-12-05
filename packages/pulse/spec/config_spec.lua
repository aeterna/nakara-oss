-- config_spec.lua -- the shipped aeterna_pulse config (docs/specs/aeterna_pulse.md § Configuration).
-- Loads the resource config.lua on its own; Pulse has no shared logic in this lane.

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local CONFIG = HERE .. '/../config.lua'

local function load_config()
    Config = nil
    local chunk = assert(loadfile(CONFIG))
    return chunk()
end

describe('aeterna_pulse config', function()
    it('loads config.lua and returns the Config table', function()
        local config = load_config()
        assert.is_table(config)
        assert.are.equal(config, Config)
    end)

    it('ships every spec default', function()
        load_config()
        assert.are.equal(60, Config.flushSeconds)
        assert.are.equal(200, Config.batchMax)
        assert.are.equal(60000, Config.batchBytes)
        assert.are.equal(2000, Config.queueMax)
        assert.are.equal(30, Config.minSessionSeconds)
        assert.are.equal(true, Config.firsthour)
        assert.are.equal(true, Config.gate)
        assert.are.equal(true, Config.guardCounts)
    end)
end)

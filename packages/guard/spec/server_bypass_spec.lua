-- server_bypass_spec.lua -- aeterna_guard groupBypass export (O1)
-- (docs/specs/aeterna_guard.md § Bypass (O1)).

local natives = require('helpers.natives')

local BYPASS = 'packages/guard/server/bypass.lua'

local function boot(config)
    natives.reset({
        resource = 'aeterna_guard',
        side = 'server',
        players = { [1] = 'Alice' },
    })
    rawset(_G, 'Config', config)
    assert(loadfile(BYPASS))()
    natives.track_global('Config')
    return rawget(_G, 'exports').aeterna_guard
end

describe('aeterna_guard groupBypass export', function()
    it('returns false for invalid check or non-positive src', function()
        local exp = boot({ bypass = { groups = { admin = { '*' } } } })
        natives.stub_export('aeterna_core', 'fw_group', function() return 'admin' end)

        assert.is_false(exp:groupBypass(1, 'unknown_check'))
        assert.is_false(exp:groupBypass(1, nil))
        assert.is_false(exp:groupBypass(1, 123))
        assert.is_false(exp:groupBypass(0, 'event'))
        assert.is_false(exp:groupBypass(-1, 'event'))
        assert.is_false(exp:groupBypass('bad', 'event'))
    end)

    it('returns false when Config.bypass.groups is missing or empty without calling fw_group', function()
        local calls = 0
        local exp = boot({ bypass = { groups = {} } })
        natives.stub_export('aeterna_core', 'fw_group', function()
            calls = calls + 1
            return 'admin'
        end)

        assert.is_false(exp:groupBypass(1, 'event'))
        assert.are.equal(0, calls)
    end)

    it('matches wildcard and per-check entries from Guard Config.bypass.groups', function()
        local exp = boot({
            bypass = {
                groups = {
                    admin = { '*' },
                    mod = { 'event', 'command' },
                },
            },
        })

        natives.stub_export('aeterna_core', 'fw_group', function() return 'mod' end)
        assert.is_true(exp:groupBypass(1, 'event'))
        assert.is_true(exp:groupBypass(1, 'command'))
        assert.is_false(exp:groupBypass(1, 'money'))
        assert.is_false(exp:groupBypass(1, 'entity_model'))

        natives.stub_export('aeterna_core', 'fw_group', function() return 'admin' end)
        assert.is_true(exp:groupBypass(1, 'money'))
        assert.is_true(exp:groupBypass(1, 'entity_model'))

        natives.stub_export('aeterna_core', 'fw_group', function() return 'user' end)
        assert.is_false(exp:groupBypass(1, 'event'))
    end)

    it('returns false when fw_group errors or returns nil or empty string', function()
        local exp = boot({ bypass = { groups = { admin = { '*' } } } })

        natives.stub_export('aeterna_core', 'fw_group', function() return nil end)
        assert.is_false(exp:groupBypass(1, 'event'))

        natives.stub_export('aeterna_core', 'fw_group', function() return '' end)
        assert.is_false(exp:groupBypass(1, 'event'))

        natives.stub_export('aeterna_core', 'fw_group', function()
            error('adapter boom')
        end)
        assert.is_false(exp:groupBypass(1, 'event'))
    end)
end)

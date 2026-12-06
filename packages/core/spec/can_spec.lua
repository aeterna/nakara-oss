-- can_spec.lua -- AeternaCore.can must never throw when the ACE native rejects an unconnected player id.
-- Measured on a live FXServer (P3 smoke, b177/b180): IsPlayerAceAllowed errors with
-- "Expected an numeric client id as a argument." for any id that is not a connected player.

local natives = require('helpers.natives')

local HERE = debug.getinfo(1, 'S').source:match('^@(.*)/[^/]*$') or '.'
local DIR = HERE .. '/..'

describe('AeternaCore.can', function()
    local connected = { [1] = true, [2] = true }

    before_each(function()
        natives.reset({ side = 'server' })
        -- The native throws for every id outside the connected-players table, exactly like FXServer.
        natives.stub('IsPlayerAceAllowed', function(src, action)
            local id = tonumber(src)
            if not id or not connected[id] then
                error('Expected an numeric client id as a argument.', 0)
            end
            if id == 1 and action == 'aeterna.x.y' then return 1 end
            return false
        end)
        assert(loadfile(DIR .. '/import.lua'))()
    end)

    it('returns false without throwing for an unconnected id', function()
        assert.is_false(AeternaCore.can(2147483646, 'aeterna.x.y'))
    end)

    it('returns true for a connected id whose ACE native answers 1', function()
        assert.is_true(AeternaCore.can(1, 'aeterna.x.y'))
    end)

    it('still treats source 0 as true', function()
        assert.is_true(AeternaCore.can(0, 'aeterna.x.y'))
    end)
end)
